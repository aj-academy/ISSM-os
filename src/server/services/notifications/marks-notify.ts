import "server-only";

import { isNotificationsEnabled } from "@/lib/notifications/v1-config";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { recordNotificationEvent } from "@/server/services/notifications/create-event";
import type { NotificationEventKey } from "@/types/notifications";

async function resolveAssessmentAssignmentIds(assessmentId: string): Promise<{
  assignmentIds: string[];
  reason?: string;
}> {
  const supabase = await createAuthenticatedServerClient();
  const { data: assessment, error } = await supabase
    .from("academic_assessments")
    .select("id, institution_id, programme_id, batch_id, semester_id, section_id, subject_id")
    .eq("id", assessmentId)
    .maybeSingle();
  if (error || !assessment) {
    return { assignmentIds: [], reason: "ASSESSMENT_LOOKUP_FAILED" };
  }

  let assignmentQuery = supabase
    .from("faculty_assignments")
    .select("id")
    .eq("institution_id", assessment.institution_id)
    .eq("programme_id", assessment.programme_id)
    .eq("batch_id", assessment.batch_id)
    .eq("semester_id", assessment.semester_id)
    .eq("section_id", assessment.section_id)
    .eq("status", "ACTIVE")
    .limit(25);
  if (assessment.subject_id) {
    assignmentQuery = assignmentQuery.eq("subject_id", assessment.subject_id);
  }
  const { data: assignments, error: assignmentError } = await assignmentQuery;
  if (assignmentError) {
    logger.warn("Marks notification assignment lookup failed", { code: assignmentError.code });
    return { assignmentIds: [], reason: "ASSIGNMENT_LOOKUP_FAILED" };
  }
  return {
    assignmentIds: (assignments ?? []).map((row) => String(row.id)).filter(Boolean),
  };
}

async function maybeNotifyMarksLifecycle(input: {
  eventKey: Extract<NotificationEventKey, "MARKS_PUBLISHED" | "MARKS_SUBMITTED">;
  assessmentId: string;
  assessmentTitle: string;
  subjectLabel: string;
  sectionLabel: string;
  title: string;
  bodyText: string;
  ctaStudent: string;
  ctaFaculty: string;
}): Promise<{ emitted: boolean; reason?: string; eventId?: string }> {
  if (!isNotificationsEnabled()) {
    return { emitted: false, reason: "NOTIFICATIONS_DISABLED" };
  }

  try {
    const resolved = await resolveAssessmentAssignmentIds(input.assessmentId);
    if (resolved.reason) return { emitted: false, reason: resolved.reason };
    if (resolved.assignmentIds.length === 0) {
      return { emitted: false, reason: "NO_ASSIGNMENTS" };
    }

    const eventId = await recordNotificationEvent({
      eventKey: input.eventKey,
      sourceEntityType: "ACADEMIC_ASSESSMENT",
      sourceEntityId: input.assessmentId,
      assignmentIds: resolved.assignmentIds,
      title: input.title,
      bodyText: input.bodyText,
      ctaStudent: input.ctaStudent,
      ctaFaculty: input.ctaFaculty,
      importance: "NORMAL",
      metadata: {
        assessmentTitle: input.assessmentTitle,
        subjectName: input.subjectLabel,
        sectionName: input.sectionLabel,
      },
    });
    return { emitted: true, eventId };
  } catch (error) {
    logger.warn("Marks notification fan-out failed", {
      eventKey: input.eventKey,
      message: error instanceof Error ? error.message : "unknown",
    });
    return { emitted: false, reason: "FANOUT_FAILED" };
  }
}

/**
 * Best-effort MARKS_PUBLISHED fan-out after authorized publication.
 * Failures never break the marks mutation.
 */
export async function maybeNotifyMarksPublished(input: {
  assessmentId: string;
  assessmentTitle: string;
  subjectLabel: string;
  sectionLabel: string;
}): Promise<{ emitted: boolean; reason?: string; eventId?: string }> {
  return maybeNotifyMarksLifecycle({
    eventKey: "MARKS_PUBLISHED",
    ...input,
    title: "Results published",
    bodyText: `${input.subjectLabel} · ${input.sectionLabel}: ${input.assessmentTitle} results are available.`,
    ctaStudent: `/academics/student/results/${input.assessmentId}`,
    ctaFaculty: `/academics/faculty/marks/${input.assessmentId}`,
  });
}

/**
 * Best-effort MARKS_SUBMITTED to Academics managers (not students).
 * Requires migration 20261215220000 (key + record_academic_user_notification_fanout).
 */
export async function maybeNotifyMarksSubmitted(input: {
  assessmentId: string;
  assessmentTitle: string;
  subjectLabel: string;
  sectionLabel: string;
}): Promise<{ emitted: boolean; reason?: string; eventId?: string }> {
  if (!isNotificationsEnabled()) {
    return { emitted: false, reason: "NOTIFICATIONS_DISABLED" };
  }
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    return maybeNotifyAcademicUsers({
      eventKey: "MARKS_SUBMITTED",
      sourceEntityId: input.assessmentId,
      metadata: {
        assessmentTitle: input.assessmentTitle,
        subjectName: input.subjectLabel,
        sectionName: input.sectionLabel,
      },
    });
  } catch (error) {
    logger.warn("Marks submitted notification failed", {
      message: error instanceof Error ? error.message : "unknown",
    });
    return { emitted: false, reason: "FANOUT_FAILED" };
  }
}
