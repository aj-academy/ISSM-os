/**
 * Pure dispatch decision for a claimed manual student-record email.
 * Automation, reminders and diagnostic jobs are not decided here.
 * A false result must suppress the job before any provider call.
 * After SMTP accepts a message, this decision can no longer recall it.
 */
export type ManualDispatchDenial =
  | "ACTOR_UNKNOWN"
  | "PERMISSION_REVOKED"
  | "ASSIGNMENT_CHANGED"
  | "STAGE_INVALID"
  | "RECIPIENT_INVALID"
  | "NOT_DUE"
  | "DUPLICATE";

export type ManualDispatchDecision =
  | { dispatch: true }
  | { dispatch: false; category: ManualDispatchDenial; message: string };

const CLOSED_LEAD_STATUSES = new Set(["NOT_INTERESTED", "CLOSED", "CONVERTED"]);

export function isManualStudentRecordJob(job: {
  trigger_source?: string | null;
  idempotency_key?: string | null;
}) {
  return (
    job.trigger_source === "MANUAL" &&
    (job.idempotency_key ?? "").startsWith("student-record:")
  );
}

export function studentRecordStageStillRelevant(input: {
  stage?: string | null;
  leadStatus?: string | null;
  applicationStatus?: string | null;
}): { ok: true } | { ok: false; reason: string } {
  const stage = (input.stage ?? "").trim().toUpperCase();
  const lead = (input.leadStatus ?? "").trim().toUpperCase();
  const application = (input.applicationStatus ?? "").trim().toUpperCase();
  if (stage === "LEAD" && CLOSED_LEAD_STATUSES.has(lead)) {
    return { ok: false, reason: `Lead status ${lead} is no longer a lead-stage message.` };
  }
  if (
    (stage === "APPLICATION" ||
      stage === "MET" ||
      stage === "INTERVIEW" ||
      stage === "OFFER" ||
      stage === "ADMISSION") &&
    application === "CANCELLED"
  ) {
    return { ok: false, reason: "Application is cancelled." };
  }
  return { ok: true };
}

export function evaluateManualStudentRecordDispatch(input: {
  status: string;
  scheduledForIso: string;
  createdAtIso?: string | null;
  nowMs: number;
  createdByUserId?: string | null;
  canSend: boolean;
  canUseTemplates: boolean;
  canSchedule: boolean;
  assignmentOk: boolean;
  stageOk: boolean;
  recipientOk: boolean;
  duplicate: boolean;
}): ManualDispatchDecision {
  if (input.status === "CANCELLED" || input.status === "SKIPPED" || input.status === "SENT") {
    return { dispatch: false, category: "DUPLICATE", message: "Job is no longer pending delivery." };
  }
  const scheduledMs = Date.parse(input.scheduledForIso);
  if (!Number.isFinite(scheduledMs) || scheduledMs > input.nowMs) {
    return {
      dispatch: false,
      category: "NOT_DUE",
      message: "Scheduled time is still in the future.",
    };
  }
  if (!input.createdByUserId) {
    return {
      dispatch: false,
      category: "ACTOR_UNKNOWN",
      message: "The authorized sender is not recorded on this job.",
    };
  }
  if (!input.canSend || !input.canUseTemplates) {
    return {
      dispatch: false,
      category: "PERMISSION_REVOKED",
      message: "The sender no longer has permission to email this student.",
    };
  }
  const createdMs = input.createdAtIso ? Date.parse(input.createdAtIso) : Number.NaN;
  const wasScheduled =
    Number.isFinite(createdMs) && Number.isFinite(scheduledMs) && scheduledMs - createdMs > 60_000;
  if (wasScheduled && !input.canSchedule) {
    return {
      dispatch: false,
      category: "PERMISSION_REVOKED",
      message: "The sender no longer has permission to schedule student emails.",
    };
  }
  if (!input.assignmentOk) {
    return {
      dispatch: false,
      category: "ASSIGNMENT_CHANGED",
      message: "The student is no longer assigned to this sender.",
    };
  }
  if (!input.stageOk) {
    return {
      dispatch: false,
      category: "STAGE_INVALID",
      message: "The student stage no longer matches this message.",
    };
  }
  if (!input.recipientOk) {
    return {
      dispatch: false,
      category: "RECIPIENT_INVALID",
      message: "The student does not have a valid email address.",
    };
  }
  if (input.duplicate) {
    return {
      dispatch: false,
      category: "DUPLICATE",
      message: "This message was already handed to the provider.",
    };
  }
  return { dispatch: true };
}

const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

export type StudentEmailDuplicateJob = {
  id: string;
  status?: string | null;
  trigger_source?: string | null;
  idempotency_key?: string | null;
  created_by_user_id?: string | null;
  created_at?: string | null;
};

/**
 * A revised manual schedule replaces the same actor's pending student-record job.
 * A workflow or in-flight job for that template still blocks a second message.
 * A student-record job already accepted by the provider does not block a later explicit send.
 * Double-submit of the same request stays on the idempotency key.
 */
export function classifyStudentEmailDuplicate(input: {
  jobs: StudentEmailDuplicateJob[];
  actorUserId: string;
  nowMs: number;
}): { action: "allow"; cancelPendingIds: string[] } | { action: "conflict"; message: string } {
  const cancelPendingIds: string[] = [];
  for (const job of input.jobs) {
    const status = (job.status ?? "").trim().toUpperCase();
    const studentRecord = isManualStudentRecordJob(job);
    const createdMs = job.created_at ? Date.parse(job.created_at) : Number.NaN;
    const withinDay =
      !Number.isFinite(createdMs) ||
      (input.nowMs >= createdMs && input.nowMs - createdMs <= DUPLICATE_WINDOW_MS);

    if (status === "PROCESSING") {
      return {
        action: "conflict",
        message:
          "This template is already being sent for this student. A second message was not created.",
      };
    }
    if (studentRecord && status === "PENDING") {
      if (job.created_by_user_id && job.created_by_user_id === input.actorUserId) {
        cancelPendingIds.push(job.id);
        continue;
      }
      return {
        action: "conflict",
        message:
          "Another staff member already queued this template for this student. A second message was not created.",
      };
    }
    if (!studentRecord && status === "PENDING") {
      return {
        action: "conflict",
        message:
          "A workflow message for this template is already queued. A second message was not created.",
      };
    }
    if (!studentRecord && (status === "SENT" || status === "DELIVERED") && withinDay) {
      return {
        action: "conflict",
        message:
          "A workflow message for this template was sent in the last 24 hours. A second message was not created.",
      };
    }
  }
  return { action: "allow", cancelPendingIds };
}
