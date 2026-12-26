import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { placementReadableLabel } from "@/lib/placement/display-label";
import {
  assertCanTransitionDrive,
  assertDriveSchedule,
  assertDriveUpdatable,
} from "@/lib/placement/drive-lifecycle";
import { toInstitutionInstant, assertInstitutionTimeZone } from "@/lib/placement/institution-datetime";
import { driveListOffset, type DriveListQuery } from "@/lib/placement/drive-query";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { validateCompanyApplicationUrl } from "@/lib/placement/company-application-url";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  driveCancelSchema,
  driveInputSchema,
  driveTransitionSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManagePlacementDrives } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { attachPlacementJdPdf, clearPlacementJdPdf } from "@/server/services/placement/jd-documents";
import {
  driveAuditSnapshot,
  type PlacementDrive,
  type PlacementDriveStatus,
} from "@/types/placement";

/** Disambiguate dual FKs to placement_companies (company_id + composite institution). */
const DRIVE_COMPANY_EMBED =
  "placement_companies!placement_drives_company_id_fkey(company_code, company_name)";

const DRIVE_SELECT =
  `id, institution_id, company_id, drive_code, title, job_role, job_description, jd_source, jd_pdf_storage_bucket, jd_pdf_storage_path, jd_pdf_file_name, jd_pdf_mime_type, jd_pdf_size_bytes, employment_type, ctc_min, ctc_max, ctc_currency, job_location, work_mode, application_audience, application_method, company_application_url, registration_opens_at, registration_deadline, drive_start_at, drive_end_at, status, internal_notes, cancellation_reason, cancelled_at, created_at, updated_at, ${DRIVE_COMPANY_EMBED}`;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function requireManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementDrives(session.roles);
  return session;
}

function parseDriveInput(input: unknown, timeZone: string | null) {
  const parsed = driveInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const data = parsed.data;
  return {
    ...data,
    registrationOpensAt: toInstitutionInstant(data.registrationOpensAt, timeZone),
    registrationDeadline: toInstitutionInstant(data.registrationDeadline, timeZone),
    driveStartAt: toInstitutionInstant(data.driveStartAt, timeZone),
    driveEndAt: toInstitutionInstant(data.driveEndAt, timeZone),
  };
}

function mapTransitionError(error: { message?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_DRIVE_CONFLICT")) {
    throw new AppError("CONFLICT", "This drive was changed by another action. Refresh and try again.");
  }
  if (message.includes("PLACEMENT_DRIVE_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can manage placement drives.");
  }
  if (message.includes("PLACEMENT_DRIVE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  if (message.includes("PLACEMENT_DRIVE_ELIGIBILITY_EMPTY")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Add a qualification candidate or a manual candidate before opening this drive.",
    );
  }
  if (message.includes("PLACEMENT_DRIVE_ELIGIBILITY")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Generate the eligibility snapshot before opening this placement drive.",
    );
  }
  if (message.includes("PLACEMENT_DRIVE_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapDriveWriteError(error: { code?: string }) {
  if (error.code === "23505") {
    throw new AppError("CONFLICT", "A drive with this code already exists.");
  }
  if (error.code === "23503") {
    throw new AppError("VALIDATION_ERROR", "The selected company does not belong to this institution.");
  }
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: SessionUser,
  action: "PLACEMENT_DRIVE_CREATED" | "PLACEMENT_DRIVE_UPDATED",
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
  reason?: string | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: "SUPER_ADMIN",
    action,
    entityType: "PLACEMENT_DRIVE",
    entityId,
    before,
    after,
    reason,
  });
}

function resolvedCompanyApplicationUrl(data: ReturnType<typeof parseDriveInput>) {
  if (data.applicationMethod !== "COMPANY_FORM") return null;
  const validated = validateCompanyApplicationUrl(data.companyApplicationUrl);
  if (!validated.ok) {
    throw new AppError("VALIDATION_ERROR", validated.message, {
      fieldErrors: { companyApplicationUrl: validated.message },
    });
  }
  return validated.url;
}

