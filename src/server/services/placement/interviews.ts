import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { toInstitutionInstant } from "@/lib/placement/institution-datetime";
import {
  assertCanTransitionInterviewSession,
  assertInterviewModeReady,
  assertInterviewSessionDraftEditable,
} from "@/lib/placement/interview-lifecycle";
import {
  interviewAppointmentCancelSchema,
  interviewAppointmentRescheduleSchema,
  interviewAppointmentScheduleSchema,
  interviewAttendanceCorrectSchema,
  interviewAttendanceMarkSchema,
  interviewFeedbackUpsertSchema,
  interviewPanelistUpsertSchema,
  interviewSessionCancelSchema,
  interviewSessionInputSchema,
  interviewSessionTransitionSchema,
  interviewSessionUpdateSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import {
  assertCanManagePlacementInterviews,
  assertCanViewOwnPlacementInterviewSchedule,
} from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { requireRole } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { maybeSendPlacementTransactionalEmail } from "@/server/services/placement/placement-email-notify";
import {
  loadCampusScopedIdentityIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type { PlacementEmailEventKey } from "@/lib/placement/placement-email-feature";
import type {
  PlacementInterviewAppointment,
  PlacementInterviewAppointmentStatus,
  PlacementInterviewMode,
  PlacementInterviewPanelist,
  PlacementInterviewPanelistType,
  PlacementInterviewRecommendation,
  PlacementInterviewSession,
  PlacementInterviewSessionStatus,
  PlacementStudentInterviewScheduleItem,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function assertUuid(value: string, message: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new AppError("NOT_FOUND", message);
  }
}

async function requireInterviewManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementInterviews(session.roles);
  return session;
}

function requireInstant(value: string | null | undefined, timeZone: string | null, field: string) {
  const instant = toInstitutionInstant(value, timeZone);
  if (!instant) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: { [field]: "Enter a valid date and time." },
    });
  }
  return instant;
}

function mapInterviewRpcError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_INTERVIEW_UNAUTHENTICATED")) {
    throw new AppError("UNAUTHENTICATED");
  }
  if (message.includes("PLACEMENT_INTERVIEW_INACTIVE")) {
    throw new AppError("FORBIDDEN", "This account is inactive.");
  }
  if (message.includes("PLACEMENT_INTERVIEW_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements operator can manage interviews.");
  }
  if (message.includes("PLACEMENT_INTERVIEW_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Interview record was not found.");
  }
  if (message.includes("PLACEMENT_INTERVIEW_CANDIDATE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student is not a candidate of this selection stage.");
  }
  if (message.includes("PLACEMENT_INTERVIEW_CANDIDATE_BLOCKED")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "This candidate cannot be scheduled for interview in the current selection state.",
    );
  }
  if (message.includes("PLACEMENT_INTERVIEW_DUPLICATE_ACTIVE")) {
    throw new AppError(
      "CONFLICT",
      "This candidate already has an active interview appointment for this stage.",
    );
  }
  if (message.includes("PLACEMENT_INTERVIEW_OVERLAP")) {
    throw new AppError(
      "CONFLICT",
      "This candidate already has an overlapping Placement interview appointment.",
    );
  }
  if (message.includes("PLACEMENT_INTERVIEW_WINDOW")) {
    throw new AppError("VALIDATION_ERROR", "Appointment time must stay inside the interview session window.");
  }
  if (message.includes("PLACEMENT_INTERVIEW_STAGE_FROZEN")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Interviews cannot be operated on a cancelled, closed, or published selection stage.",
    );
  }
  if (message.includes("PLACEMENT_INTERVIEW_DRIVE_FROZEN")) {
    throw new AppError("VALIDATION_ERROR", "Interviews cannot be operated on a cancelled or completed drive.");
  }
  if (message.includes("PLACEMENT_INTERVIEW_MODE_INCOMPLETE")) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Complete venue, meeting URL, or joining instructions for this interview mode before scheduling.",
    );
  }
  if (message.includes("PLACEMENT_INTERVIEW_REASON_REQUIRED")) {
    throw new AppError("VALIDATION_ERROR", "A reason is required.", {
      fieldErrors: { reason: "Enter a reason." },
    });
  }
  if (message.includes("PLACEMENT_INTERVIEW_CONFLICT")) {
    throw new AppError(
      "CONFLICT",
      "This interview record was changed by another action. Refresh and try again.",
    );
  }
  if (message.includes("PLACEMENT_INTERVIEW_INVALID_TRANSITION")) {
    throw new AppError("VALIDATION_ERROR", "That interview status change is not allowed.");
  }
  if (message.includes("PLACEMENT_INTERVIEW_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.");
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "This interview record already exists.");
  }
  throw new AppError("INTERNAL_ERROR");
}

