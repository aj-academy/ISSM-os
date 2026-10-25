import "server-only";

import { planStudentInterviewInvitation } from "@/lib/admissions/interview-invitation";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { createManualJob } from "@/server/services/admissions/communications/jobs";
import type { AdmissionCommunicationChannel } from "@/types/admissions";

type InvitationJobRow = {
  status: string;
  idempotency_key: string;
  recipient_type: string;
};

/**
 * Queues one student invitation from the saved interview in the caller's institution.
 * An unsent job stays queued so delivery reads the current row.
 * A sent message is not rewritten. Reschedule does not create the first invitation.
 */
export async function queueStudentInterviewInvitation(input: {
  interviewId: string;
  templateId: string;
  channel: AdmissionCommunicationChannel;
  createWhenNone: boolean;
}) {
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const { data: interview, error: interviewError } = await service
    .from("admission_interviews")
    .select("id, application_id, scheduled_at")
    .eq("id", input.interviewId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (interviewError) throw interviewError;
  if (!interview?.application_id || !interview.scheduled_at) return "skipped" as const;

  const { data, error } = await service
    .from("admission_communication_jobs")
    .select("status, idempotency_key, recipient_type, institution_id")
    .eq("institution_id", institutionId)
    .eq("application_id", interview.application_id);
  if (error) throw error;
  const jobs = ((data ?? []) as InvitationJobRow[]).filter(
    (job) => job.recipient_type === "APPLICANT",
  );
  const plan = planStudentInterviewInvitation({
    jobs,
    interviewId: interview.id,
    scheduledAt: interview.scheduled_at,
    createWhenNone: input.createWhenNone,
  });
  if (plan.action !== "queue") return plan.action;
  await createManualJob({
    templateId: input.templateId,
    channel: input.channel,
    recipientType: "APPLICANT",
    applicationId: interview.application_id,
    idempotencyKey: plan.idempotencyKey,
  });
  return "queued" as const;
}