function toWriteRow(
  data: ReturnType<typeof parseDriveInput>,
  actorUserId: string,
  options: { jdMode: "create" | "keep-pdf" | "typed" },
) {
  const base = {
    company_id: data.companyId,
    title: data.title,
    job_role: data.jobRole,
    job_description: data.jobDescription,
    employment_type: data.employmentType,
    ctc_min: data.ctcMin,
    ctc_max: data.ctcMax,
    ctc_currency: data.ctcCurrency,
    job_location: data.jobLocation,
    work_mode: data.workMode,
    application_audience: data.applicationAudience,
    application_method: data.applicationMethod,
    company_application_url: resolvedCompanyApplicationUrl(data),
    registration_opens_at: data.registrationOpensAt,
    registration_deadline: data.registrationDeadline,
    drive_start_at: data.driveStartAt,
    drive_end_at: data.driveEndAt,
    internal_notes: data.internalNotes,
    updated_by: actorUserId,
  };
  if (options.jdMode === "keep-pdf") {
    return base;
  }
  return {
    ...base,
    jd_source: "TYPED" as const,
    jd_pdf_storage_bucket: null,
    jd_pdf_storage_path: null,
    jd_pdf_file_name: null,
    jd_pdf_mime_type: null,
    jd_pdf_size_bytes: null,
  };
}

export type PlacementJdPdfUpload = {
  fileName: string;
  mimeType: string;
  byteSize: number;
  bytes: Uint8Array;
};

async function loadActiveCompany(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  companyId: string,
) {
  const { data, error } = await supabase
    .from("placement_companies")
    .select("id, institution_id, status, company_code, company_name")
    .eq("id", companyId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    logger.error("Placement company lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Company was not found.");
  }
  if (data.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You cannot use a company from another institution.");
  }
  if (data.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Select an active company.");
  }
  return data;
}

