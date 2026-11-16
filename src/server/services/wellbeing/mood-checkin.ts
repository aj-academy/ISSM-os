import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { addCivilDays } from "@/lib/timetable/day-of-week";
import {
  STAFF_MOOD_COMMENT_MAX,
  STAFF_MOOD_HISTORY_LIMIT,
  clampStaffMoodReportFromDate,
  isStaffMoodCheckinEligible,
  isStaffMoodScore,
  staffMoodCivilToday,
  staffMoodRetentionCutoffDate,
  type StaffMoodResponseStatus,
  type StaffMoodScore,
} from "@/lib/wellbeing/mood-checkin";
import { isStaffMoodCheckinEnabled } from "@/lib/wellbeing/staff-mood-feature";
import {
  requireActiveUser,
  requireGlobalSuperAdmin,
  type SessionUser,
} from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { isStaffMoodRelationMissing } from "@/server/services/wellbeing/schema";

export type StaffMoodSchemaStatus = "READY" | "SCHEMA_NOT_APPLIED" | "ERROR";

export type StaffMoodTodayStatus = {
  status: StaffMoodSchemaStatus;
  eligible: boolean;
  enabled: boolean;
  shouldPrompt: boolean;
  checkinDate: string;
  timeZone: string;
  userId: string;
  existingStatus: StaffMoodResponseStatus | null;
  message?: string;
};

export type StaffMoodHistoryItem = {
  id: string;
  checkinDate: string;
  responseStatus: StaffMoodResponseStatus;
  moodScore: StaffMoodScore | null;
  comment: string | null;
  createdAt: string;
};

export type StaffMoodAggregateDay = {
  checkinDate: string;
  submittedCount: number;
  skippedCount: number;
  mood1Count: number;
  mood2Count: number;
  mood3Count: number;
  mood4Count: number;
  mood5Count: number;
  avgMood: number | null;
};

type CheckinRow = {
  id: string;
  checkin_date: string;
  response_status: string;
  mood_score: number | null;
  comment: string | null;
  created_at: string;
};

async function resolveCivilContext(session: SessionUser) {
  const timeZone =
    (await getInstitutionTimezone(session.user.institution_id).catch(() => null)) ??
    null;
  const resolvedZone = timeZone && timeZone.trim().length > 0 ? timeZone.trim() : "Asia/Kolkata";
  return {
    timeZone: resolvedZone,
    checkinDate: staffMoodCivilToday(resolvedZone),
  };
}

export async function getStaffMoodTodayStatus(): Promise<StaffMoodTodayStatus> {
  const session = await requireActiveUser();
  const { timeZone, checkinDate } = await resolveCivilContext(session);
  const eligible = isStaffMoodCheckinEligible(session.roles, session.moduleRoles);
  const enabled = isStaffMoodCheckinEnabled();

  if (!enabled) {
    return {
      status: "READY",
      eligible,
      enabled: false,
      shouldPrompt: false,
      checkinDate,
      timeZone,
      userId: session.user.id,
      existingStatus: null,
      message: "Staff mood check-in is disabled.",
    };
  }

  if (!eligible) {
    return {
      status: "READY",
      eligible: false,
      enabled: true,
      shouldPrompt: false,
      checkinDate,
      timeZone,
      userId: session.user.id,
      existingStatus: null,
    };
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("staff_mood_checkins")
    .select("response_status")
    .eq("institution_id", session.user.institution_id)
    .eq("user_id", session.user.id)
    .eq("checkin_date", checkinDate)
    .maybeSingle();

  if (error) {
    if (isStaffMoodRelationMissing(error)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        eligible: true,
        enabled: true,
        shouldPrompt: false,
        checkinDate,
        timeZone,
        userId: session.user.id,
        existingStatus: null,
        message:
          "Staff mood check-in schema is prepared but not applied. DEMO ONLY / NOT PRODUCTION READY.",
      };
    }
    return {
      status: "ERROR",
      eligible: true,
      enabled: true,
      shouldPrompt: false,
      checkinDate,
      timeZone,
      userId: session.user.id,
      existingStatus: null,
      message: "Daily check-in status could not be loaded.",
    };
  }

  const existingStatus =
    data?.response_status === "SUBMITTED" || data?.response_status === "SKIPPED"
      ? data.response_status
      : null;

  return {
    status: "READY",
    eligible: true,
    enabled: true,
    shouldPrompt: existingStatus == null,
    checkinDate,
    timeZone,
    userId: session.user.id,
    existingStatus,
  };
}

