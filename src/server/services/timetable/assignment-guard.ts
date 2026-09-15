import "server-only";

import { assertAssignmentHierarchy } from "@/lib/academic/hierarchy";
import { AppError } from "@/lib/errors/app-error";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadPlacementRefs } from "@/server/services/academic-mapping/refs";
import type { FacultyAssignment } from "@/types/academic-mapping";

export async function loadAssignableFacultyAssignment(assignmentId: string, institutionId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data: assignment, error } = await supabase
    .from("faculty_assignments")
    .select("*")
    .eq("id", assignmentId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!assignment) {
    throw new AppError("NOT_FOUND", "Faculty assignment was not found.");
  }
  return assignment as FacultyAssignment;
}

export async function assertAssignmentReadyForTimetable(
  assignment: FacultyAssignment,
  institutionId: string,
  options?: { requireActiveFaculty?: boolean },
) {
  if (assignment.institution_id !== institutionId) {
    throw new AppError("FORBIDDEN", "You cannot act on another institution.");
  }
  if (assignment.status !== "ACTIVE") {
    throw new AppError("CONFLICT", "Cannot create timetable from an ended faculty assignment.");
  }

  if (options?.requireActiveFaculty ?? true) {
    const supabase = await createAuthenticatedServerClient();
    const { data: facultyActive, error } = await supabase.rpc("timetable_faculty_is_active_for_assignment", {
      p_faculty_assignment_id: assignment.id,
    });
    if (error) {
      throw new AppError("INTERNAL_ERROR");
    }
    if (!facultyActive) {
      throw new AppError("CONFLICT", "Cannot publish timetable for inactive faculty.");
    }
  }

  const refs = await loadPlacementRefs({
    programmeId: assignment.programme_id,
    batchId: assignment.batch_id,
    semesterId: assignment.semester_id,
    sectionId: assignment.section_id,
    subjectId: assignment.subject_id,
  });
  assertAssignmentHierarchy(institutionId, refs);
  return assignment;
}
