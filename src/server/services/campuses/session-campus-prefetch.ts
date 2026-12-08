import "server-only";

import { cache } from "react";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type SessionCampusAccessRow = {
  campus_id: string;
  institution_id: string;
};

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
      .select("campus_id, institution_id")
      .eq("user_id", userId)
      .eq("status", "ACTIVE");
    if (error) {
      return { rows: [], errorCode: error.code ?? "unknown" };
    }
    const rows = ((data ?? []) as Array<{ campus_id?: unknown; institution_id?: unknown }>)
      .map((row) => ({
        campus_id: String(row.campus_id ?? ""),
        institution_id: String(row.institution_id ?? ""),
      }))
      .filter((row) => row.campus_id && row.institution_id);
    return { rows, errorCode: null };
  },
);
