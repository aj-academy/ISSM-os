import "server-only";

import { isServiceRoleConfigured } from "@/lib/env/server";
import { createServiceRoleClient } from "@/server/db/service-role-client";

/**
 * Batch-resolve Faculty display names for already-RLS-authorized Teaching Materials.
 * Single batched query scoped strictly to institution_id + distinct faculty_profile_ids.
 * Zero N+1 queries and exposes only (id, full_name).
 */
export async function resolveTeachingMaterialFacultyNames(
  institutionId: string | null,
  facultyIds: string[],
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  if (facultyIds.length === 0 || !institutionId || !isServiceRoleConfigured()) {
    return result;
  }
  const service = createServiceRoleClient({ requestTimeoutMs: 6_000 });
  const { data, error } = await service
    .from("faculty_profiles")
    .select("id, full_name")
    .eq("institution_id", institutionId)
    .in("id", facultyIds)
    .limit(facultyIds.length);
  if (error) {
    return result;
  }
  for (const row of data ?? []) {
    result.set(String(row.id), String(row.full_name ?? "").trim() || null);
  }
  return result;
}
