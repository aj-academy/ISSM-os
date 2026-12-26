import "server-only";

import { randomUUID } from "node:crypto";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import { escapeCsvCell, toCsv } from "@/lib/imports/csv";
import {
  ADMISSIONS_IMPORT_FILE_MAX_BYTES,
  ADMISSIONS_IMPORT_FILE_MAX_ROWS,
  ADMISSIONS_IMPORT_STAGING_BUCKET,
  IMPORT_FILE_ALLOWED_EXT,
  admissionsImportFileMaxMbLabel,
} from "@/lib/imports/import-file-limits";
import { sanitizeImportRaw } from "@/lib/imports/sanitize";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionLeadImportConfirmSchema,
  admissionLeadImportDeleteSchema,
  admissionLeadImportPreviewMetaSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsBulkLeadImporter,
  requireAdmissionsImportHistoryAdmin,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { parseImportFile, inspectImportFile } from "@/server/services/imports/parse-file";
import {
  validateImportColumnMapping,
  type ImportColumnMapping,
} from "@/lib/admissions/import-column-mapping";
import {
  applyLeadImportOptionalPolicy,
  discardLeadImportOptionalWarnings,
  LEAD_IMPORT_DEFAULT_SOURCE,
  normalizeMobileForImport,
  validateLeadImportRow,
  type LeadImportLookupMaps,
} from "@/lib/admissions/lead-import-validation";
import {
  ADMISSION_LEAD_IMPORT_PAGE_SIZES,
  type AdmissionLeadImportAssignmentStrategy,
  type AdmissionLeadImportBatch,
  type AdmissionLeadImportPage,
  type AdmissionLeadImportRowFilter,
  type AdmissionLeadImportPreviewSummary,
  type AdmissionLeadImportRow,
  type AdmissionLeadImportRowNormalizedPayload,
} from "@/types/admissions";
import { assertAssigneeEligible } from "@/server/services/admissions/lead-assignment";
import type { RoleCode } from "@/types/roles";

const FRIENDLY_TEMPLATE_HEADERS = [
  "Name",
  "Mobile Number",
  "Email",
  "College Name",
  "College Degree / Dept",
  "Programme",
  "Offering",
  "Lead Source",
  "Counsellor Email",
  "Enquiry Summary",
] as const;

const OPEN_LEAD_STATUSES_EXCLUDED = ["CLOSED", "NOT_INTERESTED"] as const;
/** Keep `.in()` URL short — PostgREST rejects / truncates large key sets. */
const DUPLICATE_LOOKUP_IN_CHUNK = 250;
const DUPLICATE_LOOKUP_URL_BUDGET = 3500;
const LOOKUP_PAGE_SIZE = 500;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function chunkValues<T>(values: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let offset = 0; offset < values.length; offset += size) {
    out.push(values.slice(offset, offset + size));
  }
  return out;
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_LEAD_IMPORT_BATCH",
    entityId,
    after,
  });
}

/**
 * CSV template for bulk lead import using human-friendly headers.
 * Only Name + Mobile Number are mandatory for college staff uploads.
 */
export function getLeadImportTemplateCsv(): string {
  return toCsv(
    [...FRIENDLY_TEMPLATE_HEADERS],
    [
      ["Ravi", "9361489738", "", "", "", "", "", "", "", ""],
      [
        "Roja",
        "9361489739",
        "roja@gmail.com",
        "Loyola College",
        "B.Com",
        "MBA",
        "",
        "Walk-in",
        "",
        "Interested in MBA",
      ],
    ],
  );
}

/** XLSX sample template with the same friendly headers. */
export async function getLeadImportTemplateXlsx(): Promise<Uint8Array> {
  const XLSX = await import("xlsx");
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    [...FRIENDLY_TEMPLATE_HEADERS],
    ["Ravi", "9361489738", "", "", "", "", "", "", "", ""],
    [
      "Roja",
      "9361489739",
      "roja@gmail.com",
      "Loyola College",
      "B.Com",
      "MBA",
      "",
      "Walk-in",
      "",
      "Interested in MBA",
    ],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Leads");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Uint8Array(buffer);
}

/** Same canonical form the intake engine and admission_leads.mobile_canonical use. */
function normalizeMobileForCheck(value: string) {
  return normalizeMobileForImport(value);
}

async function loadLookupMaps(institutionId: string): Promise<LeadImportLookupMaps> {
  const supabase = await createAuthenticatedServerClient();

  async function pageTable<T extends { id: string }>(
    label: string,
    fetchPage: (from: number, to: number) => Promise<{
      rows: T[];
      error: { code?: string; message?: string } | null;
    }>,
  ) {
    try {
      return await collectBoundedPages(fetchPage, {
        pageSize: LOOKUP_PAGE_SIZE,
        maxPages: 40,
      });
    } catch (error) {
      if (error instanceof BoundedPageFetchError) {
        logger.error("Lead import lookup maps failed", {
          label,
          message: error.message,
          code: error.causeError?.code ?? "UNKNOWN",
        });
      }
      throw new AppError("INTERNAL_ERROR");
    }
  }

  const [programmes, offerings, staff] = await Promise.all([
    pageTable<{ id: string; code: string }>("programmes", async (from, to) => {
      const { data, error } = await supabase
        .from("programmes")
        .select("id, code")
        .eq("institution_id", institutionId)
        .order("id", { ascending: true })
        .range(from, to);
      return { rows: (data ?? []) as { id: string; code: string }[], error };
    }),
    pageTable<{
      id: string;
      programme_id: string;
      programmes: { code: string } | { code: string }[] | null;
      admission_intakes: { code: string } | { code: string }[] | null;
    }>("offerings", async (from, to) => {
      const { data, error } = await supabase
        .from("admission_program_offerings")
        .select(
          "id, programme_id, programmes!admission_program_offerings_programme_id_fkey ( code ), admission_intakes!admission_program_offerings_admission_intake_id_fkey ( code )",
        )
        .eq("institution_id", institutionId)
        .order("id", { ascending: true })
        .range(from, to);
      return {
        rows: (data ?? []) as Array<{
          id: string;
          programme_id: string;
          programmes: { code: string } | { code: string }[] | null;
          admission_intakes: { code: string } | { code: string }[] | null;
        }>,
        error,
      };
    }),
    pageTable<{
      id: string;
      user_id: string;
      role_code: string;
      status: string;
      users: { id: string; email: string; status: string } | { id: string; email: string; status: string }[] | null;
    }>("staff", async (from, to) => {
      const { data, error } = await supabase
        .from("admissions_staff_memberships")
        .select(
          "id, user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner ( id, email, status )",
        )
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .in("role_code", ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "COUNSELLOR"])
        .order("id", { ascending: true })
        .range(from, to);
      return {
        rows: (data ?? []) as Array<{
          id: string;
          user_id: string;
          role_code: string;
          status: string;
          users:
            | { id: string; email: string; status: string }
            | { id: string; email: string; status: string }[]
            | null;
        }>,
        error,
      };
    }),
  ]);

  const programmesByCode = new Map<string, { id: string }>();
  for (const row of programmes) {
    programmesByCode.set(String(row.code).trim().toLowerCase(), { id: row.id });
  }

  const offeringsByCode = new Map<string, { id: string; programmeId: string }>();
  for (const row of offerings) {
    const programme = Array.isArray(row.programmes) ? row.programmes[0] : row.programmes;
    const intake = Array.isArray(row.admission_intakes) ? row.admission_intakes[0] : row.admission_intakes;
    if (!programme || !intake) continue;
    const key = `${String(intake.code).trim().toLowerCase()}:${String(programme.code).trim().toLowerCase()}`;
    offeringsByCode.set(key, { id: row.id, programmeId: row.programme_id });
  }

  const counsellorsByEmail = new Map<string, { id: string }>();
  for (const row of staff) {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    if (!user || user.status !== "ACTIVE") continue;
    counsellorsByEmail.set(String(user.email).trim().toLowerCase(), { id: user.id });
  }

  return { programmesByCode, offeringsByCode, counsellorsByEmail };
}