function mapSession(row: Record<string, unknown>): PlacementInterviewSession {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    stage_id: String(row.stage_id),
    title: row.title == null ? null : String(row.title),
    starts_at: String(row.starts_at),
    ends_at: String(row.ends_at),
    mode: String(row.mode) as PlacementInterviewMode,
    venue: row.venue == null ? null : String(row.venue),
    meeting_url: row.meeting_url == null ? null : String(row.meeting_url),
    joining_instructions: row.joining_instructions == null ? null : String(row.joining_instructions),
    status: String(row.status) as PlacementInterviewSessionStatus,
    cancellation_reason: row.cancellation_reason == null ? null : String(row.cancellation_reason),
    cancelled_at: row.cancelled_at == null ? null : String(row.cancelled_at),
    cancelled_by: row.cancelled_by == null ? null : String(row.cancelled_by),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: row.created_by == null ? null : String(row.created_by),
    updated_by: row.updated_by == null ? null : String(row.updated_by),
  };
}

function mapPanelist(row: Record<string, unknown>): PlacementInterviewPanelist {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    stage_id: String(row.stage_id),
    session_id: String(row.session_id),
    full_name: String(row.full_name),
    designation: row.designation == null ? null : String(row.designation),
    organization: row.organization == null ? null : String(row.organization),
    interviewer_type: String(row.interviewer_type) as PlacementInterviewPanelistType,
    email: row.email == null ? null : String(row.email),
    phone: row.phone == null ? null : String(row.phone),
    sort_order: Number(row.sort_order),
    created_at: String(row.created_at),
    created_by: row.created_by == null ? null : String(row.created_by),
  };
}

function mapAppointment(row: Record<string, unknown>): PlacementInterviewAppointment {
  const nestedStudent = row.student_profiles as
    | { register_number?: string; full_name?: string }
    | { register_number?: string; full_name?: string }[]
    | null
    | undefined;
  const student = Array.isArray(nestedStudent) ? nestedStudent[0] : nestedStudent;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    stage_id: String(row.stage_id),
    session_id: String(row.session_id),
    candidate_id: String(row.candidate_id),
    student_id: String(row.student_id),
    scheduled_start_at: String(row.scheduled_start_at),
    scheduled_end_at: String(row.scheduled_end_at),
    sequence_no: row.sequence_no == null ? null : Number(row.sequence_no),
    status: String(row.status) as PlacementInterviewAppointmentStatus,
    operational_notes: row.operational_notes == null ? null : String(row.operational_notes),
    superseded_by_appointment_id:
      row.superseded_by_appointment_id == null ? null : String(row.superseded_by_appointment_id),
    supersede_reason: row.supersede_reason == null ? null : String(row.supersede_reason),
    overall_rating: row.overall_rating == null ? null : Number(row.overall_rating),
    technical_rating: row.technical_rating == null ? null : Number(row.technical_rating),
    communication_rating: row.communication_rating == null ? null : Number(row.communication_rating),
    problem_solving_rating:
      row.problem_solving_rating == null ? null : Number(row.problem_solving_rating),
    domain_rating: row.domain_rating == null ? null : Number(row.domain_rating),
    strengths: row.strengths == null ? null : String(row.strengths),
    concerns: row.concerns == null ? null : String(row.concerns),
    comments: row.comments == null ? null : String(row.comments),
    recommendation: String(row.recommendation ?? "NONE") as PlacementInterviewRecommendation,
    attendance_correction_reason:
      row.attendance_correction_reason == null ? null : String(row.attendance_correction_reason),
    feedback_correction_reason:
      row.feedback_correction_reason == null ? null : String(row.feedback_correction_reason),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
    created_by: row.created_by == null ? null : String(row.created_by),
    updated_by: row.updated_by == null ? null : String(row.updated_by),
    student_profiles: student
      ? {
          register_number: String(student.register_number ?? ""),
          full_name: String(student.full_name ?? ""),
        }
      : null,
  };
}

