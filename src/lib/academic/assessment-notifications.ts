import type { AcademicAssessmentAction } from "@/types/academic-assessments";
import type { NotificationEventKey } from "@/types/notifications";

/**
 * Domain intents for Assessment notifications. Mapped onto the reserved
 * ASSESSMENT_CREATED / ASSESSMENT_UPDATED event keys — no new stored event names.
 */
export const ASSESSMENT_NOTIFICATION_INTENTS = [
  "SCHEDULED",
  "RESCHEDULED",
  "CANCELLED",
  "COMPLETED",
] as const;

export type AssessmentNotificationIntent = (typeof ASSESSMENT_NOTIFICATION_INTENTS)[number];

/** Payload model for future fan-out. Never includes internal UUIDs in copy fields. */
export type AssessmentNotificationPayload = {
  intent: AssessmentNotificationIntent;
  eventKey: Extract<NotificationEventKey, "ASSESSMENT_CREATED" | "ASSESSMENT_UPDATED">;
  title: string;
  body: string;
  assessmentTitle: string;
  subjectLabel: string;
  sectionLabel: string;
  scheduleLabel: string | null;
  importance: "NORMAL" | "IMPORTANT";
};

/** Safe class scope for recipient resolution (ids for server use only — not shown in copy). */
export type AssessmentNotificationAudienceScope = {
  institutionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId?: string;
};

/**
 * Future recipients must be ACTIVE student profiles with ACTIVE enrolments
 * matching the Assessment class scope. Faculty only when the product requires it.
 */
export type AssessmentNotificationRecipientContract = {
  students: {
    requireActiveProfile: true;
    requireActiveEnrolment: true;
    matchScope: AssessmentNotificationAudienceScope;
  };
  includeFaculty: boolean;
};

export function assessmentNotificationEventKey(
  intent: AssessmentNotificationIntent,
): AssessmentNotificationPayload["eventKey"] {
  return intent === "SCHEDULED" ? "ASSESSMENT_CREATED" : "ASSESSMENT_UPDATED";
}

export function assessmentNotificationIntentForAction(
  action: Extract<AcademicAssessmentAction, "SCHEDULE" | "RESCHEDULE" | "CANCEL" | "COMPLETE">,
): AssessmentNotificationIntent {
  switch (action) {
    case "SCHEDULE":
      return "SCHEDULED";
    case "RESCHEDULE":
      return "RESCHEDULED";
    case "CANCEL":
      return "CANCELLED";
    case "COMPLETE":
      return "COMPLETED";
  }
}

export function shouldNotifyAssessmentStudents(intent: AssessmentNotificationIntent) {
  return intent === "SCHEDULED" || intent === "RESCHEDULED" || intent === "CANCELLED";
}

/** COMPLETED is optional and quieter — students are not the primary audience. */
export function shouldNotifyAssessmentOnComplete() {
  return false;
}

export function buildAssessmentNotificationRecipientContract(
  scope: AssessmentNotificationAudienceScope,
  intent: AssessmentNotificationIntent,
): AssessmentNotificationRecipientContract {
  return {
    students: {
      requireActiveProfile: true,
      requireActiveEnrolment: true,
      matchScope: scope,
    },
    includeFaculty: intent === "CANCELLED",
  };
}

/**
 * Concise in-app copy. Callers supply already-formatted schedule labels
 * (institution timezone); never pass raw UUIDs into labels.
 */
export function renderAssessmentNotificationPayload(input: {
  intent: AssessmentNotificationIntent;
  assessmentTitle: string;
  subjectLabel: string;
  sectionLabel: string;
  scheduleLabel?: string | null;
}): AssessmentNotificationPayload {
  const schedule = input.scheduleLabel?.trim() || null;
  const eventKey = assessmentNotificationEventKey(input.intent);
  switch (input.intent) {
    case "SCHEDULED":
      return {
        intent: "SCHEDULED",
        eventKey,
        title: "Assessment Scheduled",
        body: schedule
          ? `${input.assessmentTitle} for ${input.subjectLabel} is scheduled for ${schedule}.`
          : `${input.assessmentTitle} for ${input.subjectLabel} has been scheduled.`,
        assessmentTitle: input.assessmentTitle,
        subjectLabel: input.subjectLabel,
        sectionLabel: input.sectionLabel,
        scheduleLabel: schedule,
        importance: "NORMAL",
      };
    case "RESCHEDULED":
      return {
        intent: "RESCHEDULED",
        eventKey,
        title: "Assessment Rescheduled",
        body: schedule
          ? `${input.assessmentTitle} has been moved to ${schedule}.`
          : `${input.assessmentTitle} has been rescheduled.`,
        assessmentTitle: input.assessmentTitle,
        subjectLabel: input.subjectLabel,
        sectionLabel: input.sectionLabel,
        scheduleLabel: schedule,
        importance: "IMPORTANT",
      };
    case "CANCELLED":
      return {
        intent: "CANCELLED",
        eventKey,
        title: "Assessment Cancelled",
        body: `${input.assessmentTitle} has been cancelled.`,
        assessmentTitle: input.assessmentTitle,
        subjectLabel: input.subjectLabel,
        sectionLabel: input.sectionLabel,
        scheduleLabel: schedule,
        importance: "IMPORTANT",
      };
    case "COMPLETED":
      return {
        intent: "COMPLETED",
        eventKey,
        title: "Assessment Completed",
        body: `${input.assessmentTitle} for ${input.subjectLabel} is marked complete.`,
        assessmentTitle: input.assessmentTitle,
        subjectLabel: input.subjectLabel,
        sectionLabel: input.sectionLabel,
        scheduleLabel: schedule,
        importance: "NORMAL",
      };
  }
}

/** Pure intent builder for future mutation adapters. Does not send or fake delivery. */
export function buildAssessmentNotificationIntent(input: {
  action: Extract<AcademicAssessmentAction, "SCHEDULE" | "RESCHEDULE" | "CANCEL" | "COMPLETE">;
  assessmentTitle: string;
  subjectLabel: string;
  sectionLabel: string;
  scheduleLabel?: string | null;
  scope: AssessmentNotificationAudienceScope;
}) {
  const intent = assessmentNotificationIntentForAction(input.action);
  if (intent === "COMPLETED" && !shouldNotifyAssessmentOnComplete()) {
    return null;
  }
  if (!shouldNotifyAssessmentStudents(intent) && intent !== "COMPLETED") {
    return null;
  }
  return {
    payload: renderAssessmentNotificationPayload({
      intent,
      assessmentTitle: input.assessmentTitle,
      subjectLabel: input.subjectLabel,
      sectionLabel: input.sectionLabel,
      scheduleLabel: input.scheduleLabel,
    }),
    recipients: buildAssessmentNotificationRecipientContract(input.scope, intent),
  };
}
