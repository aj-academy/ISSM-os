import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertCanViewPlacementRegistrations } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function mapCandidateError(error: { message?: string; code?: string } | null): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_CANDIDATE_DUPLICATE")) {
    throw new AppError("CONFLICT", "Already in the candidate pool.");
  }
  if (message.includes("PLACEMENT_CANDIDATE_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student was not found.");
  }
  if (message.includes("PLACEMENT_CANDIDATE_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot add candidates.");
  }
  if (message.includes("PLACEMENT_PARTICIPANT_NOT_INTERESTED")) {
    throw new AppError("CONFLICT", "Cannot add student\nStudent marked Not Interested.");
  }
  if (message.includes("PLACEMENT_PARTICIPANT_DUPLICATE")) {
    throw new AppError("CONFLICT", "Student is already participating.");
  }
  if (message.includes("PLACEMENT_PARTICIPANT_NOT_CANDIDATE")) {
    throw new AppError("VALIDATION_ERROR", "Student is not in the candidate pool.");
  }
  if (message.includes("PLACEMENT_PARTICIPANT_DRIVE_NOT_OPEN")) {
    throw new AppError("VALIDATION_ERROR", "Schedule and open the drive first.");
  }
  if (message.includes("PLACEMENT_PARTICIPANT_WINDOW_CLOSED")) {
    throw new AppError("VALIDATION_ERROR", "Registration is not open.");
  }
  if (message.includes("PLACEMENT_PARTICIPANT_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "You cannot add participants.");
  }
  throw new AppError("INTERNAL_ERROR");
}

export async function includePlacementCandidate(input: { driveId: string; studentId: string }) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("include_placement_candidate", {
    p_drive_id: input.driveId,
    p_student_id: input.studentId,
  });
  if (error) mapCandidateError(error);
  return data;
}

export async function addPlacementDriveParticipant(input: { driveId: string; studentId: string }) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("add_placement_drive_participant", {
    p_drive_id: input.driveId,
    p_student_id: input.studentId,
  });
  if (error) mapCandidateError(error);
  return data;
}

export type PlacementAcademicStudentHit = {
  student_id: string;
  register_number: string;
  full_name: string;
};

export type PlacementCandidatePoolStudent = {
  student_id: string;
  register_number: string;
  full_name: string;
  programme_name: string | null;
};

export async function listPlacementCandidatePool(driveId: string) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_placement_candidate_pool", {
    p_drive_id: driveId,
  });
  if (error) {
    logger.error("Placement candidate pool list failed", { code: error.code });
    return { available: false, students: [] as PlacementCandidatePoolStudent[] };
  }
  const rows = Array.isArray(data) ? data : [];
  return {
    available: true,
    students: rows as PlacementCandidatePoolStudent[],
  };
}

export async function searchPlacementAcademicStudents(query: string) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("search_placement_academic_students", {
    p_query: query,
  });
  if (error) {
    logger.error("Placement academic student search failed", { code: error.code });
    return [] as PlacementAcademicStudentHit[];
  }
  const rows = Array.isArray(data) ? data : [];
  return rows as PlacementAcademicStudentHit[];
}
