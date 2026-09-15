import "server-only";

import { assertCanManageTimetable } from "@/lib/academic/authz";
import { AppError } from "@/lib/errors/app-error";
import { assertCoordinatorAcademicScope, requireMappingManager } from "@/server/authz/academic-access";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { hasAnyRole } from "@/types/roles";
import type { FacultyAssignment } from "@/types/academic-mapping";
import type { TimetableEntry } from "@/types/timetable";

export async function requireTimetableManager() {
  const session = await requireActiveUser();
  assertCanManageTimetable(session.roles);
  return session;
}

export async function assertAssignmentManageable(assignment: FacultyAssignment) {
  const session = await requireActiveUser();
  if (hasAnyRole(session.roles, ["SUPER_ADMIN"])) {
    return session;
  }
  await assertCoordinatorAcademicScope({
    programmeId: assignment.programme_id,
    batchId: assignment.batch_id,
    semesterId: assignment.semester_id,
    sectionId: assignment.section_id,
  });
  return session;
}

export async function loadTimetableEntry(id: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.from("timetable_entries").select("*").eq("id", id).maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Timetable entry was not found.");
  }
  return data as TimetableEntry;
}

export { requireMappingManager };
