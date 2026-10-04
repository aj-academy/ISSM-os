import "server-only";

import { cache } from "react";
import { assertAssignmentHierarchy } from "@/lib/academic/hierarchy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assignmentInputSchema, endAssignmentSchema, zodFieldErrors } from "@/lib/validation/academic-mapping";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  assertCoordinatorAcademicScope,
  getFacultyAssignmentsFromSession,
  requireMappingManager,
} from "@/server/authz/academic-access";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  assertFacultySelectableForMapping,
  listFacultyMappingOptions,
} from "@/server/services/academic-mapping/faculty-selector";
import { loadPlacementRefs } from "@/server/services/academic-mapping/refs";
import type { FacultyAssignment, MappingListQuery } from "@/types/academic-mapping";
import { hasAnyRole } from "@/types/roles";

const OWN_ASSIGNMENT_LABEL_SELECT =
  "id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to, change_reason, created_at, updated_at, subjects(name, code), programmes(name, code), batches(name), semesters(name), sections(name)";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

export async function listFacultyAssignments(query: MappingListQuery) {
  requireConfigured();
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const from = (query.page - 1) * query.pageSize;
  let request = supabase
    .from("faculty_assignments")
    .select(
      "*, subjects(name, code), programmes(name, code), batches(name), semesters(name), sections(name)",
      { count: "exact" },
    )
    .eq("institution_id", session.user.institution_id)
    .order("updated_at", { ascending: false })
    .range(from, from + query.pageSize - 1);

  if (query.status !== "ALL") request = request.eq("status", query.status);
  if (query.programmeId) request = request.eq("programme_id", query.programmeId);
  if (query.batchId) request = request.eq("batch_id", query.batchId);
  if (query.semesterId) request = request.eq("semester_id", query.semesterId);
  if (query.sectionId) request = request.eq("section_id", query.sectionId);
  if (query.subjectId) request = request.eq("subject_id", query.subjectId);
  if (query.facultyProfileId) request = request.eq("faculty_profile_id", query.facultyProfileId);

  const { data, error, count } = await request;
  if (error) {
    logger.error("Assignment list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const faculty = await listFacultyMappingOptions();
  const labels = new Map(faculty.map((row) => [row.facultyProfileId, row]));
  return {
    items: (data ?? []).map((row) => {
      const option = labels.get(String(row.faculty_profile_id));
      return {
        ...row,
        faculty_label: option ? `${option.employeeId} — ${option.fullName}` : "Faculty",
      };
    }),
    total: count ?? 0,
  };
}

export async function listOwnFacultyAssignments() {
  requireConfigured();
  await requireActiveUser();
  return getFacultyAssignmentsFromSession();
}

/** Request-scoped memoization of the caller's labeled ACTIVE assignments. */
export const listOwnFacultyAssignmentsLabeled = cache(async () => {
  requireConfigured();
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: profile } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!profile) return [];
  const { data, error } = await supabase
    .from("faculty_assignments")
    .select(OWN_ASSIGNMENT_LABEL_SELECT)
    .eq("faculty_profile_id", profile.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");
  return data ?? [];
});

export async function createFacultyAssignment(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = assignmentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  await assertCoordinatorAcademicScope({
    programmeId: parsed.data.programmeId,
    batchId: parsed.data.batchId,
    semesterId: parsed.data.semesterId,
    sectionId: parsed.data.sectionId,
  });

  await assertFacultySelectableForMapping(parsed.data.facultyProfileId);

  const supabase = await createAuthenticatedServerClient();
  const refs = await loadPlacementRefs({
    ...parsed.data,
    subjectId: parsed.data.subjectId,
  });
  assertAssignmentHierarchy(institutionId, refs);

  const { data, error } = await supabase
    .from("faculty_assignments")
    .insert({
      institution_id: institutionId,
      faculty_profile_id: parsed.data.facultyProfileId,
      subject_id: parsed.data.subjectId,
      programme_id: parsed.data.programmeId,
      batch_id: parsed.data.batchId,
      semester_id: parsed.data.semesterId,
      section_id: parsed.data.sectionId,
      status: "ACTIVE",
      effective_from: parsed.data.effectiveFrom,
      change_reason: parsed.data.changeReason,
      created_by: session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "This exact active faculty assignment already exists.");
    }
    logger.error("Assignment create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "FACULTY_ASSIGNMENT_CREATED",
    entityType: "FACULTY_ASSIGNMENT",
    entityId: data.id,
    after: {
      faculty_profile_id: data.faculty_profile_id,
      subject_id: data.subject_id,
      programme_id: data.programme_id,
      section_id: data.section_id,
    },
    reason: parsed.data.changeReason,
  });
  return data as FacultyAssignment;
}

export async function endFacultyAssignment(input: unknown) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = endAssignmentSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("faculty_assignments")
    .select("*")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) {
    throw new AppError("NOT_FOUND", "Faculty assignment was not found.");
  }
  if (!hasAnyRole(session.roles, ["SUPER_ADMIN"])) {
    await assertCoordinatorAcademicScope({
      programmeId: before.programme_id,
      batchId: before.batch_id,
      semesterId: before.semester_id,
      sectionId: before.section_id,
    });
  }
  if (before.status === "ENDED") {
    return before as FacultyAssignment;
  }

  const { countFuturePublishedForAssignment } = await import(
    "@/server/services/timetable/entries"
  );
  const futureCount = await countFuturePublishedForAssignment(before.id, parsed.data.effectiveTo);
  if (futureCount > 0) {
    throw new AppError(
      "CONFLICT",
      "This faculty assignment has future published timetable entries. Resolve or archive those timetable entries before ending the assignment.",
    );
  }

  const { data, error } = await supabase
    .from("faculty_assignments")
    .update({
      status: "ENDED",
      effective_to: parsed.data.effectiveTo,
      change_reason: parsed.data.changeReason,
      ended_by: session.user.id,
    })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "FACULTY_ASSIGNMENT_ENDED",
    entityType: "FACULTY_ASSIGNMENT",
    entityId: parsed.data.id,
    before: { status: before.status },
    after: { status: "ENDED" },
    reason: parsed.data.changeReason,
  });
  return data as FacultyAssignment;
}
