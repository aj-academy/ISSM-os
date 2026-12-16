import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { createManualJob } from "@/server/services/admissions/communications/jobs";

export type FacultyInterviewAssignmentItem = {
  interviewId: string;
  scheduledAt: string;
  durationMinutes: number;
  status: string;
  meetingLink: string | null;
  applicationNumber: string;
  programmeName: string;
};

export type FacultyInterviewDossier = {
  panelAssignmentId: string;
  interview: {
    id: string;
    scheduledAt: string;
    durationMinutes: number;
    mode: string;
    venue: string | null;
    meetingLink: string | null;
    status: string;
    roundName: string;
    roundInstructions: string | null;
  };
  applicant: {
    applicationId: string;
    applicationNumber: string;
    fullName: string;
    programmeName: string;
  };
  authorizedMetSummary: {
    attemptId: string;
    testTitle: string;
    status: string;
    score: number | null;
    maxScore: number | null;
    percentage: number | null;
    result: string | null;
    submittedAt: string | null;
    malpracticeStatus: string;
  } | null;
  criteria: Array<{
    id: string;
    code: string;
    name: string;
    description: string | null;
    maximumScore: number;
    displayOrder: number;
    isRequired: boolean;
  }>;
  evaluation: {
    id: string;
    status: "DRAFT" | "SUBMITTED";
    totalScore: number | null;
    recommendation: "RECOMMEND" | "HOLD" | "NOT_RECOMMEND" | null;
    remarks: string | null;
    submittedAt: string | null;
    scores: Array<{
      criterionId: string;
      score: number;
      remarks: string | null;
    }>;
  } | null;
};

export async function listMyFacultyInterviews(): Promise<FacultyInterviewAssignmentItem[]> {
  await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_my_faculty_interview_assignments");
  if (error) {
    logger.error("Failed to list faculty interview assignments", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to load assigned interviews.");
  }
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    interviewId: String(row.interview_id ?? ""),
    scheduledAt: String(row.scheduled_at ?? ""),
    durationMinutes: Number(row.duration_minutes ?? 30),
    status: String(row.status ?? "SCHEDULED"),
    meetingLink: (row.meeting_link as string | null) ?? null,
    applicationNumber: String(row.application_number ?? ""),
    programmeName: String(row.programme_name ?? ""),
  }));
}

export async function getFacultyInterviewDossier(
  interviewId: string,
): Promise<FacultyInterviewDossier> {
  await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("get_faculty_interview_dossier", {
    p_interview_id: interviewId,
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "You are not assigned to this interview.");
    }
    if (error.message?.includes("ADMISSIONS_NOT_FOUND")) {
      throw new AppError("NOT_FOUND", "Interview was not found.");
    }
    logger.error("Failed to load faculty interview dossier", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to load interview dossier.");
  }
  return data as unknown as FacultyInterviewDossier;
}

