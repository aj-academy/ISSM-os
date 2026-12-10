import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireMappingManager } from "@/server/authz/academic-access";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { FacultyMappingOption } from "@/types/dashboard";

export async function listFacultyMappingOptions(
  campusIdOverride?: string | null,
): Promise<FacultyMappingOption[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  await requireMappingManager();
  const campusId = campusIdOverride?.trim() || (await resolveActorCampusId());
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_faculty_mapping_options", {
    p_campus_id: campusId,
  });
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Faculty options could not be loaded.");
  }
  return ((data ?? []) as Array<{
    faculty_profile_id: string;
    employee_id: string;
    full_name: string;
    department: string | null;
    designation: string | null;
    status: string;
  }>).map((row) => ({
    facultyProfileId: row.faculty_profile_id,
    employeeId: row.employee_id,
    fullName: row.full_name,
    department: row.department,
    designation: row.designation,
    status: "ACTIVE",
  }));
}

export async function assertFacultySelectableForMapping(
  facultyProfileId: string,
  campusIdOverride?: string | null,
) {
  const campusId = campusIdOverride?.trim() || (await resolveActorCampusId());
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("faculty_is_selectable_for_mapping", {
    p_faculty_profile_id: facultyProfileId,
    p_campus_id: campusId,
  });
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Faculty options could not be loaded.");
  }
  if (!data) {
    throw new AppError(
      "CONFLICT",
      "That faculty member cannot receive a new assignment on this campus.",
    );
  }
}
