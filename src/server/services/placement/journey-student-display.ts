import "server-only";

import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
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

  const { data: identities } = await supabase
    .from("placement_student_identities")
    .select("id, student_profile_id")
    .eq("institution_id", institutionId)
    .in("id", identityIds);

  const profileIds = [
    ...new Set(
      (identities ?? [])
        .map((row) => (row.student_profile_id == null ? null : String(row.student_profile_id)))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  // Legacy academic-linked rows may still equal identity id == profile id.
  const directProfileIds = identityIds.filter((id) => !profileIds.includes(id));
  const allProfileIds = [...new Set([...profileIds, ...directProfileIds])];

  const profileById = new Map<
    string,
    { id: string; register_number: string | null; full_name: string | null; official_email: string | null; mobile: string | null }
  >();
  if (allProfileIds.length > 0) {
    const { data: profiles } = await supabase
      .from("student_profiles")
      .select("id, register_number, full_name, official_email, mobile")
      .eq("institution_id", institutionId)
      .in("id", allProfileIds);
    for (const row of profiles ?? []) {
      profileById.set(String(row.id), row);
    }
  }

  const { data: qualifications } = await supabase
    .from("placement_student_qualifications")
    .select("placement_identity_id, full_name, campus, specialization, updated_at")
    .eq("institution_id", institutionId)
    .in("placement_identity_id", identityIds)
    .order("updated_at", { ascending: false });

  const qualByIdentity = new Map<
    string,
    { full_name: string | null; campus: string | null; specialization: string | null }
  >();
  for (const row of qualifications ?? []) {
    const identityId = String(row.placement_identity_id ?? "");
    if (!identityId || qualByIdentity.has(identityId)) continue;
    qualByIdentity.set(identityId, {
      full_name: row.full_name == null ? null : String(row.full_name),
      campus: row.campus == null ? null : String(row.campus),
      specialization: row.specialization == null ? null : String(row.specialization),
    });
  }

  const identityById = new Map(
    (identities ?? []).map((row) => [String(row.id), row] as const),
  );

  for (const identityId of identityIds) {
    const identity = identityById.get(identityId);
    const profileId =
      identity?.student_profile_id == null ? null : String(identity.student_profile_id);
    const profile =
      (profileId ? profileById.get(profileId) : undefined) ??
      profileById.get(identityId);
    const qual = qualByIdentity.get(identityId);
    const name = String(profile?.full_name ?? qual?.full_name ?? "").trim();
    if (!profile && !qual) continue;
    map.set(identityId, {
      identityId,
      studentProfileId: profile ? String(profile.id) : profileId,
      name,
      campus: qual?.campus ?? null,
      specialization: qual?.specialization ?? null,
      email: profile?.official_email == null ? null : String(profile.official_email),
      mobile: profile?.mobile == null ? null : String(profile.mobile),
      registerNumber: String(profile?.register_number ?? "").trim(),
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
  const profileFilters = postgrestIlikeOr(["register_number", "full_name"], term);
  const { data: profiles } = profileFilters
    ? await supabase
        .from("student_profiles")
        .select("id")
        .eq("institution_id", institutionId)
        .or(profileFilters)
    : { data: [] };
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
