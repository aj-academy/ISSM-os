import "server-only";

import {
  buildAssessmentNotificationIntent,
  type AssessmentNotificationAudienceScope,
} from "@/lib/academic/assessment-notifications";
import { isAcademicsAssessmentNotificationsEnabled } from "@/lib/notifications/academic-email-feature";
import { resolveInstitutionEmailName } from "@/lib/notifications/resolve-institution-email-name";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { recordNotificationEvent } from "@/server/services/notifications/create-event";
import type { AcademicAssessmentAction } from "@/types/academic-assessments";

/**
 * Best-effort assessment notification fan-out.
 * Default OFF via ISSM_ACADEMICS_ASSESSMENT_NOTIFICATIONS_ENABLED.
 * Email still requires institution email.events[ASSESSMENT_*]=true (also default false).
 * Failures never break the assessment mutation.
 */
export async function maybeNotifyAssessmentLifecycle(input: {
  action: Extract<AcademicAssessmentAction, "SCHEDULE" | "RESCHEDULE" | "CANCEL" | "COMPLETE">;
  assessmentId: string;
  assessmentTitle: string;
  subjectLabel: string;
  sectionLabel: string;
  scheduleLabel?: string | null;
  institutionName?: string | null;
  scope: AssessmentNotificationAudienceScope;
}): Promise<{ emitted: boolean; reason?: string; eventId?: string }> {
  if (!isAcademicsAssessmentNotificationsEnabled()) {
    return { emitted: false, reason: "ASSESSMENT_NOTIFICATIONS_DISABLED" };
  }

  const plan = buildAssessmentNotificationIntent({
    action: input.action,
    assessmentTitle: input.assessmentTitle,
    subjectLabel: input.subjectLabel,
    sectionLabel: input.sectionLabel,
    scheduleLabel: input.scheduleLabel,
    scope: input.scope,
  });
  if (!plan) {
    return { emitted: false, reason: "INTENT_NOT_APPLICABLE" };
  }

  try {
    const supabase = await createAuthenticatedServerClient();
    let assignmentQuery = supabase
      .from("faculty_assignments")
      .select("id")
      .eq("institution_id", input.scope.institutionId)
      .eq("programme_id", input.scope.programmeId)
      .eq("batch_id", input.scope.batchId)
      .eq("semester_id", input.scope.semesterId)
      .eq("section_id", input.scope.sectionId)
      .eq("status", "ACTIVE")
      .limit(25);
    if (input.scope.subjectId) {
      assignmentQuery = assignmentQuery.eq("subject_id", input.scope.subjectId);
    }
    const { data: assignments, error } = await assignmentQuery;
    if (error) {
      logger.warn("Assessment notification assignment lookup failed", { code: error.code });
      return { emitted: false, reason: "ASSIGNMENT_LOOKUP_FAILED" };
    }
    const assignmentIds = (assignments ?? []).map((row) => String(row.id)).filter(Boolean);
    if (assignmentIds.length === 0) {
      return { emitted: false, reason: "NO_ASSIGNMENTS" };
    }

    const institutionName = resolveInstitutionEmailName({
      metadataInstitutionName: input.institutionName,
    });
    const eventId = await recordNotificationEvent({
      eventKey: plan.payload.eventKey,
      sourceEntityType: "ACADEMIC_ASSESSMENT",
      sourceEntityId: input.assessmentId,
      assignmentIds,
      title: plan.payload.title,
      bodyText: plan.payload.body,
      ctaStudent: "/academics/student/assessments",
      ctaFaculty: "/academics/faculty/assessments",
      importance: plan.payload.importance,
      metadata: {
        institutionName,
        subjectName: input.subjectLabel,
        sectionName: input.sectionLabel,
        assessmentTitle: input.assessmentTitle,
        intent: plan.payload.intent,
      },
    });
    return { emitted: true, eventId };
  } catch (error) {
    logger.warn("Assessment notification fan-out failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return { emitted: false, reason: "FANOUT_FAILED" };
  }
}