async function loadDrive(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  id: string,
) {
  const { data, error } = await supabase
    .from("placement_drives")
    .select("*")
    .eq("id", id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    logger.error("Placement drive get failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  return data as PlacementDrive;
}

export async function listActivePlacementCompanyOptions() {
  const session = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_companies")
    .select("id, company_code, company_name")
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("company_name", { ascending: true })
    .limit(200);
  if (error) {
    logger.error("Active placement company options failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => ({
    id: row.id as string,
    label: placementReadableLabel(String(row.company_name)),
  }));
}

export async function listPlacementDrives(query: DriveListQuery) {
  const session = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  const from = driveListOffset(query);
  let request = supabase
    .from("placement_drives")
    .select(DRIVE_SELECT, { count: "exact" })
    .eq("institution_id", session.user.institution_id)
    .order(query.orderColumn, { ascending: query.ascending })
    .order("id", { ascending: true })
    .range(from, from + query.pageSize - 1);

  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }
  if (query.companyId) {
    request = request.eq("company_id", query.companyId);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(
      ["drive_code", "title", "job_role", "job_location"],
      term,
    );
    if (filters) request = request.or(filters);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Placement drive list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return { items: (data ?? []) as unknown as PlacementDrive[], total: count ?? 0 };
}

export async function getPlacementDrive(id: string) {
  const session = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  return loadDrive(supabase, session.user.institution_id, id);
}

export async function createPlacementDrive(
  input: unknown,
  requestedInstitutionId?: string,
  jdPdf?: PlacementJdPdfUpload | null,
) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const timeZone = await getInstitutionTimezone(institutionId);
  const data = parseDriveInput(input, timeZone);
  if (data.jdSource === "PDF" && !jdPdf) {
    throw new AppError("VALIDATION_ERROR", "Upload a JD PDF.", {
      fieldErrors: { jdPdf: "Upload a JD PDF." },
    });
  }
  const supabase = await createAuthenticatedServerClient();
  await loadActiveCompany(supabase, institutionId, data.companyId);
  // Insert as DRAFT until create (+ required JD PDF) succeeds, then promote to OPEN.
  // Avoids a misleading OPEN row when PDF attachment fails mid-create.
  const insertRow = {
    institution_id: institutionId,
    status: "DRAFT" as const,
    created_by: session.user.id,
    ...toWriteRow(data, session.user.id, { jdMode: "create" }),
  };
  let inserted = await supabase
    .from("placement_drives")
    .insert(insertRow)
    .select("id, drive_code, title, company_id, status, job_role, registration_deadline, drive_start_at")
    .single();
  for (let attempt = 1; attempt < 5 && inserted.error?.code === "23505"; attempt += 1) {
    inserted = await supabase
      .from("placement_drives")
      .insert(insertRow)
      .select("id, drive_code, title, company_id, status, job_role, registration_deadline, drive_start_at")
      .single();
  }
  if (inserted.error) mapDriveWriteError(inserted.error);
  const created = inserted.data!;
  if (data.jdSource === "PDF" && jdPdf) {
    try {
      await attachPlacementJdPdf({ driveId: created.id, ...jdPdf });
    } catch (error) {
      if (error instanceof AppError) {
        throw new AppError(
          error.code === "VALIDATION_ERROR" ? "VALIDATION_ERROR" : "INTERNAL_ERROR",
          `Requirement created, but the JD PDF could not be attached. ${error.safeMessage}`,
          { fieldErrors: error.fieldErrors },
        );
      }
      throw error;
    }
  }

  const { data: row, error: openError } = await supabase
    .from("placement_drives")
    .update({ status: "OPEN", updated_by: session.user.id })
    .eq("id", created.id)
    .eq("institution_id", institutionId)
    .eq("status", "DRAFT")
    .select("id, drive_code, title, company_id, status, job_role, registration_deadline, drive_start_at")
    .maybeSingle();
  if (openError) mapDriveWriteError(openError);
  if (!row || row.status !== "OPEN") {
    throw new AppError(
      "CONFLICT",
      "Requirement was created but could not be opened. Refresh and try again.",
    );
  }

  await audit(session, "PLACEMENT_DRIVE_CREATED", row.id, null, driveAuditSnapshot(row));
  return row;
}

export async function updateDraftPlacementDrive(
  id: string,
  input: unknown,
  jdPdf?: PlacementJdPdfUpload | null,
) {
  const session = await requireManager();
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const data = parseDriveInput(input, timeZone);
  const supabase = await createAuthenticatedServerClient();
  const before = await loadDrive(supabase, session.user.institution_id, id);
  assertDriveUpdatable(before.status);
  await loadActiveCompany(supabase, session.user.institution_id, data.companyId);

  const keepExistingPdf =
    data.jdSource === "PDF" && !jdPdf && before.jd_source === "PDF" && Boolean(before.jd_pdf_storage_path);
  if (data.jdSource === "PDF" && !jdPdf && !keepExistingPdf) {
    throw new AppError("VALIDATION_ERROR", "Upload a JD PDF.", {
      fieldErrors: { jdPdf: "Upload a JD PDF." },
    });
  }

  if (data.jdSource === "TYPED" && before.jd_source === "PDF") {
    await clearPlacementJdPdf(id);
  }

  const jdMode =
    data.jdSource === "PDF" && (keepExistingPdf || Boolean(jdPdf)) ? "keep-pdf" : "typed";
  const { data: row, error } = await supabase
    .from("placement_drives")
    .update(toWriteRow(data, session.user.id, { jdMode }))
    .eq("id", id)
    .in("status", ["DRAFT", "OPEN"])
    .eq("institution_id", session.user.institution_id)
    .select("id, drive_code, title, company_id, status, job_role, registration_deadline, drive_start_at")
    .maybeSingle();
  if (error) mapDriveWriteError(error);
  if (!row) {
    throw new AppError("CONFLICT", "This drive can no longer be updated. Refresh and try again.");
  }

  if (data.jdSource === "PDF" && jdPdf) {
    await attachPlacementJdPdf({ driveId: id, ...jdPdf });
  }

  await audit(
    session,
    "PLACEMENT_DRIVE_UPDATED",
    id,
    driveAuditSnapshot(before),
    driveAuditSnapshot(row),
  );
  return row;
}

