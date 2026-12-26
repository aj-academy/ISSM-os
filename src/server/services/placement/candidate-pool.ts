import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertCanViewPlacementRegistrations } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  loadCampusScopedIdentityIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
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
  if (message.includes("PLACEMENT_PARTICIPANT_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Student was not found.");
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

async function canonicalCandidateStudentId(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  studentId: string,
) {
  const byIdentityId = await supabase
    .from("placement_student_identities")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("id", studentId)
    .maybeSingle();
  if (!byIdentityId.error && byIdentityId.data?.id) return String(byIdentityId.data.id);
  const byProfile = await supabase
    .from("placement_student_identities")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("student_profile_id", studentId)
    .maybeSingle();
  if (!byProfile.error && byProfile.data?.id) return String(byProfile.data.id);

  const profile = await supabase
    .from("student_profiles")
    .select("id")
    .eq("id", studentId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (profile.data?.id) return String(profile.data.id);

  const qualification = await supabase
    .from("placement_student_qualifications")
    .select("placement_identity_id, student_id")
    .eq("id", studentId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (qualification.error) {
    const linked = await supabase
      .from("placement_student_qualifications")
      .select("student_id")
      .eq("id", studentId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (linked.data?.student_id) return String(linked.data.student_id);
    return studentId;
  }
  const identityId = qualification.data?.placement_identity_id;
  if (identityId) return String(identityId);
  if (qualification.data?.student_id) return String(qualification.data.student_id);
  return studentId;
}

export async function includePlacementCandidate(input: { driveId: string; studentId: string }) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const studentId = await canonicalCandidateStudentId(
    supabase,
    session.user.institution_id,
    input.studentId,
  );
  const { data, error } = await supabase.rpc("include_placement_candidate", {
    p_drive_id: input.driveId,
    p_student_id: studentId,
  });
  if (error) mapCandidateError(error);
  return data;
}

export async function addPlacementDriveParticipant(input: { driveId: string; studentId: string }) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const studentId = await canonicalCandidateStudentId(
    supabase,
    session.user.institution_id,
    input.studentId,
  );
  const { data, error } = await supabase.rpc("add_placement_drive_participant", {
    p_drive_id: input.driveId,
    p_student_id: studentId,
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

export async function listCandidateEntryMarks(driveId: string) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const { data: generation, error: generationError } = await supabase
    .from("placement_eligibility_generations")
    .select("rule_version")
    .eq("drive_id", driveId)
    .eq("institution_id", institutionId)
    .order("rule_version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (generationError) {
    logger.error("Placement candidate entry marks failed", { code: generationError.code });
    return { eligibleIds: [] as string[], manualIds: [] as string[] };
  }
  const version = generation?.rule_version;
  const [eligible, manual] = await Promise.all([
    version == null
      ? Promise.resolve({ data: [] as { student_id: string }[], error: null })
      : supabase
          .from("placement_eligibility_snapshots")
          .select("student_id")
          .eq("drive_id", driveId)
          .eq("institution_id", institutionId)
          .eq("rule_version", version)
          .eq("eligible", true)
          .limit(5000),
    supabase
      .from("placement_candidate_inclusions")
      .select("student_id")
      .eq("drive_id", driveId)
      .eq("institution_id", institutionId)
      .limit(5000),
  ]);
  if (eligible.error || manual.error) {
    logger.error("Placement candidate entry marks failed");
    return { eligibleIds: [] as string[], manualIds: [] as string[] };
  }
  const { campusId, campusCode } = await resolvePlacementSelectedCampusContext(session, {
    requireCode: true,
    supabase,
  });
  const allowedIds =
    campusId && campusCode
      ? await loadCampusScopedIdentityIds(
          supabase,
          institutionId,
          { campusId, campusCode },
          driveId,
        )
      : null;
  return {
    eligibleIds: (eligible.data ?? [])
      .map((row) => row.student_id)
      .filter((id) => !allowedIds || allowedIds.has(id)),
    manualIds: (manual.data ?? [])
      .map((row) => row.student_id)
      .filter((id) => !allowedIds || allowedIds.has(id)),
  };
}

export async function listPlacementCandidatePool(driveId: string) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase.rpc("list_placement_candidate_pool", {
      p_drive_id: driveId,
    }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Placement candidate pool list failed", { code: error.code });
    return { available: false, students: [] as PlacementCandidatePoolStudent[] };
  }
  const rows = (Array.isArray(data) ? data : []) as PlacementCandidatePoolStudent[];
  if (!campusId || !campusCode || rows.length === 0) {
    return { available: true, students: rows };
  }
  const allowedIds = await loadCampusScopedIdentityIds(
    supabase,
    session.user.institution_id,
    { campusId, campusCode },
    driveId,
  );
  return {
    available: true,
    students: rows.filter((row) => allowedIds.has(String(row.student_id))),
  };
}

export async function searchPlacementAcademicStudents(query: string) {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementRegistrations(session.roles);
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, { campusId, campusCode }] = await Promise.all([
    supabase.rpc("search_placement_academic_students", {
      p_query: query,
    }),
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
  ]);
  if (error) {
    logger.error("Placement academic student search failed", { code: error.code });
    return [] as PlacementAcademicStudentHit[];
  }
  const rows = (Array.isArray(data) ? data : []) as PlacementAcademicStudentHit[];
  if (!campusId || !campusCode || rows.length === 0) {
    return rows;
  }
  const allowedIds = await loadCampusScopedIdentityIds(supabase, session.user.institution_id, {
    campusId,
    campusCode,
  });
  return rows.filter((row) => allowedIds.has(String(row.student_id)));
}
