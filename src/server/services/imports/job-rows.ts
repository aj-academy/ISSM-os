import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { detectEmailTypo } from "@/lib/imports/email-typos";
import {
  IMPORT_ROW_FILTER_STATUS,
  parseImportRowFilter,
  parseImportRowPageSize,
  type FlaggedImportEmail,
  type ImportPreviewRow,
  type ImportRowsPage,
} from "@/lib/imports/import-rows";
import { escapeLikePattern } from "@/lib/search";
import { logger } from "@/lib/logger/logger";
import { assertCanManagePeople } from "@/server/authz/people";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { ImportJob, PendingAcademicMapping } from "@/types/people";

/** PostgREST returns at most 1,000 rows per response. */
const DB_PAGE = 1000;

/** Rows that failed validation have no normalized identity, so the uploaded cells are searched too. */
const SEARCH_FIELDS = [
  "normalized_payload->identity->>registerNumber",
  "normalized_payload->identity->>employeeId",
  "normalized_payload->identity->>fullName",
  "normalized_payload->identity->>officialEmail",
  "raw_payload->>register_number",
  "raw_payload->>employee_id",
  "raw_payload->>student_name",
  "raw_payload->>full_name",
  "raw_payload->>faculty_name",
  "raw_payload->>official_email",
  "raw_payload->>email",
];

type StoredRow = {
  id: string;
  row_number: number;
  status: string;
  errors: unknown;
  normalized_payload: {
    identity?: Record<string, string | null>;
    pendingAcademicMapping?: PendingAcademicMapping | null;
  } | null;
  raw_payload: Record<string, unknown> | null;
};

function toPreviewRow(row: StoredRow): ImportPreviewRow {
  const identity = row.normalized_payload?.identity ?? {};
  const raw = row.raw_payload ?? {};
  const cell = (...keys: string[]) => {
    for (const key of keys) if (raw[key]) return String(raw[key]);
    return "";
  };
  const mapping = row.normalized_payload?.pendingAcademicMapping;
  const email = identity.officialEmail ?? cell("official_email", "email");
  return {
    id: row.id,
    rowNumber: row.row_number,
    status: row.status,
    identifier:
      identity.registerNumber ??
      identity.employeeId ??
      cell("register_number", "register", "roll_number", "roll", "employee_id", "employee", "staff_id"),
    name: identity.fullName ?? cell("student_name", "full_name", "faculty_name", "name"),
    email,
    placement: [mapping?.programmeCode, mapping?.batchName, mapping?.semesterName, mapping?.sectionName]
      .filter(Boolean)
      .join(" / "),
    errors: Array.isArray(row.errors) ? row.errors.map(String) : [],
    emailWarning: detectEmailTypo(email)?.message ?? null,
  };
}

/** Authorizes the actor and proves the job belongs to their institution. */
export async function openImportJobForRead(jobId: string) {
  const session = await requireAcademicAdmin();
  assertCanManagePeople(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data: job, error } = await supabase
    .from("import_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR", "The import could not be loaded.");
  if (!job) throw new AppError("NOT_FOUND", "Import was not found.");
  return { supabase, job: job as ImportJob };
}

type ReadHandle = Awaited<ReturnType<typeof openImportJobForRead>>;

async function queryRows(
  { supabase, job }: ReadHandle,
  input: { statuses?: string[]; search?: string; from: number; to: number },
) {
  let request = supabase
    .from("import_job_rows")
    .select("id, row_number, status, errors, normalized_payload, raw_payload", { count: "exact" })
    .eq("job_id", job.id);
  if (input.statuses) request = request.in("status", input.statuses);
  if (input.search) {
    const pattern = `%${escapeLikePattern(input.search)}%`.replace(/[\\"]/g, "\\$&");
    request = request.or(SEARCH_FIELDS.map((field) => `${field}.ilike."${pattern}"`).join(","));
  }
  const { data, error, count } = await request.order("row_number").range(input.from, input.to);
  // Asking for a page past the end is an empty page, not a failure.
  if (error?.code === "PGRST103") return { rows: [], total: 0 };
  if (error) {
    logger.error("Import rows query failed", { jobId: job.id, code: error.code });
    throw new AppError("INTERNAL_ERROR", "Import rows could not be loaded.");
  }
  return { rows: ((data ?? []) as StoredRow[]).map(toPreviewRow), total: count ?? 0 };
}

async function queryAllRows(handle: ReadHandle, input: { statuses?: string[]; search?: string }) {
  const rows: ImportPreviewRow[] = [];
  for (let from = 0; ; from += DB_PAGE) {
    const page = await queryRows(handle, { ...input, from, to: from + DB_PAGE - 1 });
    rows.push(...page.rows);
    if (page.rows.length < DB_PAGE) return rows;
  }
}

export type ImportRowsQuery = { page?: unknown; pageSize?: unknown; filter?: unknown; search?: unknown };

export async function queryImportRowsPage(
  handle: ReadHandle,
  query: ImportRowsQuery,
): Promise<ImportRowsPage> {
  const pageSize = parseImportRowPageSize(query.pageSize);
  const filter = parseImportRowFilter(query.filter);
  const search = String(query.search ?? "").trim().slice(0, 120) || undefined;
  const statuses = filter === "ALL" ? undefined : [IMPORT_ROW_FILTER_STATUS[filter]];
  if (pageSize === "ALL") {
    const rows = await queryAllRows(handle, { statuses, search });
    return { rows, total: rows.length, page: 1, pageSize };
  }
  const page = Math.max(1, Math.floor(Number(query.page)) || 1);
  const from = (page - 1) * pageSize;
  const result = await queryRows(handle, { statuses, search, from, to: from + pageSize - 1 });
  return { ...result, page, pageSize };
}

export async function listImportJobRows(jobId: string, query: ImportRowsQuery) {
  return queryImportRowsPage(await openImportJobForRead(jobId), query);
}

/** Every row that was not imported, for the downloadable error report. */
export async function listUnsuccessfulImportRows(jobId: string) {
  const handle = await openImportJobForRead(jobId);
  const rows = await queryAllRows(handle, { statuses: ["INVALID", "FAILED", "SKIPPED_DUPLICATE"] });
  return { job: handle.job, rows };
}

/** Rows whose email domain looks mistyped. For review only; the stored email never changes. */
export async function listFlaggedImportEmails({ supabase, job }: ReadHandle) {
  const flagged: FlaggedImportEmail[] = [];
  for (let from = 0; ; from += DB_PAGE) {
    const { data, error } = await supabase
      .from("import_job_rows")
      .select("row_number, status, email:normalized_payload->identity->>officialEmail")
      .eq("job_id", job.id)
      .neq("status", "INVALID")
      .order("row_number")
      .range(from, from + DB_PAGE - 1);
    if (error) throw new AppError("INTERNAL_ERROR", "Import rows could not be loaded.");
    const page = (data ?? []) as unknown as Array<{ row_number: number; status: string; email: string | null }>;
    for (const row of page) {
      const warning = detectEmailTypo(row.email ?? "");
      if (warning && row.email) {
        flagged.push({ ...warning, rowNumber: row.row_number, email: row.email, status: row.status });
      }
    }
    if (page.length < DB_PAGE) return flagged;
  }
}