export async function updatePlacementDriveAudience(id: string, audience: string) {
  const session = await requireManager();
  if (audience !== "RESTRICTED" && audience !== "OPEN") {
    throw new AppError("VALIDATION_ERROR", "Choose Restricted or Open to Students.");
  }
  const supabase = await createAuthenticatedServerClient();
  const before = await loadDrive(supabase, session.user.institution_id, id);
  if (before.status === "COMPLETED" || before.status === "CANCELLED") {
    throw new AppError("CONFLICT", "This drive can no longer change who may apply.");
  }
  const { data: row, error } = await supabase
    .from("placement_drives")
    .update({
      application_audience: audience,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, drive_code, title, company_id, status, job_role, application_audience")
    .maybeSingle();
  if (error) mapDriveWriteError(error);
  if (!row) {
    throw new AppError("CONFLICT", "This drive was changed by another action. Refresh and try again.");
  }
  await audit(
    session,
    "PLACEMENT_DRIVE_UPDATED",
    id,
    driveAuditSnapshot(before),
    driveAuditSnapshot(row),
  );
  return row;
}

async function transitionDrive(input: {
  raw: unknown;
  nextStatus: Exclude<PlacementDriveStatus, "DRAFT">;
  requireOpenSchedule?: boolean;
  reason?: string | null;
}) {
  const session = await requireManager();
  const parsed = driveTransitionSchema.safeParse(input.raw);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  assertCanTransitionDrive(parsed.data.expectedStatus, input.nextStatus);
  const supabase = await createAuthenticatedServerClient();
  const current = await loadDrive(supabase, session.user.institution_id, parsed.data.id);
  if (current.status !== parsed.data.expectedStatus) {
    throw new AppError("CONFLICT", "This drive was changed by another action. Refresh and try again.");
  }
  assertCanTransitionDrive(current.status, input.nextStatus);
  if (input.requireOpenSchedule) {
    assertInstitutionTimeZone(await getInstitutionTimezone(session.user.institution_id));
    assertDriveSchedule({
      registrationOpensAt: current.registration_opens_at,
      registrationDeadline: current.registration_deadline,
      driveStartAt: current.drive_start_at,
      driveEndAt: current.drive_end_at,
      requireOpenFields: true,
    });
    await loadActiveCompany(supabase, session.user.institution_id, current.company_id);
  }

  const { data, error } = await supabase.rpc("transition_placement_drive", {
    p_id: parsed.data.id,
    p_expected_status: parsed.data.expectedStatus,
    p_next_status: input.nextStatus,
    p_reason: input.reason ?? null,
  });
  if (error) mapTransitionError(error);
  return data;
}

export async function openPlacementDrive(input: unknown) {
  return transitionDrive({
    raw: input,
    nextStatus: "OPEN",
    requireOpenSchedule: true,
  });
}

export async function closePlacementDriveRegistration(input: unknown) {
  return transitionDrive({ raw: input, nextStatus: "REGISTRATION_CLOSED" });
}

export async function startPlacementDrive(input: unknown) {
  return transitionDrive({ raw: input, nextStatus: "IN_PROGRESS" });
}

export async function completePlacementDrive(input: unknown) {
  return transitionDrive({ raw: input, nextStatus: "COMPLETED" });
}

export async function cancelPlacementDrive(input: unknown) {
  await requireManager();
  const parsed = driveCancelSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return transitionDrive({
    raw: {
      id: parsed.data.id,
      expectedStatus: parsed.data.expectedStatus,
    },
    nextStatus: "CANCELLED",
    reason: parsed.data.reason,
  });
}
