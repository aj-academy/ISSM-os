import "server-only";

import { civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export async function getInstitutionTimezone(institutionId: string): Promise<string | null> {
  const supabase = await createAuthenticatedServerClient();
  const { data } = await supabase
    .from("institutions")
    .select("timezone")
    .eq("id", institutionId)
    .maybeSingle();
  const timezone = typeof data?.timezone === "string" ? data.timezone.trim() : "";
  return timezone.length > 0 ? timezone : null;
}

export async function institutionCivilToday(institutionId: string): Promise<string | null> {
  const timezone = await getInstitutionTimezone(institutionId);
  if (!timezone) {
    return null;
  }
  return civilTodayInTimeZone(timezone);
}