export async function submitStaffMoodCheckin(input: {
  moodScore: number;
  comment?: string | null;
}): Promise<{ ok: true; checkinDate: string } | { ok: false; message: string; code?: string }> {
  if (!isStaffMoodCheckinEnabled()) {
    return { ok: false, message: "Staff mood check-in is disabled.", code: "DISABLED" };
  }
  const session = await requireActiveUser();
  if (!isStaffMoodCheckinEligible(session.roles, session.moduleRoles)) {
    return { ok: false, message: "Daily check-in is available to staff only.", code: "FORBIDDEN" };
  }
  if (!isStaffMoodScore(input.moodScore)) {
    return { ok: false, message: "Choose one of the five mood options.", code: "VALIDATION" };
  }

  const commentRaw = typeof input.comment === "string" ? input.comment.trim() : "";
  if (commentRaw.length > STAFF_MOOD_COMMENT_MAX) {
    return {
      ok: false,
      message: `Comments must be ${STAFF_MOOD_COMMENT_MAX} characters or fewer.`,
      code: "VALIDATION",
    };
  }

  const { checkinDate } = await resolveCivilContext(session);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.from("staff_mood_checkins").insert({
    institution_id: session.user.institution_id,
    user_id: session.user.id,
    checkin_date: checkinDate,
    response_status: "SUBMITTED",
    mood_score: input.moodScore,
    comment: commentRaw.length > 0 ? commentRaw : null,
  });

  if (error) {
    if (isStaffMoodRelationMissing(error)) {
      return {
        ok: false,
        message: "Staff mood check-in schema is not applied yet.",
        code: "SCHEMA_NOT_APPLIED",
      };
    }
    if (error.code === "23505") {
      return {
        ok: false,
        message: "You already recorded a check-in for today.",
        code: "DUPLICATE",
      };
    }
    return { ok: false, message: "Could not save your check-in. Please try again." };
  }

  return { ok: true, checkinDate };
}

export async function skipStaffMoodCheckin(): Promise<
  { ok: true; checkinDate: string } | { ok: false; message: string; code?: string }
> {
  if (!isStaffMoodCheckinEnabled()) {
    return { ok: false, message: "Staff mood check-in is disabled.", code: "DISABLED" };
  }
  const session = await requireActiveUser();
  if (!isStaffMoodCheckinEligible(session.roles, session.moduleRoles)) {
    return { ok: false, message: "Daily check-in is available to staff only.", code: "FORBIDDEN" };
  }

  const { checkinDate } = await resolveCivilContext(session);
  const supabase = await createAuthenticatedServerClient();
  const { error } = await supabase.from("staff_mood_checkins").insert({
    institution_id: session.user.institution_id,
    user_id: session.user.id,
    checkin_date: checkinDate,
    response_status: "SKIPPED",
    mood_score: null,
    comment: null,
  });

  if (error) {
    if (isStaffMoodRelationMissing(error)) {
      return {
        ok: false,
        message: "Staff mood check-in schema is not applied yet.",
        code: "SCHEMA_NOT_APPLIED",
      };
    }
    if (error.code === "23505") {
      return {
        ok: false,
        message: "You already recorded a check-in for today.",
        code: "DUPLICATE",
      };
    }
    return { ok: false, message: "Could not skip check-in. Please try again." };
  }

  return { ok: true, checkinDate };
}

