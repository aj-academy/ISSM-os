import "server-only";

import { toCsv } from "@/lib/imports/csv";
import { sanitizeImportRaw } from "@/lib/imports/sanitize";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionLeadImportConfirmSchema,
  admissionLeadImportPreviewMetaSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsLeadOpsManager,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { parseImportFile, inspectImportFile } from "@/server/services/imports/parse-file";
import {
  validateImportColumnMapping,
  type ImportColumnMapping,
} from "@/lib/admissions/import-column-mapping";
import {
  canonicalIntakeMobile,
  resolveIntakeSource,
} from "@/lib/admissions/lead-intake-helpers";
import {
  type AdmissionLeadImportAssignmentStrategy,
  type AdmissionLeadImportBatch,
  type AdmissionLeadImportPreviewSummary,
  type AdmissionLeadImportRow,
  type AdmissionLeadImportRowNormalizedPayload,
  type AdmissionLeadSource,
} from "@/types/admissions";
import { assertAssigneeEligible } from "@/server/services/admissions/lead-assignment";
import type { RoleCode } from "@/types/roles";

const FRIENDLY_TEMPLATE_HEADERS = [
  "Student Name",
  "Mobile Number",
  "Email",
  "Programme",
  "Offering",
  "Lead Source",
  "Counsellor Email",
  "Enquiry Summary",
] as const;

const OPEN_LEAD_STATUSES_EXCLUDED = ["CLOSED", "NOT_INTERESTED"] as const;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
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
 * Interactive mapping + aliases accept vendor headers at upload time.
 */
