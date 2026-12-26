import "server-only";

import { cache } from "react";
import {
  ATTENDANCE_THRESHOLD_SETTING_KEY,
  DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
  normalizeThresholdPercent,
} from "@/lib/attendance/policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

const loadAttendanceThresholdPercent = cache(async (institutionId: string): Promise<number> => {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("app_settings")
    .select("value")
    .eq("institution_id", institutionId)
    .eq("key", ATTENDANCE_THRESHOLD_SETTING_KEY)
    .maybeSingle();
  if (error) {
    logger.error("Attendance threshold load failed", { code: error.code });
    return DEFAULT_ATTENDANCE_THRESHOLD_PERCENT;
  }
  const raw = data?.value;
  if (raw && typeof raw === "object" && "percent" in (raw as Record<string, unknown>)) {
    return normalizeThresholdPercent((raw as { percent: unknown }).percent);
  }
  return normalizeThresholdPercent(raw);
});

/** Reads institution threshold from app_settings; falls back to 75. Request-scoped memoization. */
export async function getAttendanceThresholdPercent(institutionId?: string): Promise<number> {
  requireConfigured();
  const session = await requireActiveUser();
  const id = institutionId ?? session.user.institution_id;
  return loadAttendanceThresholdPercent(id);
}