export async function listOwnStaffMoodHistory(): Promise<{
  status: StaffMoodSchemaStatus;
  items: StaffMoodHistoryItem[];
  timeZone: string;
  message?: string;
}> {
  if (!isStaffMoodCheckinEnabled()) {
    throw new AppError("FORBIDDEN", "Staff mood check-in is disabled.");
  }
  const session = await requireActiveUser();
  const { timeZone } = await resolveCivilContext(session);

  if (!isStaffMoodCheckinEligible(session.roles, session.moduleRoles)) {
    throw new AppError("FORBIDDEN", "Daily check-in history is available to staff only.");
  }

  const retainedFrom = staffMoodRetentionCutoffDate(timeZone);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("staff_mood_checkins")
    .select("id, checkin_date, response_status, mood_score, comment, created_at")
    .eq("institution_id", session.user.institution_id)
    .eq("user_id", session.user.id)
    .gte("checkin_date", retainedFrom)
    .order("checkin_date", { ascending: false })
    .limit(STAFF_MOOD_HISTORY_LIMIT);

  if (error) {
    if (isStaffMoodRelationMissing(error)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        items: [],
        timeZone,
        message:
          "Staff mood check-in schema is prepared but not applied. DEMO ONLY / NOT PRODUCTION READY.",
      };
    }
    return {
      status: "ERROR",
      items: [],
      timeZone,
      message: "Could not load your check-in history.",
    };
  }

  const items: StaffMoodHistoryItem[] = [];
  for (const row of (data ?? []) as CheckinRow[]) {
    if (row.response_status !== "SUBMITTED" && row.response_status !== "SKIPPED") continue;
    const moodScore = isStaffMoodScore(row.mood_score) ? row.mood_score : null;
    items.push({
      id: row.id,
      checkinDate: row.checkin_date,
      responseStatus: row.response_status,
      moodScore,
      comment: row.comment,
      createdAt: row.created_at,
    });
  }

  return { status: "READY", items, timeZone };
}

export async function listStaffMoodInstitutionSummary(input?: {
  fromDate?: string;
  toDate?: string;
}): Promise<{
  status: StaffMoodSchemaStatus;
  days: StaffMoodAggregateDay[];
  timeZone: string;
  fromDate: string;
  toDate: string;
  message?: string;
}> {
  const session = await requireGlobalSuperAdmin();
  const { timeZone, checkinDate } = await resolveCivilContext(session);
  if (!isStaffMoodCheckinEnabled()) {
    return {
      status: "READY",
      days: [],
      timeZone,
      fromDate: input?.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(input.fromDate)
        ? input.fromDate
        : addCivilDays(checkinDate, -13),
      toDate: input?.toDate && /^\d{4}-\d{2}-\d{2}$/.test(input.toDate) ? input.toDate : checkinDate,
      message: "Staff mood check-in is disabled until authorized activation.",
    };
  }
  const toDate = input?.toDate && /^\d{4}-\d{2}-\d{2}$/.test(input.toDate) ? input.toDate : checkinDate;
  const requestedFrom =
    input?.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(input.fromDate)
      ? input.fromDate
      : addCivilDays(toDate, -13);
  // Defense in depth: never request aggregates outside the 30-day retention window.
  const fromDate = clampStaffMoodReportFromDate(requestedFrom, timeZone);

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("staff_mood_checkin_institution_summary", {
    p_from: fromDate,
    p_to: toDate,
  });

  if (error) {
    if (isStaffMoodRelationMissing(error)) {
      return {
        status: "SCHEMA_NOT_APPLIED",
        days: [],
        timeZone,
        fromDate,
        toDate,
        message:
          "Staff wellbeing schema is prepared but not applied. Aggregates unavailable until QA migration.",
      };
    }
    return {
      status: "ERROR",
      days: [],
      timeZone,
      fromDate,
      toDate,
      message: "Could not load staff wellbeing aggregates.",
    };
  }

  const days: StaffMoodAggregateDay[] = ((data ?? []) as Array<{
    checkin_date: string;
    submitted_count: number | string;
    skipped_count: number | string;
    mood_1_count: number | string;
    mood_2_count: number | string;
    mood_3_count: number | string;
    mood_4_count: number | string;
    mood_5_count: number | string;
    avg_mood: number | string | null;
  }>).map((row) => ({
    checkinDate: row.checkin_date,
    submittedCount: Number(row.submitted_count) || 0,
    skippedCount: Number(row.skipped_count) || 0,
    mood1Count: Number(row.mood_1_count) || 0,
    mood2Count: Number(row.mood_2_count) || 0,
    mood3Count: Number(row.mood_3_count) || 0,
    mood4Count: Number(row.mood_4_count) || 0,
    mood5Count: Number(row.mood_5_count) || 0,
    avgMood: row.avg_mood == null || row.avg_mood === "" ? null : Number(row.avg_mood),
  }));

  return { status: "READY", days, timeZone, fromDate, toDate };
}
