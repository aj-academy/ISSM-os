import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { canonicalIntakeMobile, normalizeIntakeEmail } from "@/lib/admissions/lead-intake-helpers";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  admissionApplicantInputSchema,
  admissionApplicantSearchSchema,
  admissionApplicantStatusSchema,
  admissionApplicantUpdateSchema,
  admissionsListOffset,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsApplicationsWriter,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  admissionApplicantAuditSnapshot,
  type AdmissionApplicant,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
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

function mapWriteError(error: { message?: string; code?: string } | null, duplicateMessage: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505" || message.includes("admission_applicants_active_email_mobile_uidx")) {
    throw new AppError("CONFLICT", duplicateMessage);
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions applicant mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_APPLICANT",
    entityId,
    before,
    after,
  });
}

export async function searchApplicants(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionApplicantSearchSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);
  let request = supabase
    .from("admission_applicants")
    .select("*", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .order("updated_at", { ascending: false })
    .range(from, from + query.pageSize - 1);

  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(
      ["first_name", "middle_name", "last_name", "email", "mobile"],
      term,
    );
    if (filters) request = request.or(filters);
  }

  const { data, error, count } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");
  return {
    rows: (data ?? []) as AdmissionApplicant[],
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function listApplicants(input: unknown) {
  return searchApplicants(input);
}

export async function getApplicant(applicantId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (!zUuid(applicantId)) {
    throw new AppError("VALIDATION_ERROR", "Select a valid applicant.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_applicants")
    .select("*")
    .eq("id", applicantId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Applicant was not found.");
  return data as AdmissionApplicant;
}

function zUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

export async function findDuplicateApplicant(input: {
  email: string;
  mobile: string;
  excludeId?: string;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  let request = supabase
    .from("admission_applicants")
    .select("*")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "ACTIVE")
    .ilike("email", input.email.trim().toLowerCase())
    .eq("mobile", input.mobile.trim())
    .limit(1);
  if (input.excludeId) {
    request = request.neq("id", input.excludeId);
  }
  const { data, error } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");
  const rows = (data ?? []) as AdmissionApplicant[];
  return rows[0] ?? null;
}

function normalizeApplicantContact(data: {
  email: string;
  mobile: string;
  alternateMobile?: string | null;
}) {
  const email = normalizeIntakeEmail(data.email);
  const mobile = canonicalIntakeMobile(data.mobile);
  if (!email) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { email: "Enter a valid email address." },
    });
  }
  if (!mobile || mobile.length < 8) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { mobile: "Enter a valid mobile number." },
    });
  }
  const alternateMobile = data.alternateMobile
    ? canonicalIntakeMobile(data.alternateMobile) || null
    : null;
  return { email, mobile, alternateMobile };
}

export async function createApplicant(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionApplicantInputSchema, input);
  const contact = normalizeApplicantContact(data);

  const duplicate = await findDuplicateApplicant({
    email: contact.email,
    mobile: contact.mobile,
  });
  if (duplicate) {
    throw new AppError(
      "CONFLICT",
      "An active applicant with this email and mobile already exists. Use the existing applicant instead.",
      { fieldErrors: { email: "Duplicate applicant", mobile: "Duplicate applicant" } },
    );
  }

  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_applicants")
    .insert({
      institution_id: institutionId,
      first_name: data.firstName,
      middle_name: data.middleName,
      last_name: data.lastName,
      email: contact.email,
      mobile: contact.mobile,
      alternate_mobile: contact.alternateMobile,
      date_of_birth: data.dateOfBirth,
      status: "ACTIVE",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    mapWriteError(
      error,
      "An active applicant with this email and mobile already exists. Use the existing applicant instead.",
    );
  }
  await audit(
    ctx.session,
    "APPLICANT_CREATED",
    row!.id,
    null,
    admissionApplicantAuditSnapshot(row as AdmissionApplicant),
  );
  return row as AdmissionApplicant;
}

export async function updateApplicant(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionApplicantUpdateSchema, input);
  const contact = normalizeApplicantContact(data);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_applicants")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Applicant was not found.");
  if (before.status === "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Archived applicants cannot be edited.");
  }

  const duplicate = await findDuplicateApplicant({
    email: contact.email,
    mobile: contact.mobile,
    excludeId: data.id,
  });
  if (duplicate) {
    throw new AppError(
      "CONFLICT",
      "An active applicant with this email and mobile already exists.",
      { fieldErrors: { email: "Duplicate applicant", mobile: "Duplicate applicant" } },
    );
  }

  const { data: row, error } = await supabase
    .from("admission_applicants")
    .update({
      first_name: data.firstName,
      middle_name: data.middleName,
      last_name: data.lastName,
      email: contact.email,
      mobile: contact.mobile,
      alternate_mobile: contact.alternateMobile,
      date_of_birth: data.dateOfBirth,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "An active applicant with this email and mobile already exists.");
  }
  await audit(
    ctx.session,
    "APPLICANT_UPDATED",
    row!.id,
    admissionApplicantAuditSnapshot(before as AdmissionApplicant),
    admissionApplicantAuditSnapshot(row as AdmissionApplicant),
  );
  return row as AdmissionApplicant;
}

export async function archiveApplicant(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsApplicationsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionApplicantStatusSchema, {
    ...(typeof input === "object" && input ? input : {}),
    status: "ARCHIVED",
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_applicants")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Applicant was not found.");
  if (before.status === "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Applicant is already archived.");
  }

  const { data: row, error } = await supabase
    .from("admission_applicants")
    .update({ status: "ARCHIVED", updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to archive applicant.");
  await audit(
    ctx.session,
    "APPLICANT_ARCHIVED",
    row!.id,
    admissionApplicantAuditSnapshot(before as AdmissionApplicant),
    admissionApplicantAuditSnapshot(row as AdmissionApplicant),
  );
  return row as AdmissionApplicant;
}
