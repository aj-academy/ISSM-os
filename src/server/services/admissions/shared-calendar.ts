import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  computeAvailableSlots,
  type AvailableSlot,
  type CalendarEventItem,
  type CalendarViewMode,
  type TimeInterval,
} from "@/lib/admissions/shared-calendar";
import { requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type SharedCalendarQuery = {
  view: CalendarViewMode;
  rangeStartIso: string;
  rangeEndIso: string;
  staffUserId?: string | null;
  includeAcademicClasses?: boolean;
};

export type SharedCalendarPayload = {
  view: CalendarViewMode;
  rangeStartIso: string;
  rangeEndIso: string;
  bufferMinutes: number;
  events: CalendarEventItem[];
};

export async function loadSharedAdmissionsCalendar(
  query: SharedCalendarQuery,
): Promise<SharedCalendarPayload> {
  const ctx = await requireAdmissionsUser();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const startMs = new Date(query.rangeStartIso).getTime();
  const endMs = new Date(query.rangeEndIso).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    throw new AppError("VALIDATION_ERROR", "Invalid calendar date range.");
  }

  // Parallel scoped queries with explicit columns (no collect-all queries)
  const [settingsRes, interviewsRes, counsellingRes, feesRes, metRes, unavailRes] =
    await Promise.all([
      supabase
        .from("admission_calendar_settings")
        .select("default_buffer_minutes")
        .eq("institution_id", institutionId)
        .maybeSingle(),
      supabase
        .from("admission_interviews")
        .select(
          "id, application_id, scheduled_at, duration_minutes, status, meeting_link, venue, admission_applications(application_number, admission_applicants(first_name, last_name)), admission_interview_panel_assignments(user_id, status)",
        )
        .eq("institution_id", institutionId)
        .in("status", ["SCHEDULED", "IN_PROGRESS", "COMPLETED"])
        .gte("scheduled_at", query.rangeStartIso)
        .lte("scheduled_at", query.rangeEndIso)
        .limit(500),
      supabase
        .from("admission_counsellor_discussions")
        .select(
          "id, application_id, scheduled_at, status, meeting_link, meeting_venue, discussed_by, updated_by, created_by, admission_applications(application_number, admission_applicants(first_name, last_name))",
        )
        .eq("institution_id", institutionId)
        .in("status", ["SCHEDULED", "COMPLETED"])
        .not("scheduled_at", "is", null)
        .gte("scheduled_at", query.rangeStartIso)
        .lte("scheduled_at", query.rangeEndIso)
        .limit(500),
      supabase
        .from("admission_fee_discussions")
        .select(
          "id, application_id, scheduled_at, status, meeting_link, meeting_venue, discussed_by, updated_by, created_by, admission_applications(application_number, admission_applicants(first_name, last_name))",
        )
        .eq("institution_id", institutionId)
        .in("status", ["SCHEDULED", "COMPLETED"])
        .not("scheduled_at", "is", null)
        .gte("scheduled_at", query.rangeStartIso)
        .lte("scheduled_at", query.rangeEndIso)
        .limit(500),
      supabase
        .from("admission_met_attempts")
        .select(
          "id, application_id, status, available_from, available_until, started_at, deadline_at",
        )
        .eq("institution_id", institutionId)
        .in("status", ["SCHEDULED", "IN_PROGRESS"])
        .gte("available_from", query.rangeStartIso)
        .lte("available_from", query.rangeEndIso)
        .limit(300),
      supabase
        .from("admission_staff_unavailability")
        .select("id, user_id, reason_type, start_at, end_at, notes, status")
        .eq("institution_id", institutionId)
        .eq("status", "ACTIVE")
        .lte("start_at", query.rangeEndIso)
        .gte("end_at", query.rangeStartIso)
        .limit(300),
    ]);

  const bufferMinutes = Number(
    (settingsRes.data as { default_buffer_minutes?: number } | null)?.default_buffer_minutes ?? 10,
  );
  const events: CalendarEventItem[] = [];

  for (const row of (interviewsRes.data ?? []) as Array<Record<string, unknown>>) {
    const startAt = String(row.scheduled_at ?? "");
    const dur = Number(row.duration_minutes ?? 30);
    const endAt = new Date(new Date(startAt).getTime() + dur * 60_000).toISOString();
    const panels = Array.isArray(row.admission_interview_panel_assignments)
      ? (row.admission_interview_panel_assignments as Array<{ user_id: string; status: string }>)
          .filter((p) => p.status === "ACTIVE")
          .map((p) => p.user_id)
      : [];
    if (query.staffUserId && !panels.includes(query.staffUserId)) continue;
    const app = row.admission_applications as
      | { application_number?: string; admission_applicants?: { first_name?: string; last_name?: string } }
      | null;
    const applicantName = app?.admission_applicants
      ? `${app.admission_applicants.first_name ?? ""} ${app.admission_applicants.last_name ?? ""}`.trim()
      : null;

    events.push({
      id: String(row.id),
      kind: "INTERVIEW",
      title: `Personal Interview${applicantName ? ` — ${applicantName}` : ""}`,
      startAt,
      endAt,
      bufferMinutes,
      status: String(row.status ?? "SCHEDULED"),
      staffUserIds: panels,
      staffNames: [],
      applicationId: (row.application_id as string | null) ?? null,
      applicationNumber: app?.application_number ?? null,
      applicantName,
      meetingLink: (row.meeting_link as string | null) ?? null,
      venue: (row.venue as string | null) ?? null,
    });
  }

  for (const row of (counsellingRes.data ?? []) as Array<Record<string, unknown>>) {
    const startAt = String(row.scheduled_at ?? "");
    const endAt = new Date(new Date(startAt).getTime() + 30 * 60_000).toISOString();
    const staffId = String(row.discussed_by ?? row.updated_by ?? row.created_by ?? "");
    if (query.staffUserId && staffId !== query.staffUserId) continue;
    const app = row.admission_applications as
      | { application_number?: string; admission_applicants?: { first_name?: string; last_name?: string } }
      | null;
    const applicantName = app?.admission_applicants
      ? `${app.admission_applicants.first_name ?? ""} ${app.admission_applicants.last_name ?? ""}`.trim()
      : null;

    events.push({
      id: String(row.id),
      kind: "COUNSELLING",
      title: `Counsellor Discussion${applicantName ? ` — ${applicantName}` : ""}`,
      startAt,
      endAt,
      bufferMinutes,
      status: String(row.status ?? "SCHEDULED"),
      staffUserIds: staffId ? [staffId] : [],
      staffNames: [],
      applicationId: (row.application_id as string | null) ?? null,
      applicationNumber: app?.application_number ?? null,
      applicantName,
      meetingLink: (row.meeting_link as string | null) ?? null,
      venue: (row.meeting_venue as string | null) ?? null,
    });
  }

  for (const row of (feesRes.data ?? []) as Array<Record<string, unknown>>) {
    const startAt = String(row.scheduled_at ?? "");
    const endAt = new Date(new Date(startAt).getTime() + 30 * 60_000).toISOString();
    const staffId = String(row.discussed_by ?? row.updated_by ?? row.created_by ?? "");
    if (query.staffUserId && staffId !== query.staffUserId) continue;
    const app = row.admission_applications as
      | { application_number?: string; admission_applicants?: { first_name?: string; last_name?: string } }
      | null;
    const applicantName = app?.admission_applicants
      ? `${app.admission_applicants.first_name ?? ""} ${app.admission_applicants.last_name ?? ""}`.trim()
      : null;

    events.push({
      id: String(row.id),
      kind: "FEE_DISCUSSION",
      title: `Fee Discussion${applicantName ? ` — ${applicantName}` : ""}`,
      startAt,
      endAt,
      bufferMinutes,
      status: String(row.status ?? "SCHEDULED"),
      staffUserIds: staffId ? [staffId] : [],
      staffNames: [],
      applicationId: (row.application_id as string | null) ?? null,
      applicationNumber: app?.application_number ?? null,
      applicantName,
      meetingLink: (row.meeting_link as string | null) ?? null,
      venue: (row.meeting_venue as string | null) ?? null,
    });
  }

  for (const row of (metRes.data ?? []) as Array<Record<string, unknown>>) {
    const startAt = String(row.started_at ?? row.available_from ?? "");
    if (!startAt) continue;
    const endAt = String(
      row.deadline_at ??
        row.available_until ??
        new Date(new Date(startAt).getTime() + 60 * 60_000).toISOString(),
    );
    if (query.staffUserId) continue;
    events.push({
      id: String(row.id),
      kind: "MET",
      title: "MET Assessment Window",
      startAt,
      endAt,
      bufferMinutes: 0,
      status: String(row.status ?? "SCHEDULED"),
      staffUserIds: [],
      staffNames: [],
      applicationId: (row.application_id as string | null) ?? null,
    });
  }

  if (!unavailRes.error) {
    for (const row of (unavailRes.data ?? []) as Array<Record<string, unknown>>) {
      const uid = String(row.user_id ?? "");
      if (query.staffUserId && uid !== query.staffUserId) continue;
      events.push({
        id: String(row.id),
        kind: row.reason_type === "BREAK" ? "BREAK" : "UNAVAILABLE",
        title: `${String(row.reason_type ?? "UNAVAILABLE")}${row.notes ? ` — ${String(row.notes)}` : ""}`,
        startAt: String(row.start_at),
        endAt: String(row.end_at),
        bufferMinutes: 0,
        status: String(row.status ?? "ACTIVE"),
        staffUserIds: uid ? [uid] : [],
        staffNames: [],
      });
    }
  } else if (!/relation|schema cache|does not exist/i.test(unavailRes.error.message ?? "")) {
    logger.warn("Unavailability calendar load error", { code: unavailRes.error.code ?? "UNKNOWN" });
  }

  events.sort((a, b) => a.startAt.localeCompare(b.startAt));

  return {
    view: query.view,
    rangeStartIso: query.rangeStartIso,
    rangeEndIso: query.rangeEndIso,
    bufferMinutes,
    events,
  };
}

export async function getStaffAvailabilitySlots(input: {
  staffUserId: string;
  windowStartIso: string;
  windowEndIso: string;
  durationMinutes: number;
  bufferMinutes?: number;
}): Promise<{ slots: AvailableSlot[]; bufferMinutes: number }> {
  const calendar = await loadSharedAdmissionsCalendar({
    view: "day",
    rangeStartIso: input.windowStartIso,
    rangeEndIso: input.windowEndIso,
    staffUserId: input.staffUserId,
  });

  const bufferMinutes = input.bufferMinutes ?? calendar.bufferMinutes;
  const busyIntervals: TimeInterval[] = calendar.events
    .filter((e) => e.status !== "CANCELLED")
    .map((e) => ({
      startMs: new Date(e.startAt).getTime(),
      endMs: new Date(e.endAt).getTime(),
      reason: e.title,
    }));

  const slots = computeAvailableSlots({
    windowStartIso: input.windowStartIso,
    windowEndIso: input.windowEndIso,
    durationMinutes: input.durationMinutes,
    bufferMinutes,
    busyIntervals,
  });

  return { slots, bufferMinutes };
}