export function getLeadImportTemplateCsv(): string {
  return toCsv(
    [...FRIENDLY_TEMPLATE_HEADERS],
    [
      [
        "Riya Shah",
        "9876543210",
        "riya.sample@example.com",
        "MBA",
        "FALL26:MBA",
        "MANUAL_IMPORT",
        "counsellor@example.com",
        "SAMPLE DATA — interested in evening MBA.",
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
    [
      "Riya Shah",
      "9876543210",
      "riya.sample@example.com",
      "MBA",
      "FALL26:MBA",
      "MANUAL_IMPORT",
      "counsellor@example.com",
      "SAMPLE DATA — interested in evening MBA.",
    ],
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, "Leads");
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
  return new Uint8Array(buffer);
}

const MOBILE_DIGITS_MIN = 10;
const MOBILE_DIGITS_MAX = 15;

/** Same canonical form the intake engine and admission_leads.mobile_canonical use. */
function normalizeMobileForCheck(value: string) {
  return canonicalIntakeMobile(value);
}

type RowValidation = {
  status: "VALID" | "INVALID";
  reason: string | null;
  normalized: Partial<AdmissionLeadImportRowNormalizedPayload>;
};

type LookupMaps = {
  programmesByCode: Map<string, { id: string }>;
  offeringsByCode: Map<string, { id: string; programmeId: string }>;
  counsellorsByEmail: Map<string, { id: string }>;
};

async function loadLookupMaps(institutionId: string): Promise<LookupMaps> {
  const supabase = await createAuthenticatedServerClient();
  const [programmesResult, offeringsResult, staffResult] = await Promise.all([
    supabase.from("programmes").select("id, code").eq("institution_id", institutionId),
    supabase
      .from("admission_program_offerings")
      .select(
        "id, programme_id, programmes!admission_program_offerings_programme_id_fkey ( code ), admission_intakes!admission_program_offerings_admission_intake_id_fkey ( code )",
      )
      .eq("institution_id", institutionId),
    supabase
      .from("admissions_staff_memberships")
      .select(
        "user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner ( id, email, status )",
      )
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("role_code", ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "COUNSELLOR"]),
  ]);

  if (programmesResult.error || offeringsResult.error || staffResult.error) {
    logger.error("Lead import lookup maps failed", {
      programmes: programmesResult.error?.message ?? null,
      offerings: offeringsResult.error?.message ?? null,
      staff: staffResult.error?.message ?? null,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const programmesByCode = new Map<string, { id: string }>();
  for (const row of programmesResult.data ?? []) {
    programmesByCode.set(String(row.code).trim().toLowerCase(), { id: row.id });
  }

  const offeringsByCode = new Map<string, { id: string; programmeId: string }>();
  for (const row of offeringsResult.data ?? []) {
    const programme = Array.isArray(row.programmes) ? row.programmes[0] : row.programmes;
    const intake = Array.isArray(row.admission_intakes) ? row.admission_intakes[0] : row.admission_intakes;
    if (!programme || !intake) continue;
    const key = `${String(intake.code).trim().toLowerCase()}:${String(programme.code).trim().toLowerCase()}`;
    offeringsByCode.set(key, { id: row.id, programmeId: row.programme_id });
  }

  const counsellorsByEmail = new Map<string, { id: string }>();
  for (const row of staffResult.data ?? []) {
    const user = Array.isArray(row.users) ? row.users[0] : row.users;
    if (!user || user.status !== "ACTIVE") continue;
    counsellorsByEmail.set(String(user.email).trim().toLowerCase(), { id: user.id });
  }

  return { programmesByCode, offeringsByCode, counsellorsByEmail };
}

function splitStudentName(value: string): { firstName: string; lastName: string } {
  const trimmed = value.trim().replace(/\s+/g, " ");
  const spaceIndex = trimmed.indexOf(" ");
  if (spaceIndex === -1) return { firstName: trimmed, lastName: "" };
  return {
    firstName: trimmed.slice(0, spaceIndex),
    lastName: trimmed.slice(spaceIndex + 1),
  };
}

function validateRow(
  row: Record<string, string>,
  lookups: LookupMaps,
  fixedSource: AdmissionLeadSource | null,
  options: { validateCounsellorColumn: boolean } = { validateCounsellorColumn: true },
): RowValidation {
  const reasons: string[] = [];

  let firstName = (row.first_name ?? "").trim();
  let lastName = (row.last_name ?? "").trim();
  if ((!firstName || !lastName) && row.student_name) {
    const split = splitStudentName(row.student_name);
    firstName = firstName || split.firstName;
    lastName = lastName || split.lastName;
  }
  if (!firstName) reasons.push("First name is required.");
  if (!lastName) reasons.push("Last name is required.");

  const middleName = (row.middle_name ?? "").trim() || null;

  const mobileRaw = (row.mobile ?? "").trim();
  const mobileDigits = normalizeMobileForCheck(mobileRaw);
  if (!mobileRaw) {
    reasons.push("Mobile number is required.");
  } else if (mobileDigits.length < MOBILE_DIGITS_MIN || mobileDigits.length > MOBILE_DIGITS_MAX) {
    reasons.push("Mobile number must have 10 to 15 digits.");
  }

  const emailRaw = (row.email ?? "").trim();
  let email: string | null = null;
  if (emailRaw) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      reasons.push("Email is invalid.");
    } else {
      email = emailRaw.toLowerCase();
    }
  }

  const sourceRaw = (fixedSource ?? row.source ?? "").trim();
  let source: AdmissionLeadSource | null = null;
  if (!sourceRaw) {
    reasons.push("Source is required.");
  } else {
    source = resolveIntakeSource(sourceRaw);
    if (!source) reasons.push(`Source "${sourceRaw}" is not recognized.`);
  }

  let programmeId: string | null = null;
  const programmeCode = (row.programme_code ?? "").trim();
  if (programmeCode) {
    const match = lookups.programmesByCode.get(programmeCode.toLowerCase());
    if (!match) {
      reasons.push(`Programme code "${programmeCode}" was not found.`);
    } else {
      programmeId = match.id;
    }
  }

  let admissionProgramOfferingId: string | null = null;
  const offeringCode = (row.offering_code ?? "").trim();
  if (offeringCode) {
    const match = lookups.offeringsByCode.get(offeringCode.toLowerCase());
    if (!match) {
      reasons.push(`Offering code "${offeringCode}" was not found.`);
    } else {
      admissionProgramOfferingId = match.id;
      programmeId = programmeId ?? match.programmeId;
    }
  }

  let counsellorUserId: string | null = null;
  const counsellorEmail = (row.counsellor_email ?? "").trim();
  if (options.validateCounsellorColumn && counsellorEmail) {
    const match = lookups.counsellorsByEmail.get(counsellorEmail.toLowerCase());
    if (!match) {
      reasons.push(`Counsellor "${counsellorEmail}" is not an active Admissions staff member.`);
    } else {
      counsellorUserId = match.id;
    }
  }

  const enquirySummary = (row.enquiry_summary ?? "").trim() || null;

  const normalized: Partial<AdmissionLeadImportRowNormalizedPayload> = {
    firstName,
    middleName,
    lastName,
    mobile: mobileRaw,
    email,
    programmeId,
    admissionProgramOfferingId,
    source: source ?? undefined,
    counsellorUserId,
    enquirySummary,
  };

  if (reasons.length > 0) {
    return { status: "INVALID", reason: reasons.join(" "), normalized };
  }
  return { status: "VALID", reason: null, normalized };
}

export async function inspectLeadImportFile(file: File) {
  requireConfigured();
  await requireAdmissionsLeadOpsManager();
  return inspectImportFile(file, { rejectOverLimit: true });
}

export async function previewLeadImport(
  file: File,
  options: {
    fixedSource?: AdmissionLeadSource | null;
    columnMapping?: ImportColumnMapping | null;
    assignmentStrategy?: AdmissionLeadImportAssignmentStrategy;
    fixedAssigneeUserId?: string | null;
  } = {},
): Promise<AdmissionLeadImportPreviewSummary> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const meta = admissionLeadImportPreviewMetaSchema.parse({
    fixedSource: options.fixedSource ?? null,
    assignmentStrategy: options.assignmentStrategy ?? "COUNSELLOR_COLUMN",
    fixedAssigneeUserId: options.fixedAssigneeUserId ?? "",
  });
  const assignmentStrategy = meta.assignmentStrategy;
  const fixedAssigneeUserId =
    assignmentStrategy === "FIXED_STAFF" ? (meta.fixedAssigneeUserId ?? null) : null;

  if (options.columnMapping && Object.keys(options.columnMapping).length > 0) {
    const mappingError = validateImportColumnMapping(options.columnMapping, {
      requireSource: !meta.fixedSource,
    });
    if (mappingError) {
      throw new AppError("VALIDATION_ERROR", mappingError);
    }
  }

  const rows = await parseImportFile(file, {
    columnMapping: options.columnMapping,
    rejectOverLimit: true,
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
    const validation = validateRow(row, lookups, meta.fixedSource ?? null, {
      validateCounsellorColumn,
    });
    return { rowNumber, raw: row, validation };
  });

  const validMobiles = new Set(
    validatedRows
      .filter((r) => r.validation.status === "VALID" && r.validation.normalized.mobile)
      .map((r) => normalizeMobileForCheck(r.validation.normalized.mobile as string)),
  );
  const validEmails = new Set(
    validatedRows
      .filter((r) => r.validation.status === "VALID" && r.validation.normalized.email)
      .map((r) => (r.validation.normalized.email as string).toLowerCase()),
  );

  const existingLeadsByMobile = new Map<string, { id: string }>();
  const existingLeadsByEmail = new Map<string, { id: string }>();
  // Indexed normalized lookups — no table-wide open-lead scan, no arbitrary row limit.
  if (validMobiles.size > 0) {
    const { data, error } = await supabase
      .from("admission_leads")
      .select("id, mobile_canonical")
      .eq("institution_id", institutionId)
      .in("mobile_canonical", [...validMobiles])
      .not("status", "in", `(${OPEN_LEAD_STATUSES_EXCLUDED.join(",")})`);
    if (error) {
      logger.error("Lead import mobile duplicate lookup failed", {
        code: error.code,
        message: error.message,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const lead of data ?? []) {
      const key = (lead.mobile_canonical as string | null) ?? "";
      if (key && !existingLeadsByMobile.has(key)) {
        existingLeadsByMobile.set(key, { id: lead.id as string });
      }
    }
  }
  if (validEmails.size > 0) {
    const { data, error } = await supabase
      .from("admission_leads")
      .select("id, email_normalized")
      .eq("institution_id", institutionId)
      .in("email_normalized", [...validEmails])
      .not("status", "in", `(${OPEN_LEAD_STATUSES_EXCLUDED.join(",")})`);
    if (error) {
      logger.error("Lead import email duplicate lookup failed", {
        code: error.code,
        message: error.message,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const lead of data ?? []) {
      const key = (lead.email_normalized as string | null) ?? "";
      if (key && !existingLeadsByEmail.has(key)) {
        existingLeadsByEmail.set(key, { id: lead.id as string });
      }
    }
  }

  let validCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;

  const rowsToInsert = validatedRows.map(({ rowNumber, raw, validation }) => {
    let status: "VALID" | "DUPLICATE" | "INVALID" = validation.status;
    let matchReason: string | null = null;
    let existingLeadId: string | null = null;

    if (status === "VALID") {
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

    if (status === "VALID") validCount += 1;
    else if (status === "DUPLICATE") duplicateCount += 1;
    else invalidCount += 1;

    return {
      institution_id: institutionId,
      row_number: rowNumber,
      status,
      validation_reason: status === "INVALID" ? validation.reason : null,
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
    accepted_rows: 0,
    uploaded_by: ctx.session.user.id,
  };

  let batch: { id: string } | null = null;
  let batchError: { code?: string; message?: string; details?: string } | null = null;
  {
    const first = await supabase
      .from("admission_lead_import_batches")
      .insert({
        ...baseInsert,
        assignment_strategy: assignmentStrategy,
        fixed_assignee_user_id: fixedAssigneeUserId,
      })
      .select("id")
      .single();
    batch = first.data as { id: string } | null;
    batchError = first.error;
    // Fallback when migration columns are not applied yet (or schema cache is stale).
    if (batchError) {
      const fallback = await supabase
        .from("admission_lead_import_batches")
        .insert(baseInsert)
        .select("id")
        .single();
      batch = fallback.data as { id: string } | null;
      batchError = fallback.error;
    }
  }
  if (batchError || !batch) {
    logger.error("Lead import batch create failed", {
      code: batchError?.code ?? "UNKNOWN",
      message: batchError?.message ?? null,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const { error: rowsError } = await supabase.from("admission_lead_import_rows").insert(
    rowsToInsert.map((row) => ({ ...row, batch_id: batch.id })),
  );
  if (rowsError) {
    logger.error("Lead import rows create failed", {
      code: rowsError.code,
      message: rowsError.message,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  await audit(ctx.session, "LEAD_IMPORT_PREVIEWED", batch.id, {
    total_rows: totalRows,
    valid_rows: validCount,
    duplicate_rows: duplicateCount,
    invalid_rows: invalidCount,
    assignment_strategy: assignmentStrategy,
    fixed_assignee_user_id: fixedAssigneeUserId,
  });

  return {
    batchId: batch.id,
    totalRows,
    validRows: validCount,
    duplicateRows: duplicateCount,
    invalidRows: invalidCount,
  };
}

export async function confirmLeadImport(input: unknown): Promise<AdmissionLeadImportBatch> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const data = parseOrThrow(admissionLeadImportConfirmSchema, input);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: batch, error: batchError } = await supabase
    .from("admission_lead_import_batches")
    .select("*")
    .eq("id", data.batchId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (batchError) throw new AppError("INTERNAL_ERROR");
  if (!batch) throw new AppError("NOT_FOUND", "Import batch was not found.");
  if (batch.status !== "PREVIEWED") {
    throw new AppError("CONFLICT", "This import batch has already been processed.");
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
    .select("id");
  if (!claimedBatch || claimedBatch.length === 0) {
    throw new AppError("CONFLICT", "This import batch has already been processed.");
  }

  // First chunk runs inline so small files finish immediately; larger files
  // continue in the Admissions worker (lease + heartbeat, crash-safe).
  const { processLeadImportChunk } = await import("@/server/services/admissions/lead-import-chunks");
  await processLeadImportChunk({ batchId: batch.id, institutionId });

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
  const ctx = await requireAdmissionsLeadOpsManager();
  const data = parseOrThrow(admissionLeadImportConfirmSchema, input);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const current = await reloadImportBatch(supabase, data.batchId, institutionId).catch(() => null);
  if (!current) throw new AppError("NOT_FOUND", "Import batch was not found.");
  if (current.status !== "IMPORTING") {
    throw new AppError("CONFLICT", "Only an import in progress can be continued.");
  }
  const { processLeadImportChunk } = await import("@/server/services/admissions/lead-import-chunks");
  const result = await processLeadImportChunk({ batchId: data.batchId, institutionId });
  if (!result) {
    throw new AppError("CONFLICT", "This import is already being processed. Refresh in a moment.");
  }
  return reloadImportBatch(supabase, data.batchId, institutionId);
}

export async function listLeadImportBatches(): Promise<AdmissionLeadImportBatch[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_import_batches")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .order("uploaded_at", { ascending: false })
    .limit(50);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as AdmissionLeadImportBatch[];
}

export async function getLeadImportBatch(batchId: string): Promise<{
  batch: AdmissionLeadImportBatch;
  rows: AdmissionLeadImportRow[];
}> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId)) {
    throw new AppError("VALIDATION_ERROR", "Select a valid import batch.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: batch, error: batchError } = await supabase
    .from("admission_lead_import_batches")
    .select("*")
    .eq("id", batchId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (batchError) throw new AppError("INTERNAL_ERROR");
  if (!batch) throw new AppError("NOT_FOUND", "Import batch was not found.");

  const { data: rows, error: rowsError } = await supabase
    .from("admission_lead_import_rows")
    .select("*")
    .eq("batch_id", batchId)
    .eq("institution_id", ctx.session.user.institution_id)
    .order("row_number", { ascending: true });
  if (rowsError) throw new AppError("INTERNAL_ERROR");

  return {
    batch: batch as AdmissionLeadImportBatch,
    rows: (rows ?? []) as AdmissionLeadImportRow[],
  };
}

export async function exportLeadImportRejectedCsv(batchId: string): Promise<string> {
  return exportLeadImportRowsCsv(batchId, "INVALID");
}

export async function exportLeadImportDuplicateCsv(batchId: string): Promise<string> {
  return exportLeadImportRowsCsv(batchId, "DUPLICATE");
}

async function exportLeadImportRowsCsv(
  batchId: string,
  status: "INVALID" | "DUPLICATE",
): Promise<string> {
  const { rows } = await getLeadImportBatch(batchId);
  const filtered =
    status === "INVALID"
      ? rows.filter((row) => row.status === "INVALID" || row.status === "SKIPPED")
      : rows.filter((row) => row.status === "DUPLICATE");
  const headers = [
    "Student Name",
    "Mobile Number",
    "Email",
    "Programme",
    "Offering",
    "Lead Source",
    "status",
    "reason",
    "existing_lead_id",
  ];
  const csvRows = filtered.map((row) => {
    const normalized = (row.normalized_payload ?? {}) as Record<string, unknown>;
    const sanitized = (row.sanitized_payload ?? {}) as Record<string, string>;
    const first = String(normalized.firstName ?? sanitized.first_name ?? "");
    const last = String(normalized.lastName ?? sanitized.last_name ?? "");
    const studentName =
      `${first} ${last}`.trim() ||
      sanitized.student_name ||
      sanitized["Student Name"] ||
      "";
    const reason =
      status === "INVALID"
        ? row.validation_reason ?? ""
        : row.match_reason ?? "";
    return [
      studentName,
      String(normalized.mobile ?? sanitized.mobile ?? sanitized["Mobile Number"] ?? ""),
      String(normalized.email ?? sanitized.email ?? sanitized.Email ?? ""),
      String(sanitized.programme_code ?? sanitized.Programme ?? ""),
      String(sanitized.offering_code ?? sanitized.Offering ?? ""),
      String(normalized.source ?? sanitized.source ?? sanitized["Lead Source"] ?? ""),
      row.status,
      reason,
      row.existing_lead_id ?? "",
    ];
  });
  return toCsv(headers, csvRows);
}
