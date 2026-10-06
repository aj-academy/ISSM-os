import "server-only";

import type { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

export type PlacementJourneyStudentDisplay = {
  identityId: string;
  studentProfileId: string | null;
  name: string;
  campus: string | null;
  specialization: string | null;
  email: string | null;
  mobile: string | null;
  registerNumber: string;
};

function isMissingRpc(error: { code?: string; message?: string } | null) {
  if (!error) return false;
  const message = error.message ?? "";
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    message.includes("Could not find the function") ||
    message.includes("schema cache")
  );
}

function asDisplay(row: Record<string, unknown>): PlacementJourneyStudentDisplay {
  return {
    identityId: String(row.identityId ?? row.identity_id ?? ""),
    studentProfileId:
      row.studentProfileId == null && row.student_profile_id == null
        ? null
        : String(row.studentProfileId ?? row.student_profile_id),
    name: String(row.name ?? row.full_name ?? ""),
    campus: row.campus == null ? null : String(row.campus),
    specialization: row.specialization == null ? null : String(row.specialization),
    email: row.email == null ? null : String(row.email),
    mobile: row.mobile == null ? null : String(row.mobile),
    registerNumber: String(row.registerNumber ?? row.register_number ?? ""),
  };
}

async function displaysFromProfiles(
  supabase: Authed,
  institutionId: string,
  identityIds: string[],
): Promise<Map<string, PlacementJourneyStudentDisplay>> {
  const map = new Map<string, PlacementJourneyStudentDisplay>();
  if (identityIds.length === 0) return map;
  const { data, error } = await supabase
    .from("student_profiles")
    .select("id, register_number, full_name, official_email, mobile")
    .eq("institution_id", institutionId)
    .in("id", identityIds);
  if (error || !data) return map;
  for (const row of data) {
    const id = String(row.id);
    map.set(id, {
      identityId: id,
      studentProfileId: id,
      name: String(row.full_name ?? ""),
      campus: null,
      specialization: null,
      email: row.official_email == null ? null : String(row.official_email),
      mobile: row.mobile == null ? null : String(row.mobile),
      registerNumber: String(row.register_number ?? ""),
    });
  }
  return map;
}

/**
 * Resolve Placement journey display facts.
 * Identity id is the key. A student profile is optional. Qualification facts
 * fill the name when the identity has no academic profile.
 */
export async function loadPlacementJourneyStudentDisplays(
  supabase: Authed,
  institutionId: string,
  identityIds: string[],
): Promise<Map<string, PlacementJourneyStudentDisplay>> {
  const ids = [...new Set(identityIds.filter(Boolean))];
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.rpc("list_placement_journey_student_displays", {
    p_identity_ids: ids,
  });
  if (error && isMissingRpc(error)) {
    return displaysFromProfiles(supabase, institutionId, ids);
  }
  if (error || !Array.isArray(data)) {
    return displaysFromProfiles(supabase, institutionId, ids);
  }
  const map = new Map<string, PlacementJourneyStudentDisplay>();
  for (const row of data) {
    const display = asDisplay(row as Record<string, unknown>);
    if (display.identityId) map.set(display.identityId, display);
  }
  return map;
}

export function journeyProfileLabel(display: PlacementJourneyStudentDisplay | undefined) {
  if (!display) return null;
  return {
    register_number: display.registerNumber,
    full_name: display.name,
    campus: display.campus,
    specialization: display.specialization,
  };
}

export async function attachJourneyStudentProfiles<T extends { student_id: string }>(
  supabase: Authed,
  institutionId: string,
  rows: T[],
) {
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    institutionId,
    rows.map((row) => row.student_id),
  );
  return rows.map((row) => ({
    ...row,
    student_profiles: journeyProfileLabel(displays.get(row.student_id)),
    journey_student: displays.get(row.student_id) ?? null,
  }));
}

export async function journeyIdentityIdsMatchingSearch(
  supabase: Authed,
  institutionId: string,
  term: string,
): Promise<string[]> {
  const { data, error } = await supabase.rpc("search_placement_journey_identity_ids", {
    p_term: term,
  });
  if (!error && Array.isArray(data)) {
    return data.map((id) => String(id));
  }
  const { data: profiles } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("institution_id", institutionId)
    .or(`register_number.ilike.%${term}%,full_name.ilike.%${term}%`);
  return (profiles ?? []).map((row) => String(row.id));
}

/**
 * Logged-in academic profile → Placement journey identity.
 * Before the identity RPC exists, the profile id is the journey id.
 */
export async function currentPlacementJourneyIdentityId(
  supabase: Authed,
  profileId: string,
): Promise<string> {
  const { data, error } = await supabase.rpc("placement_current_student_identity_id");
  if (error || data == null || data === "") return profileId;
  return String(data);
}
