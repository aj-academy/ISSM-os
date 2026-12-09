import "server-only";

import { cache } from "react";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type SessionCampusAccessRow = {
  campus_id: string;
  institution_id: string;
};

function parseEffectiveTimestamp(value: string | null | undefined): number | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/**
 * Mirrors SQL effective-window rules:
 * effective_from <= now() and (effective_to is null or effective_to > now()).
 */
export function isCampusMembershipCurrentlyEffective(
  row: { effective_from?: string | null; effective_to?: string | null },
  nowMs = Date.now(),
): boolean {
  const fromMs = parseEffectiveTimestamp(row.effective_from);
  if (fromMs !== null && (Number.isNaN(fromMs) || fromMs > nowMs)) {
    return false;
  }
  const toMs = parseEffectiveTimestamp(row.effective_to);
  if (toMs !== null && (Number.isNaN(toMs) || toMs <= nowMs)) {
    return false;
  }
  return true;
}

/**
 * Request-scoped ACTIVE campus-access rows for the authenticated user.
 * Loaded in parallel with identity during requireAuthenticatedUser so
 * resolveActorCampusId can reuse the same round trip (no second PostgREST hop).
 * Never shared across HTTP requests or users.
 */
export const loadActiveCampusAccessRowsForUser = cache(
  async (
    userId: string,
  ): Promise<{ rows: SessionCampusAccessRow[]; errorCode: string | null }> => {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("user_campus_access")
      .select("campus_id, institution_id, effective_from, effective_to")
      .eq("user_id", userId)
      .eq("status", "ACTIVE");
    if (error) {
      return { rows: [], errorCode: error.code ?? "unknown" };
    }
    const nowMs = Date.now();
    const rows = (
      (data ?? []) as Array<{
        campus_id?: unknown;
        institution_id?: unknown;
        effective_from?: string | null;
        effective_to?: string | null;
      }>
    )
      .filter((row) => isCampusMembershipCurrentlyEffective(row, nowMs))
      .map((row) => ({
        campus_id: String(row.campus_id ?? ""),
        institution_id: String(row.institution_id ?? ""),
      }))
      .filter((row) => row.campus_id && row.institution_id);
    return { rows, errorCode: null };
  },
);