export async function saveFacultyInterviewDraft(input: {
  interviewId: string;
  recommendation?: "RECOMMEND" | "HOLD" | "NOT_RECOMMEND" | null;
  remarks?: string | null;
  scores: Array<{ criterionId: string; score: number; remarks?: string | null }>;
}): Promise<{ evaluationId: string; savedAt: string }> {
  const session = await requireActiveUser();
  const dossier = await getFacultyInterviewDossier(input.interviewId);
  if (dossier.evaluation?.status === "SUBMITTED") {
    throw new AppError("CONFLICT", "This evaluation has already been submitted.");
  }

  const supabase = await createAuthenticatedServerClient();
  let evaluationId = dossier.evaluation?.id ?? null;

  if (!evaluationId) {
    const { data: created, error: createErr } = await supabase
      .from("admission_interview_evaluations")
      .insert({
        institution_id: session.user.institution_id,
        interview_id: input.interviewId,
        panel_assignment_id: dossier.panelAssignmentId,
        evaluator_user_id: session.user.id,
        status: "DRAFT",
        recommendation: input.recommendation ?? null,
        remarks: input.remarks?.trim() || null,
      })
      .select("id")
      .single();
    if (createErr || !created) {
      logger.error("Failed to create faculty evaluation draft", { code: createErr?.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR", "Unable to create evaluation draft.");
    }
    evaluationId = String(created.id);
  } else {
    const { error: updErr } = await supabase
      .from("admission_interview_evaluations")
      .update({
        recommendation: input.recommendation ?? null,
        remarks: input.remarks?.trim() || null,
      })
      .eq("id", evaluationId)
      .eq("status", "DRAFT");
    if (updErr) {
      logger.error("Failed to update faculty evaluation draft", { code: updErr.code ?? "UNKNOWN" });
      throw new AppError("INTERNAL_ERROR", "Unable to save evaluation draft.");
    }
  }

  if (input.scores.length > 0) {
    const upsertRows = input.scores.map((s) => ({
      institution_id: session.user.institution_id,
      evaluation_id: evaluationId,
      criterion_id: s.criterionId,
      score: s.score,
      remarks: s.remarks?.trim() || null,
    }));
    const { error: scoreErr } = await supabase
      .from("admission_interview_evaluation_scores")
      .upsert(upsertRows, { onConflict: "evaluation_id,criterion_id" });
    if (scoreErr) {
      logger.error("Failed to save faculty evaluation scores", { code: scoreErr.code ?? "UNKNOWN" });
      throw new AppError("VALIDATION_ERROR", scoreErr.message || "Invalid criterion score.");
    }
  }

  return { evaluationId, savedAt: new Date().toISOString() };
}

export async function submitFacultyInterviewEvaluation(input: {
  interviewId: string;
  recommendation: "RECOMMEND" | "HOLD" | "NOT_RECOMMEND";
  remarks?: string | null;
  scores: Array<{ criterionId: string; score: number; remarks?: string | null }>;
}) {
  const { evaluationId } = await saveFacultyInterviewDraft(input);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("submit_admission_interview_evaluation", {
    p_evaluation_id: evaluationId,
    p_recommendation: input.recommendation,
    p_remarks: input.remarks?.trim() || null,
  });
  if (error) {
    if (error.message?.includes("ADMISSIONS_VALIDATION")) {
      throw new AppError("VALIDATION_ERROR", error.message.replace(/^ADMISSIONS_VALIDATION:\s*/i, ""));
    }
    if (error.message?.includes("ADMISSIONS_FORBIDDEN")) {
      throw new AppError("FORBIDDEN", "You are not authorized to submit this evaluation.");
    }
    logger.error("Faculty evaluation submit failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR", "Unable to submit evaluation.");
  }
  return data;
}

/**
 * Resolves authorized registered emails on the server (fixing the faculty email gap)
 * and enqueues idempotent notification emails for faculty panelists and assigned counsellor
 * on schedule, reschedule, or cancellation.
 */
export async function notifyInterviewParticipantsServer(input: {
  interviewId: string;
  applicationId: string;
  templateId: string;
  eventKind: "SCHEDULED" | "RESCHEDULED" | "CANCELLED";
  versionTag?: string;
}): Promise<{ queued: string[] }> {
  const queued: string[] = [];
  try {
    const service = createServiceRoleClient();
    const { data, error } = await service.rpc("admissions_resolve_interview_participant_emails", {
      p_interview_id: input.interviewId,
    });
    if (error || !data) {
      return { queued };
    }
    const payload = data as {
      scheduledAt?: string;
      panel?: Array<{ userId: string; fullName: string; email: string }>;
      counsellor?: { userId: string; fullName: string; email: string } | null;
    };
    const tag = input.versionTag ?? payload.scheduledAt ?? "v1";

    for (const member of payload.panel ?? []) {
      if (!member.email) continue;
      try {
        await createManualJob({
          templateId: input.templateId,
          channel: "EMAIL",
          recipientType: "CUSTOM_EMAIL",
          applicationId: input.applicationId,
          customEmail: member.email,
          idempotencyKey: `interview:${input.eventKind}:${input.interviewId}:panel:${member.userId}:${tag}`,
        });
        queued.push(`panel:${member.fullName}`);
      } catch {
        // Best-effort per recipient so one failure does not block others
      }
    }

    if (payload.counsellor?.email) {
      try {
        await createManualJob({
          templateId: input.templateId,
          channel: "EMAIL",
          recipientType: "CUSTOM_EMAIL",
          applicationId: input.applicationId,
          customEmail: payload.counsellor.email,
          idempotencyKey: `interview:${input.eventKind}:${input.interviewId}:counsellor:${payload.counsellor.userId}:${tag}`,
        });
        queued.push("counsellor");
      } catch {
        // Best-effort
      }
    }
  } catch (err) {
    logger.warn("Interview participant email resolution skipped", {
      message: err instanceof Error ? err.message : "unknown",
    });
  }
  return { queued };
}
