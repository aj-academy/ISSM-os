import "server-only";

import {
  assertCanManageAdmissionStages,
  canManageAdmissionStages,
} from "@/lib/admissions/access";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import {
  activeStageWaivers,
  isStageExceptionStage,
  planStageException,
  stageExceptionInputSchema,
  type AdmissionStageExceptionAction,
  type AdmissionStageExceptionStage,
  type StageExceptionEvent,
  type StageExceptionEvidence,
} from "@/lib/admissions/stage-administration";
import { zodFieldErrors } from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function mapWriteError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (error?.code === "42P01" || error?.code === "PGRST205") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Stage administration is not available yet. Contact your administrator.",
    );
  }
  if (message.includes("ADMISSIONS_FORBIDDEN")) {
    throw new AppError(
      "FORBIDDEN",
      "Only an Admissions Head, Admissions Admin, or Super Admin can manage an admission stage.",
    );
  }
  if (message.includes("ADMISSIONS_CONFLICT")) {
    throw new AppError("CONFLICT", "That stage exception was already recorded.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Application was not found.");
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    const detail = message.split("ADMISSIONS_VALIDATION:")[1]?.trim();
    throw new AppError("VALIDATION_ERROR", detail || "This stage change is not allowed.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapEvent(row: Record<string, unknown>): StageExceptionEvent | null {
  const stageId = String(row.stage_id ?? "");
  const action = String(row.action ?? "");
  if (!isStageExceptionStage(stageId)) return null;
  if (action !== "WAIVE" && action !== "REOPEN") return null;
  return {
    id: String(row.id),
    stageId,
    action,
    reason: String(row.reason ?? ""),
    actorRole: String(row.actor_role ?? ""),
    performedAt: String(row.performed_at ?? ""),
  };
}

export async function listApplicationStageEvents(
  applicationId: string,
): Promise<StageExceptionEvent[]> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_journey_stage_events")
    .select("id, stage_id, action, reason, actor_role, performed_at")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("application_id", applicationId)
    .order("performed_at", { ascending: true });
  if (error?.code === "42P01" || error?.code === "PGRST205") return [];
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? [])
    .map((row) => mapEvent(row as Record<string, unknown>))
    .filter((event): event is StageExceptionEvent => event !== null);
}

async function loadEvidence(
  institutionId: string,
  applicationId: string,
): Promise<StageExceptionEvidence> {
  const supabase = await createAuthenticatedServerClient();
  const application = await supabase
    .from("admission_applications")
    .select("id, status, admission_program_offering_id")
    .eq("institution_id", institutionId)
    .eq("id", applicationId)
    .maybeSingle();
  if (application.error) throw new AppError("INTERNAL_ERROR");
  if (!application.data) throw new AppError("NOT_FOUND", "Application was not found.");

  const offeringId = String(application.data.admission_program_offering_id);
  const [r1, rounds, interviews, counselling, selection, fees, offers, confirmation, handover, events] =
    await Promise.all([
      supabase
        .from("admission_r1_decisions")
        .select("id")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .maybeSingle(),
      supabase
        .from("admission_interview_rounds")
        .select("id")
        .eq("institution_id", institutionId)
        .eq("admission_program_offering_id", offeringId)
        .eq("status", "ACTIVE")
        .eq("is_required", true),
      supabase
        .from("admission_interviews")
        .select("interview_round_id, status")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId),
      supabase
        .from("admission_counsellor_discussions")
        .select("status")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .maybeSingle(),
      supabase
        .from("admission_selection_decisions")
        .select("decision")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .maybeSingle(),
      supabase
        .from("admission_fee_discussions")
        .select("status")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .maybeSingle(),
      supabase
        .from("admission_offers")
        .select("status")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .limit(1),
      supabase
        .from("admission_confirmations")
        .select("status")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .eq("status", "CONFIRMED")
        .limit(1),
      supabase
        .from("admission_student_handovers")
        .select("status")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId)
        .eq("status", "COMPLETED")
        .limit(1),
      supabase
        .from("admission_journey_stage_events")
        .select("id, stage_id, action, reason, actor_role, performed_at")
        .eq("institution_id", institutionId)
        .eq("application_id", applicationId),
    ]);

  for (const result of [r1, rounds, interviews, counselling, selection, fees, offers, confirmation, handover]) {
    if (result.error) throw new AppError("INTERNAL_ERROR");
  }
  if (events.error) mapWriteError(events.error);

  const interviewRows = interviews.data ?? [];
  const requiredRoundIds = (rounds.data ?? []).map((row) => String(row.id));
  const eventRows = (events.data ?? [])
    .map((row) => mapEvent(row as Record<string, unknown>))
    .filter((event): event is StageExceptionEvent => event !== null);

  return {
    applicationStatus: String(application.data.status),
    r1Decided: Boolean(r1.data),
    interviewRequired: requiredRoundIds.length > 0,
    interviewCount: interviewRows.length,
    interviewFullyComplete:
      requiredRoundIds.length > 0 &&
      requiredRoundIds.every((roundId) =>
        interviewRows.some(
          (row) => row.interview_round_id === roundId && row.status === "COMPLETED",
        ),
      ),
    interviewHasCompleted: interviewRows.some((row) => row.status === "COMPLETED"),
    interviewOpenAttempt: interviewRows.some(
      (row) => row.status === "SCHEDULED" || row.status === "IN_PROGRESS",
    ),
    interviewBlocked: interviewRows.some(
      (row) => row.status === "NO_SHOW" || row.status === "CANCELLED",
    ),
    counsellingStatus: counselling.data?.status ? String(counselling.data.status) : null,
    selectionDecision: selection.data?.decision ? String(selection.data.decision) : null,
    feeStatus: fees.data?.status ? String(fees.data.status) : null,
    offerStatus: offers.data?.[0]?.status ? String(offers.data[0].status) : null,
    confirmationStatus: confirmation.data?.[0]?.status ? String(confirmation.data[0].status) : null,
    handoverStatus: handover.data?.[0]?.status ? String(handover.data[0].status) : null,
    activeWaivers: activeStageWaivers(eventRows),
  };
}

export async function applyAdmissionStageException(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionStages(
    canManageAdmissionStages({
      canManageTeam: ctx.canManageTeam,
      admissionsRole: ctx.admissionsRole,
    }),
  );
  const parsed = stageExceptionInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const evidence = await loadEvidence(institutionId, parsed.data.applicationId);
  const plan = planStageException(
    evidence,
    parsed.data.stageId as AdmissionStageExceptionStage,
    parsed.data.action as AdmissionStageExceptionAction,
  );
  if (!plan.allowed) {
    throw new AppError("VALIDATION_ERROR", plan.message);
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_journey_stage_events")
    .insert({
      institution_id: institutionId,
      application_id: parsed.data.applicationId,
      stage_id: parsed.data.stageId,
      action: parsed.data.action,
      reason: parsed.data.reason,
      actor_role: "PENDING",
      performed_by: ctx.session.user.id,
    })
    .select("id, stage_id, action")
    .single();
  if (error || !data) mapWriteError(error);

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: parsed.data.action === "WAIVE" ? "ADMISSION_STAGE_WAIVED" : "ADMISSION_STAGE_REOPENED",
    entityType: "ADMISSION_APPLICATION",
    entityId: parsed.data.applicationId,
    reason: parsed.data.reason,
    after: {
      event_id: data.id,
      stage_id: data.stage_id,
      action: data.action,
    },
  });
  return data;
}
