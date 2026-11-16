import "server-only";

import { timetableCtaPath } from "@/lib/notifications/cta";
import { uniqueAssignmentIds } from "@/lib/notifications/events";
import { renderTimetableInApp, templateKeyForEvent } from "@/lib/notifications/templates";
import { recordNotificationEvent } from "@/server/services/notifications/create-event";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { writeAuditLog } from "@/server/audit/write-audit";
import type { FacultyAssignment } from "@/types/academic-mapping";
import type { TimetableChangeContext, TimetableChangeEvent, TimetableEntry } from "@/types/timetable";

function weekDateFromEntry(entry: Pick<TimetableEntry, "specific_date" | "effective_from">, affectedDate?: string | null) {
  return affectedDate ?? entry.specific_date ?? entry.effective_from ?? null;
}

async function institutionName(institutionId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data } = await supabase.from("institutions").select("name").eq("id", institutionId).maybeSingle();
  const { resolveInstitutionEmailName } = await import(
    "@/lib/notifications/resolve-institution-email-name"
  );
  return resolveInstitutionEmailName({ lookedUpInstitutionName: data?.name ?? null });
}

export async function notifyTimetableAudience(input: {
  eventKey: Extract<TimetableChangeEvent, "TIMETABLE_CREATED" | "TIMETABLE_UPDATED" | "TIMETABLE_CANCELLED" | "TIMETABLE_RESCHEDULED">;
  sourceEntityType: "TIMETABLE_ENTRY" | "TIMETABLE_EXCEPTION";
  sourceEntityId: string;
  assignmentIds: string[];
  assignment: FacultyAssignment;
  entry: Pick<TimetableEntry, "id" | "specific_date" | "effective_from" | "start_time" | "end_time" | "room">;
  institutionId: string;
  actorUserId: string;
  actorRole: "SUPER_ADMIN" | "FACULTY_COORDINATOR";
  affectedDate?: string | null;
  subjectName: string;
  sectionName: string;
  removedFromSchedule?: boolean;
}): Promise<TimetableChangeContext> {
  const assignmentIds = uniqueAssignmentIds(input.assignmentIds);
  const weekDate = weekDateFromEntry(input.entry, input.affectedDate);
  const resolvedInstitutionName = await institutionName(input.institutionId);
  const copy = renderTimetableInApp(input.eventKey, {
    institutionName: resolvedInstitutionName,
    subjectName: input.subjectName,
    sectionName: input.sectionName,
    date: weekDate,
    startTime: input.entry.start_time,
    endTime: input.entry.end_time,
    room: input.entry.room,
    ctaUrl: timetableCtaPath("STUDENT", weekDate),
  });
  const title = input.removedFromSchedule ? "A class has been removed from your timetable" : copy.title;
  const body = input.removedFromSchedule
    ? `${input.subjectName} · ${input.sectionName} is no longer on your upcoming schedule.`
    : copy.body;

  const eventId = await recordNotificationEvent({
    eventKey: input.eventKey,
    sourceEntityType: input.sourceEntityType,
    sourceEntityId: input.sourceEntityId,
    assignmentIds,
    title,
    bodyText: body,
    ctaStudent: timetableCtaPath("STUDENT", weekDate),
    ctaFaculty: timetableCtaPath("FACULTY", weekDate),
    importance: input.eventKey === "TIMETABLE_CANCELLED" ? "IMPORTANT" : "NORMAL",
    templateKey: templateKeyForEvent(input.eventKey),
    metadata: {
      institutionName: resolvedInstitutionName,
      subjectName: input.subjectName,
      sectionName: input.sectionName,
      date: weekDate,
      startTime: input.entry.start_time,
      endTime: input.entry.end_time,
      room: input.entry.room,
      removedFromSchedule: Boolean(input.removedFromSchedule),
    },
  });

  await writeAuditLog({
    institutionId: input.institutionId,
    actorUserId: input.actorUserId,
    actorRole: input.actorRole,
    action: "NOTIFICATION_EVENT_CREATED",
    entityType: "NOTIFICATION_EVENT",
    entityId: eventId,
    after: {
      eventKey: input.eventKey,
      sourceEntityType: input.sourceEntityType,
      sourceEntityId: input.sourceEntityId,
    },
  });

  return {
    eventType: input.eventKey,
    timetableEntryId: input.entry.id,
    notified: true,
    affectedRecipientCount: null,
    assignmentIds,
    programmeId: input.assignment.programme_id,
    batchId: input.assignment.batch_id,
    semesterId: input.assignment.semester_id,
    sectionId: input.assignment.section_id,
    subjectId: input.assignment.subject_id,
    affectedDate: input.affectedDate ?? null,
    ctaPath: timetableCtaPath("STUDENT", weekDate),
    note: "In-app notification recorded. Email send is queued separately when enabled.",
  };
}

export function unpublishedTimetableContext(input: {
  eventType: TimetableChangeContext["eventType"];
  timetableEntryId: string;
  assignment: FacultyAssignment;
  affectedDate?: string | null;
}): TimetableChangeContext {
  return {
    eventType: input.eventType,
    timetableEntryId: input.timetableEntryId,
    notified: false,
    affectedRecipientCount: 0,
    assignmentIds: [input.assignment.id],
    programmeId: input.assignment.programme_id,
    batchId: input.assignment.batch_id,
    semesterId: input.assignment.semester_id,
    sectionId: input.assignment.section_id,
    subjectId: input.assignment.subject_id,
    affectedDate: input.affectedDate ?? null,
    ctaPath: "/academics/student/timetable",
    note: "Draft timetable changes do not notify students or faculty.",
  };
}