type StaffAppointmentIdentifier = {
  appointment_id: string;
  candidate_id: string;
  student_id: string;
  register_number: string;
  full_name: string;
};

function mapStaffAppointmentIdentifier(row: Record<string, unknown>): StaffAppointmentIdentifier {
  return {
    appointment_id: String(row.appointment_id),
    candidate_id: String(row.candidate_id),
    student_id: String(row.student_id),
    register_number: String(row.register_number ?? ""),
    full_name: String(row.full_name ?? ""),
  };
}

async function listStaffAppointmentIdentifiers(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  sessionId: string,
) {
  const { data, error } = await supabase.rpc("list_placement_interview_appointment_identifiers", {
    p_session_id: sessionId,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => mapStaffAppointmentIdentifier(row as Record<string, unknown>));
}

export async function listPlacementInterviewSessions(stageId: string) {
  const session = await requireInterviewManager();
  assertUuid(stageId, "Selection stage was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_interview_sessions")
    .select("*")
    .eq("institution_id", session.user.institution_id)
    .eq("stage_id", stageId)
    .order("starts_at", { ascending: true });
  if (error) {
    logger.error("Placement interview session list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapSession(row as Record<string, unknown>));
}

export async function getPlacementInterviewSession(sessionId: string) {
  const session = await requireInterviewManager();
  assertUuid(sessionId, "Interview session was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_interview_sessions")
    .select("*")
    .eq("institution_id", session.user.institution_id)
    .eq("id", sessionId)
    .maybeSingle();
  if (error) {
    logger.error("Placement interview session lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Interview session was not found.");
  }
  return mapSession(data as Record<string, unknown>);
}

export async function createPlacementInterviewSession(input: unknown) {
  const session = await requireInterviewManager();
  const parsed = interviewSessionInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const startsAt = requireInstant(parsed.data.startsAt, timeZone, "startsAt");
  const endsAt = requireInstant(parsed.data.endsAt, timeZone, "endsAt");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_placement_interview_session", {
    p_stage_id: parsed.data.stageId,
    p_title: parsed.data.title,
    p_starts_at: startsAt,
    p_ends_at: endsAt,
    p_mode: parsed.data.mode,
    p_venue: parsed.data.venue,
    p_meeting_url: parsed.data.meetingUrl,
    p_joining_instructions: parsed.data.joiningInstructions,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return mapSession((data ?? {}) as Record<string, unknown>);
}

export async function updatePlacementInterviewSessionDraft(input: unknown) {
  const session = await requireInterviewManager();
  const parsed = interviewSessionUpdateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const existing = await getPlacementInterviewSession(parsed.data.id);
  assertInterviewSessionDraftEditable(existing.status);
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const startsAt = requireInstant(parsed.data.startsAt, timeZone, "startsAt");
  const endsAt = requireInstant(parsed.data.endsAt, timeZone, "endsAt");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("update_placement_interview_session_draft", {
    p_id: parsed.data.id,
    p_title: parsed.data.title,
    p_starts_at: startsAt,
    p_ends_at: endsAt,
    p_mode: parsed.data.mode,
    p_venue: parsed.data.venue,
    p_meeting_url: parsed.data.meetingUrl,
    p_joining_instructions: parsed.data.joiningInstructions,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return mapSession((data ?? {}) as Record<string, unknown>);
}

export async function transitionPlacementInterviewSession(input: unknown) {
  await requireInterviewManager();
  const parsed = interviewSessionTransitionSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  if (parsed.data.nextStatus === "CANCELLED") {
    const cancelParsed = interviewSessionCancelSchema.safeParse(input);
    if (!cancelParsed.success) {
      throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
        fieldErrors: zodFieldErrors(cancelParsed.error),
      });
    }
  }
  const existing = await getPlacementInterviewSession(parsed.data.id);
  assertCanTransitionInterviewSession(existing.status, parsed.data.nextStatus);
  if (parsed.data.nextStatus === "SCHEDULED") {
    assertInterviewModeReady(
      existing.mode,
      existing.venue,
      existing.meeting_url,
      existing.joining_instructions,
    );
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("transition_placement_interview_session", {
    p_id: parsed.data.id,
    p_expected_status: parsed.data.expectedStatus,
    p_next_status: parsed.data.nextStatus,
    p_reason: parsed.data.reason,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return mapSession((data ?? {}) as Record<string, unknown>);
}

export async function deletePlacementInterviewSessionDraft(sessionId: string) {
  await requireInterviewManager();
  assertUuid(sessionId, "Interview session was not found.");
  const existing = await getPlacementInterviewSession(sessionId);
  assertInterviewSessionDraftEditable(existing.status);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("delete_placement_interview_session_draft", {
    p_id: sessionId,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return { id: sessionId, deleted: true as const };
}

export async function listPlacementInterviewPanelists(sessionId: string) {
  const session = await requireInterviewManager();
  assertUuid(sessionId, "Interview session was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("placement_interview_panelists")
    .select("*")
    .eq("institution_id", session.user.institution_id)
    .eq("session_id", sessionId)
    .order("sort_order", { ascending: true });
  if (error) {
    logger.error("Placement interview panelist list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => mapPanelist(row as Record<string, unknown>));
}

export async function upsertPlacementInterviewPanelist(input: unknown) {
  await requireInterviewManager();
  const parsed = interviewPanelistUpsertSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("upsert_placement_interview_panelist", {
    p_session_id: parsed.data.sessionId,
    p_full_name: parsed.data.fullName,
    p_interviewer_type: parsed.data.interviewerType,
    p_designation: parsed.data.designation,
    p_organization: parsed.data.organization,
    p_email: parsed.data.email,
    p_phone: parsed.data.phone,
    p_sort_order: parsed.data.sortOrder,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return mapPanelist((data ?? {}) as Record<string, unknown>);
}

export async function deletePlacementInterviewPanelist(panelistId: string) {
  await requireInterviewManager();
  assertUuid(panelistId, "Interview panelist was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.rpc("delete_placement_interview_panelist", {
    p_id: panelistId,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return { id: panelistId, deleted: true as const };
}

export async function listPlacementInterviewAppointments(sessionId: string) {
  const session = await requireInterviewManager();
  assertUuid(sessionId, "Interview session was not found.");
  const supabase = await createAuthenticatedServerClient();
  // Explicit FK hint for session nest only. Human student identifiers come from
  // list_placement_interview_appointment_identifiers (SECURITY DEFINER) — not a
  // student_profiles PostgREST nest (Placement operators lack general profile SELECT).
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase
      .from("placement_interview_appointments")
      .select(
        "id, institution_id, drive_id, stage_id, session_id, candidate_id, student_id, scheduled_start_at, scheduled_end_at, sequence_no, status, operational_notes, superseded_by_appointment_id, supersede_reason, overall_rating, technical_rating, communication_rating, problem_solving_rating, domain_rating, strengths, concerns, comments, recommendation, attendance_correction_reason, feedback_correction_reason, created_at, updated_at, created_by, updated_by, placement_interview_sessions!placement_interview_appointments_session_id_fkey(title, starts_at, ends_at, mode, status)",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("session_id", sessionId)
      .order("scheduled_start_at", { ascending: true }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Placement interview appointment list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const rawRows = data ?? [];
  const allowedIds =
    campusId && campusCode && rawRows.length > 0
      ? await loadCampusScopedIdentityIds(
          supabase,
          session.user.institution_id,
          { campusId, campusCode },
          String(rawRows[0]?.drive_id ?? "") || undefined,
        )
      : null;
  const scopedRows = allowedIds
    ? rawRows.filter((row) => allowedIds.has(String(row.student_id)))
    : rawRows;

  const identifiers = await listStaffAppointmentIdentifiers(supabase, sessionId);
  const byAppointmentId = new Map(identifiers.map((row) => [row.appointment_id, row]));

  return scopedRows.map((row) => {
    const mapped = mapAppointment(row as Record<string, unknown>);
    const identity = byAppointmentId.get(mapped.id);
    if (!identity) return mapped;
    return {
      ...mapped,
      student_profiles: {
        register_number: identity.register_number,
        full_name: identity.full_name,
      },
    };
  });
}

export async function schedulePlacementInterviewAppointment(input: unknown) {
  const session = await requireInterviewManager();
  const parsed = interviewAppointmentScheduleSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("schedule_placement_interview_appointment", {
    p_session_id: parsed.data.sessionId,
    p_student_id: parsed.data.studentId,
    p_scheduled_start_at: parsed.data.scheduledStartAt
      ? requireInstant(parsed.data.scheduledStartAt, timeZone, "scheduledStartAt")
      : null,
    p_scheduled_end_at: parsed.data.scheduledEndAt
      ? requireInstant(parsed.data.scheduledEndAt, timeZone, "scheduledEndAt")
      : null,
    p_sequence_no: parsed.data.sequenceNo,
    p_operational_notes: parsed.data.operationalNotes,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  const appointment = mapAppointment((data ?? {}) as Record<string, unknown>);
  void maybeNotifyPlacementInterview("PLACEMENT_INTERVIEW_SCHEDULED", appointment.id, session.user.institution_id);
  return appointment;
}

export async function bulkSchedulePlacementInterviewAppointments(sessionId: string) {
  await requireInterviewManager();
  assertUuid(sessionId, "Interview session was not found.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("bulk_schedule_placement_interview_appointments", {
    p_session_id: sessionId,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    session_id: String(row.session_id ?? sessionId),
    generated: Number(row.generated ?? 0),
  };
}

export async function reschedulePlacementInterviewAppointment(input: unknown) {
  const session = await requireInterviewManager();
  const parsed = interviewAppointmentRescheduleSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const timeZone = await getInstitutionTimezone(session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("reschedule_placement_interview_appointment", {
    p_appointment_id: parsed.data.appointmentId,
    p_session_id: parsed.data.sessionId,
    p_reason: parsed.data.reason,
    p_scheduled_start_at: parsed.data.scheduledStartAt
      ? requireInstant(parsed.data.scheduledStartAt, timeZone, "scheduledStartAt")
      : null,
    p_scheduled_end_at: parsed.data.scheduledEndAt
      ? requireInstant(parsed.data.scheduledEndAt, timeZone, "scheduledEndAt")
      : null,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  const appointment = mapAppointment((data ?? {}) as Record<string, unknown>);
  void maybeNotifyPlacementInterview(
    "PLACEMENT_INTERVIEW_RESCHEDULED",
    appointment.id,
    session.user.institution_id,
  );
  return appointment;
}

export async function cancelPlacementInterviewAppointment(input: unknown) {
  const session = await requireInterviewManager();
  const parsed = interviewAppointmentCancelSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("cancel_placement_interview_appointment", {
    p_appointment_id: parsed.data.appointmentId,
    p_reason: parsed.data.reason,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  const appointment = mapAppointment((data ?? {}) as Record<string, unknown>);
  void maybeNotifyPlacementInterview(
    "PLACEMENT_INTERVIEW_CANCELLED",
    appointment.id,
    session.user.institution_id,
  );
  return appointment;
}

async function maybeNotifyPlacementInterview(
  eventKey: PlacementEmailEventKey,
  appointmentId: string,
  institutionId: string | null | undefined,
) {
  // Recipient email resolution is intentionally deferred until product approves
  // student mailbox access for Placements transactional mail. Flag defaults OFF.
  void institutionId;
  await maybeSendPlacementTransactionalEmail({
    eventKey,
    toEmail: null,
    recipientName: "Student",
    summaryLine: "Your placement interview schedule was updated. Open Placements for details.",
    idempotencyKey: `placement:${eventKey}:${appointmentId}`,
    ctaPath: "/placements",
  });
}

export async function markPlacementInterviewAttendance(input: unknown) {
  await requireInterviewManager();
  const parsed = interviewAttendanceMarkSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("mark_placement_interview_attendance", {
    p_appointment_id: parsed.data.appointmentId,
    p_status: parsed.data.status,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return mapAppointment((data ?? {}) as Record<string, unknown>);
}

export async function correctPlacementInterviewAttendance(input: unknown) {
  await requireInterviewManager();
  const parsed = interviewAttendanceCorrectSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("correct_placement_interview_attendance", {
    p_appointment_id: parsed.data.appointmentId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return mapAppointment((data ?? {}) as Record<string, unknown>);
}

export async function upsertPlacementInterviewFeedback(input: unknown) {
  await requireInterviewManager();
  const parsed = interviewFeedbackUpsertSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("upsert_placement_interview_feedback", {
    p_appointment_id: parsed.data.appointmentId,
    p_overall_rating: parsed.data.overallRating,
    p_technical_rating: parsed.data.technicalRating,
    p_communication_rating: parsed.data.communicationRating,
    p_problem_solving_rating: parsed.data.problemSolvingRating,
    p_domain_rating: parsed.data.domainRating,
    p_strengths: parsed.data.strengths,
    p_concerns: parsed.data.concerns,
    p_comments: parsed.data.comments,
    p_recommendation: parsed.data.recommendation,
    p_reason: parsed.data.reason,
  });
  if (error) {
    mapInterviewRpcError(error);
  }
  return mapAppointment((data ?? {}) as Record<string, unknown>);
}

export async function listStudentOwnPlacementInterviewSchedule() {
  requireConfigured();
  const session = await requireRole(["STUDENT"]);
  assertCanViewOwnPlacementInterviewSchedule(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_own_placement_interview_schedule");
  if (error) {
    mapInterviewRpcError(error);
  }
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const item = row as Record<string, unknown>;
    return {
      id: String(item.id),
      drive_id: String(item.drive_id),
      stage_id: String(item.stage_id),
      session_id: String(item.session_id),
      scheduled_start_at: String(item.scheduled_start_at),
      scheduled_end_at: String(item.scheduled_end_at),
      status: String(item.status) as PlacementInterviewAppointmentStatus,
      mode: String(item.mode) as PlacementInterviewMode,
      venue: item.venue == null ? null : String(item.venue),
      meeting_url: item.meeting_url == null ? null : String(item.meeting_url),
      joining_instructions:
        item.joining_instructions == null ? null : String(item.joining_instructions),
      session_title: item.session_title == null ? null : String(item.session_title),
      stage_display_name: String(item.stage_display_name ?? ""),
      stage_type: item.stage_type as PlacementStudentInterviewScheduleItem["stage_type"],
    } satisfies PlacementStudentInterviewScheduleItem;
  });
}