/** Chunked + paged `.in()` so bulk previews do not miss duplicates or trip URI limits. */
/** Reduce REST round trips without allowing long email values to overflow URLs. */
function chunkDuplicateLookupKeys(keys: string[]): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let encodedSize = 0;
  for (const key of keys) {
    // Allow for PostgREST quoting, comma separators and percent encoding.
    const size = new URLSearchParams({ q: key }).toString().length + 8;
    if (current.length > 0 && (current.length >= DUPLICATE_LOOKUP_IN_CHUNK || encodedSize + size > DUPLICATE_LOOKUP_URL_BUDGET)) {
      chunks.push(current);
      current = [];
      encodedSize = 0;
    }
    current.push(key);
    encodedSize += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

async function loadExistingLeadsByField(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  field: "mobile_canonical" | "email_normalized",
  keys: string[],
): Promise<Map<string, { id: string }>> {
  const map = new Map<string, { id: string }>();
  if (keys.length === 0) return map;

  for (const keyChunk of chunkDuplicateLookupKeys(keys)) {
    try {
      const matches = await collectBoundedPages<{ id: string } & Record<string, string | null>>(
        async (from, to) => {
          const { data, error } = await supabase
            .from("admission_leads")
            .select(`id, ${field}`)
            .eq("institution_id", institutionId)
            .is("deleted_at", null)
            .in(field, keyChunk)
            .not("status", "in", `(${OPEN_LEAD_STATUSES_EXCLUDED.join(",")})`)
            .order("id", { ascending: true })
            .range(from, to);
          return {
            rows: (data ?? []) as Array<{ id: string } & Record<string, string | null>>,
            error: error
              ? {
                  code: error.code,
                  message: error.message,
                  details: error.details,
                  hint: error.hint,
                }
              : null,
          };
        },
        { pageSize: LOOKUP_PAGE_SIZE, maxPages: 40 },
      );
      for (const lead of matches) {
        const key = (lead[field] as string | null) ?? "";
        if (key && !map.has(key)) map.set(key, { id: lead.id });
      }
    } catch (error) {
      if (error instanceof BoundedPageFetchError) {
        logger.error(`Lead import ${field} duplicate lookup failed`, {
          message: error.message,
          code: error.causeError?.code ?? "UNKNOWN",
          chunkSize: keyChunk.length,
        });
      }
      throw new AppError("INTERNAL_ERROR");
    }
  }
  return map;
}


export async function inspectLeadImportFile(file: File) {
  requireConfigured();
  await requireAdmissionsBulkLeadImporter();
  return inspectImportFile(file, {
    rejectOverLimit: true,
    maxBytes: ADMISSIONS_IMPORT_FILE_MAX_BYTES,
    maxRows: ADMISSIONS_IMPORT_FILE_MAX_ROWS,
  });
}

function sanitizeStagingFileName(fileName: string) {
  const base = fileName.split(/[\\/]/).pop()?.trim() || "leads.csv";
  const safe = base.replace(/[^a-zA-Z0-9._-]+/g, "_").slice(0, 120);
  return safe || "leads.csv";
}

function resolveImportMimeType(fileName: string, contentType?: string | null) {
  const lower = fileName.toLowerCase();
  if (contentType && contentType.trim().length > 0) return contentType.trim();
  if (lower.endsWith(".xlsx")) {
    return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  }
  if (lower.endsWith(".xls")) {
    return "application/vnd.ms-excel";
  }
  return "text/csv";
}

export async function createLeadImportStagingUploadUrl(input: {
  fileName: string;
  fileSize: number;
  contentType?: string | null;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const fileName = input.fileName.trim();
  const lower = fileName.toLowerCase();
  if (!fileName || !IMPORT_FILE_ALLOWED_EXT.some((ext) => lower.endsWith(ext))) {
    throw new AppError("VALIDATION_ERROR", "Upload a CSV, XLS, or XLSX file.");
  }
  if (!Number.isFinite(input.fileSize) || input.fileSize <= 0) {
    throw new AppError("VALIDATION_ERROR", "Choose a CSV, XLS, or XLSX file to upload.");
  }
  if (input.fileSize > ADMISSIONS_IMPORT_FILE_MAX_BYTES) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Import files must be ${admissionsImportFileMaxMbLabel()} or smaller.`,
    );
  }

  const institutionId = ctx.session.user.institution_id;
  const userId = ctx.session.user.id;
  const safeName = sanitizeStagingFileName(fileName);
  const storagePath = `${institutionId}/${userId}/${randomUUID()}-${safeName}`;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.storage
    .from(ADMISSIONS_IMPORT_STAGING_BUCKET)
    .createSignedUploadUrl(storagePath);

  if (error || !data?.signedUrl) {
    logger.error("Lead import staging signed upload URL failed", {
      message: error?.message ?? "missing_signed_url",
    });
    throw new AppError(
      "INTERNAL_ERROR",
      "Could not initialize large-file upload. Please try again.",
    );
  }

  return {
    signedUrl: data.signedUrl,
    token: data.token,
    storagePath: data.path,
    bucket: ADMISSIONS_IMPORT_STAGING_BUCKET,
  };
}

export async function previewLeadImportFromStorage(input: {
  storagePath: string;
  fileName: string;
  contentType?: string | null;
  fixedSource?: string | null;
  columnMapping?: ImportColumnMapping | null;
  assignmentStrategy?: AdmissionLeadImportAssignmentStrategy;
  fixedAssigneeUserId?: string | null;
  discardOptionalWarnings?: boolean;
}): Promise<AdmissionLeadImportPreviewSummary> {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const institutionId = ctx.session.user.institution_id;
  const userId = ctx.session.user.id;
  const expectedPrefix = `${institutionId}/${userId}/`;
  const storagePath = input.storagePath.trim();
  if (
    !storagePath.startsWith(expectedPrefix) ||
    storagePath.includes("..") ||
    storagePath.length <= expectedPrefix.length
  ) {
    throw new AppError("FORBIDDEN", "Invalid staged import file path.");
  }

  const supabase = await createAuthenticatedServerClient();
  try {
    const { data: blob, error } = await supabase.storage
      .from(ADMISSIONS_IMPORT_STAGING_BUCKET)
      .download(storagePath);
    if (error || !blob) {
      logger.error("Lead import staging download failed", {
        message: error?.message ?? "missing_blob",
      });
      throw new AppError(
        "VALIDATION_ERROR",
        "Uploaded file could not be read from staging. Please re-upload and try again.",
      );
    }
    if (blob.size === 0) {
      throw new AppError("VALIDATION_ERROR", "Choose a CSV, XLS, or XLSX file to upload.");
    }
    if (blob.size > ADMISSIONS_IMPORT_FILE_MAX_BYTES) {
      throw new AppError(
        "VALIDATION_ERROR",
        `Import files must be ${admissionsImportFileMaxMbLabel()} or smaller.`,
      );
    }

    const fileName = sanitizeStagingFileName(input.fileName);
    const mimeType = resolveImportMimeType(fileName, input.contentType ?? blob.type);
    const file = new File([blob], fileName, { type: mimeType });
    return await previewLeadImport(file, {
      fixedSource: input.fixedSource,
      columnMapping: input.columnMapping,
      assignmentStrategy: input.assignmentStrategy,
      fixedAssigneeUserId: input.fixedAssigneeUserId,
      discardOptionalWarnings: input.discardOptionalWarnings === true,
    });
  } finally {
    await supabase.storage
      .from(ADMISSIONS_IMPORT_STAGING_BUCKET)
      .remove([storagePath])
      .catch(() => undefined);
  }
}

export async function previewLeadImport(
  file: File,
  options: {
    fixedSource?: string | null;
    columnMapping?: ImportColumnMapping | null;
    assignmentStrategy?: AdmissionLeadImportAssignmentStrategy;
    fixedAssigneeUserId?: string | null;
    discardOptionalWarnings?: boolean;
  } = {},
): Promise<AdmissionLeadImportPreviewSummary> {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const institutionId = ctx.session.user.institution_id;
  const requestedStrategy = options.assignmentStrategy ?? "UNASSIGNED";
  // Scoped counsellor importers may only create leads assigned to themselves.
  const forcedSelfAssign = !ctx.canManageLeadOps && !ctx.canAssignLeads;
  const meta = admissionLeadImportPreviewMetaSchema.parse({
    fixedSource: options.fixedSource ?? null,
    assignmentStrategy: forcedSelfAssign ? "FIXED_STAFF" : requestedStrategy,
    fixedAssigneeUserId: forcedSelfAssign
      ? ctx.session.user.id
      : (options.fixedAssigneeUserId ?? ""),
  });
  const assignmentStrategy = meta.assignmentStrategy;
  if (assignmentStrategy !== "UNASSIGNED" && !ctx.canAssignLeads && !forcedSelfAssign) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Super Admin or Admissions Admin can assign counsellors during import. Use Unassigned.",
    );
  }
  const fixedAssigneeUserId =
    assignmentStrategy === "FIXED_STAFF" ? (meta.fixedAssigneeUserId ?? null) : null;

  if (options.columnMapping && Object.keys(options.columnMapping).length > 0) {
    const mappingError = validateImportColumnMapping(options.columnMapping, {
      requireSource: false,
    });
    if (mappingError) {
      throw new AppError("VALIDATION_ERROR", mappingError);
    }
  }

  const rows = await parseImportFile(file, {
    columnMapping: options.columnMapping,
    rejectOverLimit: true,
    maxBytes: ADMISSIONS_IMPORT_FILE_MAX_BYTES,
    maxRows: ADMISSIONS_IMPORT_FILE_MAX_ROWS,
  });
  if (rows.length === 0) {
    throw new AppError("VALIDATION_ERROR", "The file has no data rows.");
  }

  const lookups = await loadLookupMaps(institutionId);
  const supabase = await createAuthenticatedServerClient();

  if (fixedAssigneeUserId) {
    await assertAssigneeEligible(supabase, institutionId, fixedAssigneeUserId);
  }

  const seenMobiles = new Map<string, number>();
  const seenEmails = new Map<string, number>();
  const validateCounsellorColumn = assignmentStrategy === "COUNSELLOR_COLUMN";

  const validatedRows = rows.map((row, index) => {
    const rowNumber = index + 2;
    const initial = validateLeadImportRow(row, lookups, meta.fixedSource ?? null, {
      validateCounsellorColumn,
    });
    const validation = applyLeadImportOptionalPolicy(initial, options.discardOptionalWarnings === true);
    return { rowNumber, raw: row, validation, optionalValuesCleared: initial.status === "NEEDS_REVIEW" && validation.status === "VALID" };
  });

  // Duplicate checks apply to READY and NEEDS_REVIEW (Name+Mobile already valid).
  const importableStatuses = new Set(["VALID", "NEEDS_REVIEW"]);
  const validMobiles = new Set(
    validatedRows
      .filter(
        (r) =>
          importableStatuses.has(r.validation.status) && r.validation.normalized.mobile,
      )
      .map((r) => normalizeMobileForCheck(r.validation.normalized.mobile as string)),
  );
  const validEmails = new Set(
    validatedRows
      .filter(
        (r) =>
          importableStatuses.has(r.validation.status) && r.validation.normalized.email,
      )
      .map((r) => (r.validation.normalized.email as string).toLowerCase()),
  );

  // Indexed normalized lookups — chunked `.in()` + paged reads for bulk files.
  const [existingLeadsByMobile, existingLeadsByEmail] = await Promise.all([
    loadExistingLeadsByField(supabase, institutionId, "mobile_canonical", [...validMobiles]),
    loadExistingLeadsByField(supabase, institutionId, "email_normalized", [...validEmails]),
  ]);

  let validCount = 0;
  let duplicateCount = 0;
  let needsReviewCount = 0;
  let invalidCount = 0;
  let optionalClearedCount = 0;

  const rowsToInsert = validatedRows.map(({ rowNumber, raw, validation, optionalValuesCleared }) => {
    let status: "VALID" | "DUPLICATE" | "NEEDS_REVIEW" | "INVALID" = validation.status;
    let matchReason: string | null = null;
    let existingLeadId: string | null = null;

    if (status === "VALID" || status === "NEEDS_REVIEW") {
      const mobileDigits = validation.normalized.mobile
        ? normalizeMobileForCheck(validation.normalized.mobile)
        : "";
      const email = validation.normalized.email ?? null;

      const existingByMobile = mobileDigits ? existingLeadsByMobile.get(mobileDigits) : null;
      const existingByEmail = email ? existingLeadsByEmail.get(email) : null;
      const seenMobileAt = mobileDigits ? seenMobiles.get(mobileDigits) : undefined;
      const seenEmailAt = email ? seenEmails.get(email) : undefined;

      if (
        existingByMobile &&
        existingByEmail &&
        existingByMobile.id !== existingByEmail.id
      ) {
        status = "DUPLICATE";
        existingLeadId = existingByMobile.id;
        matchReason =
          "AMBIGUOUS_DUPLICATE: mobile matches one open lead and email matches another — needs review.";
      } else if (existingByMobile || existingByEmail) {
        status = "DUPLICATE";
        existingLeadId = (existingByMobile ?? existingByEmail)?.id ?? null;
        matchReason = existingByMobile && existingByEmail
          ? "Matches an existing open lead on mobile and email."
          : existingByMobile
            ? "Matches an existing open lead on mobile number."
            : "Matches an existing open lead on email address.";
      } else if (seenMobileAt !== undefined || seenEmailAt !== undefined) {
        status = "DUPLICATE";
        matchReason = `Duplicate of row ${seenMobileAt ?? seenEmailAt} within this file.`;
      } else {
        if (mobileDigits) seenMobiles.set(mobileDigits, rowNumber);
        if (email) seenEmails.set(email, rowNumber);
      }
    }

    if (status === "VALID") {
      validCount += 1;
      if (optionalValuesCleared) optionalClearedCount += 1;
    } else if (status === "DUPLICATE") duplicateCount += 1;
    else if (status === "NEEDS_REVIEW") needsReviewCount += 1;
    else invalidCount += 1;

    return {
      institution_id: institutionId,
      row_number: rowNumber,
      status,
      validation_reason:
        status === "INVALID" || status === "NEEDS_REVIEW" || (status === "VALID" && optionalValuesCleared) ? validation.reason : null,
      match_reason: matchReason,
      existing_lead_id: existingLeadId,
      sanitized_payload: sanitizeImportRaw(raw),
      normalized_payload: validation.normalized,
    };
  });

  const totalRows = rowsToInsert.length;

  // Persist strategy in column_mapping meta so preview works before/without the
  // dedicated columns migration. Also write first-class columns when present.
  const columnMappingWithMeta = {
    ...(options.columnMapping ?? {}),
    __importAssignment: {
      assignmentStrategy,
      fixedAssigneeUserId,
    },
    __optionalWarningsCleared: optionalClearedCount,
  };

  const baseInsert = {
    institution_id: institutionId,
    source_filename: file.name,
    fixed_source: meta.fixedSource ?? null,
    column_mapping: columnMappingWithMeta,
    status: "PREVIEWED" as const,
    total_rows: totalRows,
    valid_rows: validCount,
    duplicate_rows: duplicateCount,
    invalid_rows: invalidCount,
    needs_review_rows: needsReviewCount,
    accepted_rows: 0,
    uploaded_by: ctx.session.user.id,
  };

  // Authorization, assignment, parsing and duplicate lookups above use the actor's
  // authenticated client. Only staging writes use the server-only job client.
  const stagingClient = createServiceRoleClient();
  type PreviewBatchIdentity = { id: string; scope_id: string | null; uploaded_by: string };
  let batch: PreviewBatchIdentity | null = null;
  let batchError: { code?: string; message?: string; details?: string } | null = null;
  {
    const first = await supabase
      .from("admission_lead_import_batches")
      .insert({
        ...baseInsert,
        assignment_strategy: assignmentStrategy,
        fixed_assignee_user_id: fixedAssigneeUserId,
      })
      .select("id, scope_id, uploaded_by")
      .single();
    batch = first.data as PreviewBatchIdentity | null;
    batchError = first.error;
    // Fallback when needs_review_rows / assignment columns are not applied yet.
    // Fold NEEDS_REVIEW into valid_rows so the legacy counts_check still holds;
    // row.status remains NEEDS_REVIEW and confirm still only processes VALID rows.
    if (batchError) {
      const withoutNeedsReviewCol = { ...baseInsert };
      delete (withoutNeedsReviewCol as { needs_review_rows?: number }).needs_review_rows;
      const legacyInsert = {
        ...withoutNeedsReviewCol,
        valid_rows: validCount + needsReviewCount,
      };
      const withAssignment = await supabase
        .from("admission_lead_import_batches")
        .insert({
          ...legacyInsert,
          assignment_strategy: assignmentStrategy,
          fixed_assignee_user_id: fixedAssigneeUserId,
        })
        .select("id, scope_id, uploaded_by")
        .single();
      if (!withAssignment.error && withAssignment.data) {
        batch = withAssignment.data as PreviewBatchIdentity;
        batchError = null;
      } else {
        const fallback = await supabase
          .from("admission_lead_import_batches")
          .insert(legacyInsert)
          .select("id, scope_id, uploaded_by")
          .single();
        batch = fallback.data as PreviewBatchIdentity | null;
        batchError = fallback.error;
      }
    }
  }
  if (batchError || !batch || batch.uploaded_by !== ctx.session.user.id || !batch.scope_id) {
    logger.error("Lead import batch create failed", {
      code: batchError?.code ?? "UNKNOWN",
      message: batchError?.message ?? null,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  // Use the scope stamped by the authenticated batch insert, never a client-provided
  // scope. Row payloads were constructed and validated by this server above.
  const ROW_INSERT_CHUNK = 1000;
  const rowsWithBatch = rowsToInsert.map((row) => ({
    ...row,
    batch_id: batch.id,
    scope_id: batch.scope_id,
  }));
  const rowSlices = chunkValues(rowsWithBatch, ROW_INSERT_CHUNK);

  try {
    // Sequential bounded writes avoid contention and the authenticated per-row
    // policy checks that timed out on large previews.
    for (const slice of rowSlices) {
      const { error } = await stagingClient.from("admission_lead_import_rows").insert(slice);
      if (error) {
        logger.error("Lead import rows create failed", {
          code: error.code,
          attempted: slice.length,
        });
        throw new AppError("INTERNAL_ERROR", "Import rows could not be saved. Please upload the file again.");
      }
    }
  } catch (error) {
    // Retire the incomplete preview without deleting any lead or staging row.
    // Preserve the preview counts (the database requires them to sum to total_rows).
    // Never change a batch that has already been confirmed or archived.
    const { error: failureError } = await stagingClient
      .from("admission_lead_import_batches")
      .update({ status: "FAILED", failure_message: "ROW_INSERT_FAILED" })
      .eq("id", batch.id)
      .eq("institution_id", institutionId)
      .eq("scope_id", batch.scope_id)
      .eq("uploaded_by", ctx.session.user.id)
      .eq("status", "PREVIEWED")
      .eq("accepted_rows", 0)
      .is("confirmed_at", null)
      .is("archived_at", null);
    if (failureError) {
      logger.error("Lead import preview retirement failed", { code: failureError.code });
    }
    throw error;
  }

  await audit(ctx.session, "LEAD_IMPORT_PREVIEWED", batch.id, {
    total_rows: totalRows,
    valid_rows: validCount,
    duplicate_rows: duplicateCount,
    needs_review_rows: needsReviewCount,
    invalid_rows: invalidCount,
    optional_warnings_cleared: optionalClearedCount,
    assignment_strategy: assignmentStrategy,
    fixed_assignee_user_id: fixedAssigneeUserId,
  });

  return {
    batchId: batch.id,
    totalRows,
    validRows: validCount,
    duplicateRows: duplicateCount,
    needsReviewRows: needsReviewCount,
    invalidRows: invalidCount,
  };
}

/**
 * College UX: discard unresolved optional enrichment so NEEDS_REVIEW rows become READY.
 * Name + Mobile are preserved; unknown programme/offering/counsellor/email/source are cleared
 * (source falls back to MANUAL_IMPORT).
 */
export async function discardLeadImportOptionalFields(input: unknown): Promise<{
  batchId: string;
  resolvedRows: number;
  validRows: number;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const data = parseOrThrow(admissionLeadImportConfirmSchema, input);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: batch, error: batchError } = await supabase
    .from("admission_lead_import_batches")
    .select("id, status, valid_rows, invalid_rows, needs_review_rows")
    .eq("id", data.batchId)
    .eq("institution_id", institutionId)
    .is("archived_at", null)
    .maybeSingle();
  if (batchError) throw new AppError("INTERNAL_ERROR");
  if (!batch) throw new AppError("NOT_FOUND", "Import batch was not found.");
  if (batch.status !== "PREVIEWED") {
    throw new AppError("CONFLICT", "Only a previewed import can resolve optional fields.");
  }

  let reviewList: Array<{
    id: string;
    normalized_payload: unknown;
    validation_reason: string | null;
  }> = [];
  try {
    reviewList = await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await supabase
          .from("admission_lead_import_rows")
          .select("id, normalized_payload, validation_reason")
          .eq("batch_id", batch.id)
          .eq("institution_id", institutionId)
          .eq("status", "NEEDS_REVIEW")
          .order("row_number", { ascending: true })
          .range(from, to);
        return {
          rows: (data ?? []) as Array<{
            id: string;
            normalized_payload: unknown;
            validation_reason: string | null;
          }>,
          error: error
            ? {
                code: error.code,
                message: error.message,
                details: error.details,
                hint: error.hint,
              }
            : null,
        };
      },
      { pageSize: LOOKUP_PAGE_SIZE, maxPages: 40 },
    );
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Lead import discard optional fields page fetch failed", {
        batchId: batch.id,
        message: error.message,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    throw error;
  }

  const DISCARD_CONCURRENCY = 20;
  let resolved = 0;
  for (let offset = 0; offset < reviewList.length; offset += DISCARD_CONCURRENCY) {
    const slice = reviewList.slice(offset, offset + DISCARD_CONCURRENCY);
    const outcomes = await Promise.all(
      slice.map(async (row) => {
        const normalized = discardLeadImportOptionalWarnings(
          (row.normalized_payload ?? {}) as Partial<AdmissionLeadImportRowNormalizedPayload>,
        );
        // Ensure source always present for intake.
        if (!normalized.source) normalized.source = LEAD_IMPORT_DEFAULT_SOURCE;
        const { error: updateError } = await supabase
          .from("admission_lead_import_rows")
          .update({
            status: "VALID",
            validation_reason: row.validation_reason
              ? `Optional fields discarded: ${row.validation_reason}`
              : "Optional fields discarded — imported with Name + Mobile only.",
            normalized_payload: normalized,
          })
          .eq("id", row.id)
          .eq("institution_id", institutionId)
          .eq("status", "NEEDS_REVIEW");
        return !updateError;
      }),
    );
    resolved += outcomes.filter(Boolean).length;
  }

  const priorNeedsReview = Number(
    (batch as { needs_review_rows?: number | null }).needs_review_rows ?? 0,
  );
  // When needs_review_rows column is present, move resolved rows into valid_rows.
  // Legacy fallback already folded NEEDS_REVIEW into valid_rows at preview time.
  const nextValid =
    priorNeedsReview > 0
      ? Number(batch.valid_rows ?? 0) + resolved
      : Number(batch.valid_rows ?? 0);
  const nextNeedsReview = Math.max(0, priorNeedsReview - resolved);
  const batchUpdate: Record<string, number> = { valid_rows: nextValid };
  if (priorNeedsReview > 0 || "needs_review_rows" in batch) {
    batchUpdate.needs_review_rows = nextNeedsReview;
  }
  await supabase
    .from("admission_lead_import_batches")
    .update(batchUpdate)
    .eq("id", batch.id)
    .eq("institution_id", institutionId)
    .eq("status", "PREVIEWED")
    .is("archived_at", null);

  await audit(ctx.session, "LEAD_IMPORT_OPTIONALS_DISCARDED", batch.id, {
    resolved_rows: resolved,
    valid_rows: nextValid,
    needs_review_rows: nextNeedsReview,
  });

  return { batchId: batch.id, resolvedRows: resolved, validRows: nextValid };
}

export async function confirmLeadImport(input: unknown): Promise<AdmissionLeadImportBatch> {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const data = parseOrThrow(admissionLeadImportConfirmSchema, input);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: batch, error: batchError } = await supabase
    .from("admission_lead_import_batches")
    .select("*")
    .eq("id", data.batchId)
    .eq("institution_id", institutionId)
    .is("archived_at", null)
    .maybeSingle();
  if (batchError) throw new AppError("INTERNAL_ERROR");
  if (!batch) throw new AppError("NOT_FOUND", "Import batch was not found.");
  if (batch.status !== "PREVIEWED") {
    throw new AppError("CONFLICT", "This import batch has already been processed.");
  }
  const needsReview = Number(batch.needs_review_rows ?? 0);
  const readyRows = Number(batch.valid_rows ?? 0);
  const duplicateRows = Number(batch.duplicate_rows ?? 0);
  if (needsReview > 0) {
    throw new AppError(
      "CONFLICT",
      "Resolve optional fields first, or import without optional fields.",
    );
  }
  // Duplicate-only batches still confirm so preview-DUPLICATE attribution can run.
  if (readyRows <= 0 && duplicateRows <= 0) {
    throw new AppError("CONFLICT", "This batch has no ready or duplicate rows to process.");
  }

  // The authenticated read above establishes institution, actor and scope access.
  // Count through the server-only client to avoid per-row RLS cost on large files.
  // Never claim an incomplete preview, including failed previews left by older builds.
  let stagedRows = createServiceRoleClient()
    .from("admission_lead_import_rows")
    .select("id", { count: "exact", head: true })
    .eq("batch_id", batch.id)
    .eq("institution_id", institutionId);
  stagedRows = batch.scope_id
    ? stagedRows.eq("scope_id", batch.scope_id)
    : stagedRows.is("scope_id", null);
  const { count: stagedCount, error: stagedCountError } = await stagedRows;
  if (stagedCountError) {
    logger.error("Lead import preview completeness check failed", { code: stagedCountError.code });
    throw new AppError("INTERNAL_ERROR", "Unable to verify the preview. Please retry.");
  }
  if (stagedCount !== Number(batch.total_rows) || stagedCount === 0) {
    throw new AppError("CONFLICT", "This preview is incomplete. Please upload the file again.");
  }

  const nowIso = new Date().toISOString();
  const { data: claimedBatch } = await supabase
    .from("admission_lead_import_batches")
    .update({
      status: "IMPORTING",
      confirmed_at: nowIso,
      confirmed_by: ctx.session.user.id,
      last_heartbeat_at: nowIso,
      processed_rows: 0,
      failed_rows: 0,
      lease_token: null,
      lease_expires_at: null,
    })
    .eq("id", batch.id)
    .eq("institution_id", institutionId)
    .eq("status", "PREVIEWED")
    .is("archived_at", null)
    .select("id");
  if (!claimedBatch || claimedBatch.length === 0) {
    throw new AppError("CONFLICT", "This import batch has already been processed.");
  }

  // Large jobs acknowledge the confirmed batch immediately instead of holding
  // the user's request for the first processing chunk. The existing page
  // auto-advance and domain-event worker both acquire the same durable lease.
  if (readyRows + duplicateRows > 1_000) {
    return reloadImportBatch(supabase, batch.id, institutionId);
  }
  // Small batches still run the first chunk inline to finish promptly.
  const { processLeadImportChunk } = await import("@/server/services/admissions/lead-import-chunks");
  try {
    await processLeadImportChunk({ batchId: batch.id, institutionId });
  } catch (error) {
    // Batch is already IMPORTING — return it so the page can auto-advance / Continue
    // instead of stranding the user on a generic "Something went wrong" toast.
    logger.error("Lead import first chunk failed after confirm", {
      batchId: batch.id,
      message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    });
    const current = await reloadImportBatch(supabase, batch.id, institutionId).catch(() => null);
    if (current?.status === "IMPORTING") return current;
    throw error instanceof AppError ? error : new AppError("INTERNAL_ERROR");
  }

  return reloadImportBatch(supabase, batch.id, institutionId);
}

async function reloadImportBatch(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  batchId: string,
  institutionId: string,
) {
  const { data: current, error: currentError } = await supabase
    .from("admission_lead_import_batches")
    .select("*")
    .eq("id", batchId)
    .eq("institution_id", institutionId)
    .is("archived_at", null)
    .single();
  if (currentError || !current) {
    logger.error("Lead import batch reload failed", { code: currentError?.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return current as AdmissionLeadImportBatch;
}

/** Runs the next chunk of an IMPORTING batch on demand (same lease as the worker). */
export async function continueLeadImport(input: unknown): Promise<AdmissionLeadImportBatch> {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const data = parseOrThrow(admissionLeadImportConfirmSchema, input);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const current = await reloadImportBatch(supabase, data.batchId, institutionId).catch(() => null);
  if (!current) throw new AppError("NOT_FOUND", "Import batch was not found.");
  // Idempotent: clicking Continue after completion must not show a red conflict toast.
  if (current.status !== "IMPORTING") {
    return current;
  }
  const { processLeadImportChunk } = await import("@/server/services/admissions/lead-import-chunks");
  // Drain several chunks per Continue so bulk files finish without endless refreshes.
  const CONTINUE_BUDGET_MS = 20_000;
  const deadline = Date.now() + CONTINUE_BUDGET_MS;
  try {
    let progressed = false;
    let chunkLimit: number | undefined;
    while (Date.now() < deadline) {
      const result = await processLeadImportChunk({
        batchId: data.batchId,
        institutionId,
        limit: chunkLimit,
      });
      // Null = another caller holds the lease (auto-advance / worker). Soft-success.
      if (!result) {
        if (!progressed) {
          return reloadImportBatch(supabase, data.batchId, institutionId);
        }
        break;
      }
      progressed = true;
      if (result.effectiveLimit) {
        chunkLimit = result.effectiveLimit;
      }
      if (result.remaining === 0 || result.status !== "IMPORTING") break;
    }
  } catch (error) {
    logger.error("Lead import continue chunk failed", {
      batchId: data.batchId,
      message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    });
    const recovered = await reloadImportBatch(supabase, data.batchId, institutionId).catch(() => null);
    const moved =
      recovered &&
      (recovered.status !== "IMPORTING" ||
        Number(recovered.processed_rows ?? 0) > Number(current.processed_rows ?? 0));
    if (moved && recovered) return recovered;
    throw new AppError(
      "INTERNAL_ERROR",
      "Import did not advance. Please retry Continue import.",
    );
  }
  return reloadImportBatch(supabase, data.batchId, institutionId);
}

export async function listLeadImportBatches(): Promise<AdmissionLeadImportBatch[]> {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const supabase = await createAuthenticatedServerClient();
  let request = supabase
    .from("admission_lead_import_batches")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .is("archived_at", null)
    .order("uploaded_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(50);
  // Scoped importers only see their own upload history.
  if (!ctx.canManageLeadOps) {
    request = request.eq("uploaded_by", ctx.session.user.id);
  }
  const { data, error } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionLeadImportBatch[];
}

export async function getLeadImportBatch(
  batchId: string,
  options: { page?: string | string[]; pageSize?: string | string[]; filter?: string | string[] } = {},
): Promise<AdmissionLeadImportPage> {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const input = parseOrThrow(admissionLeadImportConfirmSchema, { batchId });
  const requestedPage =
    typeof options.page === "string" && /^\d+$/.test(options.page)
      ? Math.min(Number(options.page), 2_147_483_647)
      : 1;
  const pageSize =
    ADMISSION_LEAD_IMPORT_PAGE_SIZES.find((size) => String(size) === options.pageSize) ?? 50;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("get_admission_lead_import_page", {
    p_batch_id: input.batchId,
    p_institution_id: ctx.session.user.institution_id,
    p_page: Math.max(1, requestedPage),
    p_page_size: pageSize,
  });
  if (error) {
    logger.error("Lead import page RPC failed", {
      batchId: input.batchId,
      code: error.code,
      message: error.message,
    });
    throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
  }
  if (!data) throw new AppError("NOT_FOUND", "Import batch was not found.");
  const detail = data as AdmissionLeadImportPage;
  // The existing page RPC authorizes the batch (active actor, ownership, institution
  // and REAL/TEST visibility). Only after that succeeds, allow a scoped staging read.
  // Using the exact authorized batch scope avoids expensive per-row policy calls.
  // Legacy null-scope batches retain the authenticated RLS path.
  const filters: AdmissionLeadImportRowFilter[] = ["all", "ready", "duplicates", "review", "invalid", "failed", "imported"];
  const filter: AdmissionLeadImportRowFilter = typeof options.filter === "string" && filters.includes(options.filter as AdmissionLeadImportRowFilter)
    ? options.filter as AdmissionLeadImportRowFilter
    : "all";
  if (filter === "all") return { ...detail, filter, filteredTotal: detail.counts.total };

  const matchCounts = {
    ready: detail.counts.ready,
    duplicates: detail.counts.duplicates,
    review: detail.counts.needsReview,
    invalid: detail.counts.invalid,
    failed: detail.counts.failed,
    imported: detail.counts.accepted,
  };
  const filteredTotal = matchCounts[filter];
  const totalPages = Math.ceil(filteredTotal / pageSize);
  const page = Math.min(Math.max(1, requestedPage), Math.max(1, totalPages));
  if (filteredTotal === 0) return { ...detail, filter, filteredTotal, page, totalPages, rows: [] };

  if (detail.batch.id !== input.batchId || detail.batch.institution_id !== ctx.session.user.institution_id) {
    throw new AppError("NOT_FOUND", "Import batch was not found.");
  }
  const filteredClient = detail.batch.scope_id ? createServiceRoleClient() : supabase;
  let query = filteredClient.from("admission_lead_import_rows")
    .select("*", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("batch_id", input.batchId);
  if (detail.batch.scope_id) query = query.eq("scope_id", detail.batch.scope_id);
  switch (filter) {
    case "ready": query = query.eq("status", "VALID"); break;
    case "review": query = query.eq("status", "NEEDS_REVIEW"); break;
    case "invalid": query = query.eq("status", "INVALID"); break;
    case "imported": query = query.eq("status", "ACCEPTED"); break;
    case "failed": query = query.eq("status", "SKIPPED").is("created_lead_id", null); break;
    case "duplicates": query = query.or("status.eq.DUPLICATE,and(status.eq.SKIPPED,created_lead_id.not.is.null)"); break;
  }
  const { data: filtered, error: filteredError, count: scopedFilteredTotal } = await query.order("row_number", { ascending: true }).range((page - 1) * pageSize, page * pageSize - 1);
  if (filteredError) {
    logger.error("Lead import filtered rows failed", { code: filteredError.code, batchId: input.batchId });
    throw new AppError("INTERNAL_ERROR", "Unable to load filtered rows. Please retry.");
  }
  const actualTotal = scopedFilteredTotal ?? filteredTotal;
  return { ...detail, filter, filteredTotal: actualTotal, page, totalPages: Math.ceil(actualTotal / pageSize), rows: (filtered ?? []) as AdmissionLeadImportRow[] };

}

export async function deleteLeadImportBatches(input: unknown): Promise<number> {
  requireConfigured();
  await requireAdmissionsImportHistoryAdmin();
  const { batchIds, reason, confirmed } = parseOrThrow(admissionLeadImportDeleteSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("delete_admission_lead_import_batches", {
    p_batch_ids: [...new Set(batchIds)],
    p_reason: reason,
    p_confirmed: confirmed,
  });
  if (error?.code === "42501") throw new AppError("FORBIDDEN");
  if (error?.code === "P0002") {
    throw new AppError("NOT_FOUND", "An import batch was not found. Refresh the import history.");
  }
  if (error?.code === "55000") {
    throw new AppError("CONFLICT", "Imports in progress cannot be deleted.");
  }
  if (error?.code === "22023") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Select batches, confirm deletion, and provide a reason.",
    );
  }
  if (error || typeof data !== "number") {
    throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
  }
  return data;
}

export async function exportLeadImportRejectedCsv(batchId: string) {
  return exportLeadImportRowsCsv(batchId, "INVALID");
}

export async function exportLeadImportDuplicateCsv(batchId: string) {
  return exportLeadImportRowsCsv(batchId, "DUPLICATE");
}

export async function exportLeadImportReviewCsv(batchId: string) {
  return exportLeadImportRowsCsv(batchId, "NEEDS_REVIEW");
}

async function exportLeadImportRowsCsv(batchId: string, status: "INVALID" | "DUPLICATE" | "NEEDS_REVIEW") {
  requireConfigured();
  const ctx = await requireAdmissionsBulkLeadImporter();
  const input = parseOrThrow(admissionLeadImportConfirmSchema, { batchId });
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data: batch, error: batchError } = await supabase
    .from("admission_lead_import_batches")
    .select("id, scope_id")
    .eq("id", input.batchId)
    .eq("institution_id", institutionId)
    .is("archived_at", null)
    .maybeSingle();
  if (batchError) throw new AppError("INTERNAL_ERROR", undefined, { cause: batchError });
  if (!batch) throw new AppError("NOT_FOUND", "Import batch was not found.");

  // The authenticated parent read above enforces access. Export only rows in the
  // same verified batch and scope; legacy null-scope exports still use RLS.
  const exportScopeId = batch.scope_id;
  const exportClient = exportScopeId ? createServiceRoleClient() : supabase;
  const pageSize = 500;
  const statusFilter = status === "DUPLICATE"
    ? "status.eq.DUPLICATE,and(status.eq.SKIPPED,created_lead_id.not.is.null)"
    : status === "NEEDS_REVIEW" ? "status.eq.NEEDS_REVIEW" : "status.eq.INVALID,and(status.eq.SKIPPED,created_lead_id.is.null)";
  const headers = [
    "Row Number",
    "Student Name",
    "Mobile Number",
    "Email",
    "Programme",
    "Offering",
    "Lead Source",
    "College Name",
    "College Degree",
    "Counsellor Email",
    "Enquiry Summary",
    "status",
    "reason",
    "existing_lead_id",
  ];
  const encoder = new TextEncoder();

  async function readPage(afterRow: number) {
    let query = exportClient
      .from("admission_lead_import_rows")
      .select("row_number,status,normalized_payload,sanitized_payload,validation_reason,match_reason,existing_lead_id,created_lead_id")
      .eq("batch_id", input.batchId)
      .eq("institution_id", institutionId)
      .or(statusFilter);
    if (exportScopeId) query = query.eq("scope_id", exportScopeId);
    const { data, error } = await query
      .gt("row_number", afterRow)
      .order("row_number", { ascending: true })
      .limit(pageSize);
    if (error) throw new AppError("INTERNAL_ERROR", undefined, { cause: error });
    return data ?? [];
  }

  const firstPage = await readPage(0);
  async function* csvChunks() {
    yield encoder.encode(headers.join(",") + "\r\n");
    let page = firstPage;
    while (page.length > 0) {
      yield encoder.encode(page.map(formatRow).join("\r\n") + "\r\n");
      if (page.length < pageSize) return;
      page = await readPage(page[page.length - 1].row_number);
    }
  }

  function formatRow(row: Pick<AdmissionLeadImportRow,
    "row_number" | "status" | "normalized_payload" | "sanitized_payload" | "validation_reason" |
    "match_reason" | "existing_lead_id" | "created_lead_id">) {
    const normalized = (row.normalized_payload ?? {}) as Record<string, unknown>;
    const sanitized = (row.sanitized_payload ?? {}) as Record<string, string>;
    const first = String(normalized.firstName ?? sanitized.first_name ?? "");
    const last = String(normalized.lastName ?? sanitized.last_name ?? "");
    const studentName =
      `${first} ${last === "-" ? "" : last}`.trim() ||
      sanitized.student_name ||
      sanitized["Student Name"] ||
      "";
    const reason = (row.status === "DUPLICATE" ? row.match_reason : row.validation_reason) ?? "";
    return [
      String(row.row_number),
      studentName,
      String(normalized.mobile ?? sanitized.mobile ?? sanitized["Mobile Number"] ?? ""),
      String(normalized.email ?? sanitized.email ?? sanitized.Email ?? ""),
      String(sanitized.programme_code ?? sanitized.programme ?? sanitized.Programme ?? ""),
      String(sanitized.offering_code ?? sanitized.offering ?? sanitized.Offering ?? ""),
      String(sanitized.source ?? sanitized.lead_source ?? sanitized["Lead Source"] ?? normalized.source ?? ""),
      String(sanitized.college_name ?? normalized.collegeName ?? ""),
      String(sanitized.college_degree ?? normalized.collegeDegree ?? ""),
      String(sanitized.counsellor_email ?? ""),
      String(sanitized.enquiry_summary ?? normalized.enquirySummary ?? ""),
      row.status,
      reason,
      row.existing_lead_id ?? (status === "DUPLICATE" ? row.created_lead_id : null) ?? "",
    ].map(escapeCsvCell).join(",");
  }

  const chunks = csvChunks();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await chunks.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await chunks.return(undefined);
    },
  });
}
