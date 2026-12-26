import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  admissionAssessmentAttemptIdSchema,
  admissionAssessmentRescheduleSchema,
  admissionAssessmentResultSchema,
  admissionAssessmentScheduleSchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsAssessmentEvaluator,
  requireAdmissionsAssessmentScheduler,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { listProgramAssessmentsForOffering } from "@/server/services/admissions/assessments";
import {
  isEligibilityGateOpenForAssessment,
  type AdmissionApplicationAssessmentPanel,
  type AdmissionAssessmentAttempt,
  type AdmissionEligibilityReviewStatus,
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

function mapWriteError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Assessment attempt was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions assessment attempt mutation failed", {
    code: error?.code ?? "UNKNOWN",
  });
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
    entityType: "ADMISSION_ASSESSMENT_ATTEMPT",
    entityId,
    before,
    after,
  });
}

function toIsoScheduledAt(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new AppError("VALIDATION_ERROR", "Enter a valid schedule date and time.");
  }
  return date.toISOString();
}

export async function getApplicationAssessmentPanel(
  applicationId: string,
): Promise<AdmissionApplicationAssessmentPanel> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: application } = await supabase
    .from("admission_applications")
    .select("id, admission_program_offering_id")
    .eq("id", applicationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!application) throw new AppError("NOT_FOUND", "Application was not found.");

  const [{ data: review }, mappings, { data: attempts }] = await Promise.all([
    supabase
      .from("admission_eligibility_reviews")
      .select("status")
      .eq("application_id", applicationId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    listProgramAssessmentsForOffering(application.admission_program_offering_id),
    supabase
      .from("admission_assessment_attempts")
      .select(
        `*, admission_assessment_definitions!admission_assessment_attempts_assessment_definition_id_fkey!inner (code, name)`,
      )
      .eq("institution_id", institutionId)
      .eq("application_id", applicationId)
      .order("attempt_number", { ascending: false }),
  ]);

  const eligibilityStatus =
    (review?.status as AdmissionEligibilityReviewStatus | undefined) ?? null;

  return {
    mappings: mappings.filter((row) => row.status === "ACTIVE"),
    attempts: (attempts ?? []).map((row) => {
      const def = Array.isArray(row.admission_assessment_definitions)
        ? row.admission_assessment_definitions[0]
        : row.admission_assessment_definitions;
      const { admission_assessment_definitions: _d, ...rest } = row as Record<string, unknown>;
      return {
        ...(rest as AdmissionAssessmentAttempt),
        assessment_code: def?.code ?? "",
        assessment_name: def?.name ?? "",
      };
    }),
    eligibilityStatus,
    canSchedule: isEligibilityGateOpenForAssessment(eligibilityStatus),
  };
}

export async function scheduleAssessment(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsAssessmentScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentScheduleSchema, {
    applicationId: raw.applicationId,
    programAssessmentId: raw.programAssessmentId,
    scheduledAt: raw.scheduledAt,
    mode: raw.mode,
    venueOrLink: raw.venueOrLink,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("schedule_admission_assessment_attempt", {
    p_application_id: data.applicationId,
    p_program_assessment_id: data.programAssessmentId,
    p_scheduled_at: toIsoScheduledAt(data.scheduledAt),
    p_mode: data.mode,
    p_venue_or_link: data.venueOrLink ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionAssessmentAttempt;
}

export async function rescheduleAssessment(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsAssessmentScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentRescheduleSchema, {
    id: raw.id,
    scheduledAt: raw.scheduledAt,
    mode: raw.mode,
    venueOrLink: raw.venueOrLink,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_assessment_attempts")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Assessment attempt was not found.");
  if (before.attempt_status !== "SCHEDULED") {
    throw new AppError("VALIDATION_ERROR", "Only scheduled attempts can be rescheduled.");
  }
  const { data: row, error } = await supabase
    .from("admission_assessment_attempts")
    .update({
      scheduled_at: toIsoScheduledAt(data.scheduledAt),
      mode: data.mode,
      venue_or_link: data.venueOrLink,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);
  await audit(
    ctx.session,
    "ASSESSMENT_RESCHEDULED",
    row!.id,
    { id: before.id, scheduled_at: before.scheduled_at },
    { id: row!.id, scheduled_at: row!.scheduled_at },
  );
  return row as AdmissionAssessmentAttempt;
}

export async function cancelAssessment(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsAssessmentScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentAttemptIdSchema, { id: raw.id });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_assessment_attempts")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Assessment attempt was not found.");
  if (before.attempt_status !== "SCHEDULED") {
    throw new AppError("VALIDATION_ERROR", "Only scheduled attempts can be cancelled.");
  }
  const { data: row, error } = await supabase
    .from("admission_assessment_attempts")
    .update({
      attempt_status: "CANCELLED",
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);
  await audit(
    ctx.session,
    "ASSESSMENT_CANCELLED",
    row!.id,
    { id: before.id, attempt_status: before.attempt_status },
    { id: row!.id, attempt_status: row!.attempt_status },
  );
  return row as AdmissionAssessmentAttempt;
}

export async function markAssessmentNoShow(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsAssessmentScheduler();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentAttemptIdSchema, { id: raw.id });
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("admission_assessment_attempts")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Assessment attempt was not found.");
  if (before.attempt_status !== "SCHEDULED") {
    throw new AppError("VALIDATION_ERROR", "Only scheduled attempts can be marked no-show.");
  }
  const { data: row, error } = await supabase
    .from("admission_assessment_attempts")
    .update({
      attempt_status: "NO_SHOW",
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error);
  await audit(
    ctx.session,
    "ASSESSMENT_NO_SHOW",
    row!.id,
    { id: before.id, attempt_status: before.attempt_status },
    { id: row!.id, attempt_status: row!.attempt_status },
  );
  return row as AdmissionAssessmentAttempt;
}

export async function recordAssessmentResult(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsAssessmentEvaluator();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const data = parseOrThrow(admissionAssessmentResultSchema, {
    id: raw.id,
    score: raw.score,
    remarks: raw.remarks,
  });
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase.rpc("record_admission_assessment_result", {
    p_attempt_id: data.id,
    p_score: data.score,
    p_remarks: data.remarks ?? null,
  });
  if (error) mapWriteError(error);
  return (Array.isArray(row) ? row[0] : row) as AdmissionAssessmentAttempt;
}
