import "server-only";

import { cache } from "react";
import { civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  createServiceRoleClient,
  isServiceRoleConfigured,
} from "@/server/db/service-role-client";

/** Request-scoped only — never shared across users or requests. */
export const getInstitutionTimezone = cache(async (institutionId: string): Promise<string | null> => {
  // Prefer service role on Lead Desk / list paths — avoids an extra user-JWT round-trip.
  const supabase = isServiceRoleConfigured()
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();
  const { data } = await supabase
    .from("institutions")
    .select("timezone")
    .eq("id", institutionId)
    .maybeSingle();
  const timezone = typeof data?.timezone === "string" ? data.timezone.trim() : "";
  return timezone.length > 0 ? timezone : null;
});

export async function institutionCivilToday(institutionId: string): Promise<string | null> {
  const timezone = await getInstitutionTimezone(institutionId);
  if (!timezone) {
    return null;
  }
  return civilTodayInTimeZone(timezone);
}
