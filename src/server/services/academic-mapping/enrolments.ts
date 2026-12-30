import "server-only";

import { sameAcademicPlacement } from "@/lib/academic/scope";
import { assertEnrolmentHierarchy } from "@/lib/academic/hierarchy";
import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { runBoundedPool } from "@/lib/imports/bounded-pool";
import { logger } from "@/lib/logger/logger";
import { enrolmentInputSchema, progressInputSchema, zodFieldErrors } from "@/lib/validation/academic-mapping";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  assertCoordinatorAcademicScope,
  getActiveStudentEnrolment,
  isAcademicAdminSession,
  requireMappingManager,
} from "@/server/authz/academic-access";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { ensureVerifiedTestScopeMemberships } from "@/server/identity/ensure-test-scope-membership";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { loadPlacementRefs } from "@/server/services/academic-mapping/refs";
import type { StudentAcademicEnrolment } from "@/types/academic-mapping";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export async function listStudentEnrolments(studentProfileId: string) {
  requireConfigured();
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select(
      "*, programmes(name, code), batches(name), semesters(name, sequence_no), sections(name), specializations(name), admission_awarding_universities(name, code)",
    )
    .eq("student_profile_id", studentProfileId)
    .eq("institution_id", session.user.institution_id)
    .order("effective_from", { ascending: false });
  if (error) {
    logger.error("Enrolment list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data ?? [];
}

export async function listScopedEnrolments() {
  requireConfigured();
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  let campusId: string | null = null;
  try {
    campusId = await resolveActorCampusIdForSession(session);
  } catch {
    campusId = null;
  }
  let query = supabase
    .from("student_academic_enrolments")
    .select(
      campusId
        ? "*, student_profiles(register_number, full_name), programmes(name, code), batches(name), semesters(name), sections!inner(name, campus_id), admission_awarding_universities(name, code)"
        : "*, student_profiles(register_number, full_name), programmes(name, code), batches(name), semesters(name), sections(name), admission_awarding_universities(name, code)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (campusId) {
    query = query.eq("sections.campus_id", campusId);
  }
  const { data, error } = await query;
  if (error) {
    logger.error("Scoped enrolment list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data ?? [];
}

export async function listOwnStudentEnrolments() {
  requireConfigured();
  const { requireActiveUser } = await import("@/server/authz/require-user");
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: profile } = await supabase
    .from("student_profiles")
    .select("id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!profile) {
    return [];
  }
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select(
      "*, programmes(name, code), batches(name), semesters(name, sequence_no), sections(name), specializations(name), admission_awarding_universities(name, code)",
    )
    .eq("student_profile_id", profile.id)
    .order("effective_from", { ascending: false });
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return data ?? [];
}

export async function createInitialEnrolment(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = enrolmentInputSchema.safeParse(input);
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

  const supabase = await createAuthenticatedServerClient();
  const { data: student } = await supabase
    .from("student_profiles")
    .select("id, institution_id, status")
    .eq("id", parsed.data.studentProfileId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!student) {
    throw new AppError("NOT_FOUND", "Student profile was not found.");
  }
  if (student.status !== "ACTIVE") {
    throw new AppError("CONFLICT", "An inactive student cannot receive a new active enrolment.");
  }

  const existing = await getActiveStudentEnrolment(student.id);
  if (existing) {
    throw new AppError("CONFLICT", "This student already has an active academic enrolment.");
  }

  const refs = await loadPlacementRefs(parsed.data);
  assertEnrolmentHierarchy(institutionId, refs);
  const specializationRequired = specializationAppliesForSemesterSequence(refs.semester?.sequence_no);
  if (specializationRequired && !parsed.data.specializationId) {
    throw new AppError("VALIDATION_ERROR", "Specialization is required from Semester 3 onward.", {
      fieldErrors: { specializationId: "Select a specialization." },
    });
  }
  const specializationId = specializationRequired ? parsed.data.specializationId : null;

  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .insert({
      institution_id: institutionId,
      student_profile_id: parsed.data.studentProfileId,
      programme_id: parsed.data.programmeId,
      batch_id: parsed.data.batchId,
      semester_id: parsed.data.semesterId,
      section_id: parsed.data.sectionId,
      specialization_id: specializationId,
      status: "ACTIVE",
      effective_from: parsed.data.effectiveFrom,
      change_reason: parsed.data.changeReason,
      created_by: session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "This student already has an active academic enrolment.");
    }
    logger.error("Enrolment create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "ENROLMENT_CREATED",
    entityType: "STUDENT_ACADEMIC_ENROLMENT",
    entityId: data.id,
    after: {
      student_profile_id: data.student_profile_id,
      programme_id: data.programme_id,
      batch_id: data.batch_id,
      semester_id: data.semester_id,
      section_id: data.section_id,
    },
    reason: parsed.data.changeReason,
  });

  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "STUDENT_ENROLLED",
      sourceEntityId: String(data.id),
    });
  } catch {
    // Notification failures must not roll back enrolment creation.
  }

  const { data: classTeacher } = await supabase
    .from("section_class_teacher_assignments")
    .select("faculty_user_id")
    .eq("section_id", data.section_id)
    .eq("status", "ACTIVE")
    .maybeSingle();
  await ensureVerifiedTestScopeMemberships({
    scopeIds: [(data as { scope_id?: string | null }).scope_id ?? null],
    userIds: [classTeacher?.faculty_user_id ?? null],
  });

  return data as StudentAcademicEnrolment;
}

const ENROLMENT_SIDE_EFFECT_CONCURRENCY = 5;

/**
 * Bulk import: places several new students with one authorized insert.
 *
 * Applies the same rules as `createInitialEnrolment` to every student and is all or
 * nothing, so a caller that needs to know which student is at fault falls back to
 * `createInitialEnrolment` one by one. RLS still authorizes each inserted row.
 */
export async function createInitialEnrolmentsBatch(
  /** Academics Admin session already authorized in this request. */
  session: SessionUser,
  inputs: unknown[],
): Promise<void> {
  requireConfigured();
  if (!isAcademicAdminSession(session)) throw new AppError("FORBIDDEN");
  if (inputs.length === 0) return;
  const parsed = inputs.map((input) => {
    const result = enrolmentInputSchema.safeParse(input);
    if (!result.success) {
      throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
        fieldErrors: zodFieldErrors(result.error),
      });
    }
    return result.data;
  });
  const institutionId = resolveInstitutionId(session.user.institution_id);
  const studentIds = [...new Set(parsed.map((row) => row.studentProfileId))];
  if (studentIds.length !== parsed.length) {
    throw new AppError("CONFLICT", "A student can have only one active academic enrolment.");
  }

  const supabase = await createAuthenticatedServerClient();
  const [students, active] = await Promise.all([
    supabase
      .from("student_profiles")
      .select("id, status")
      .eq("institution_id", institutionId)
      .in("id", studentIds),
    supabase
      .from("student_academic_enrolments")
      .select("student_profile_id")
      .eq("status", "ACTIVE")
      .in("student_profile_id", studentIds),
  ]);
  if (students.error || active.error) throw new AppError("INTERNAL_ERROR");
  if ((students.data ?? []).length !== studentIds.length) {
    throw new AppError("NOT_FOUND", "Student profile was not found.");
  }
  if ((students.data ?? []).some((student) => student.status !== "ACTIVE")) {
    throw new AppError("CONFLICT", "An inactive student cannot receive a new active enrolment.");
  }
  if ((active.data ?? []).length > 0) {
    throw new AppError("CONFLICT", "This student already has an active academic enrolment.");
  }

  // Most rows of a file share a class, so each distinct placement is checked once.
  const specializationIds = new Map<string, string | null>();
  const placementKey = (row: (typeof parsed)[number]) =>
    [row.programmeId, row.batchId, row.semesterId, row.sectionId, row.specializationId ?? ""].join("|");
  for (const row of parsed) {
    const key = placementKey(row);
    if (specializationIds.has(key)) continue;
    const refs = await loadPlacementRefs(row);
    assertEnrolmentHierarchy(institutionId, refs);
    const required = specializationAppliesForSemesterSequence(refs.semester?.sequence_no);
    if (required && !row.specializationId) {
      throw new AppError("VALIDATION_ERROR", "Specialization is required from Semester 3 onward.");
    }
    specializationIds.set(key, required ? row.specializationId : null);
  }

  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .insert(
      parsed.map((row) => ({
        institution_id: institutionId,
        student_profile_id: row.studentProfileId,
        programme_id: row.programmeId,
        batch_id: row.batchId,
        semester_id: row.semesterId,
        section_id: row.sectionId,
        specialization_id: specializationIds.get(placementKey(row)) ?? null,
        status: "ACTIVE",
        effective_from: row.effectiveFrom,
        change_reason: row.changeReason,
        created_by: session.user.id,
      })),
    )
    .select("*");
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "This student already has an active academic enrolment.");
    }
    logger.error("Bulk enrolment create failed", { code: error.code, rows: parsed.length });
    throw new AppError("INTERNAL_ERROR");
  }

  const created = (data ?? []) as StudentAcademicEnrolment[];
  const { maybeNotifyAcademicUsers } = await import(
    "@/server/services/notifications/academics-notify"
  );
  await runBoundedPool(created, ENROLMENT_SIDE_EFFECT_CONCURRENCY, async (row) => {
    await writeAuditLog({
      institutionId,
      actorUserId: session.user.id,
      actorRole: session.roles.includes("SUPER_ADMIN")
        ? "SUPER_ADMIN"
        : (session.roles[0] ?? "MODULE_ADMIN"),
      action: "ENROLMENT_CREATED",
      entityType: "STUDENT_ACADEMIC_ENROLMENT",
      entityId: row.id,
      after: {
        student_profile_id: row.student_profile_id,
        programme_id: row.programme_id,
        batch_id: row.batch_id,
        semester_id: row.semester_id,
        section_id: row.section_id,
      },
      reason: row.change_reason ?? undefined,
    });
    try {
      await maybeNotifyAcademicUsers({ eventKey: "STUDENT_ENROLLED", sourceEntityId: String(row.id) });
    } catch {
      // Notification failures must not roll back enrolment creation.
    }
  });

  const { data: classTeachers } = await supabase
    .from("section_class_teacher_assignments")
    .select("faculty_user_id")
    .in("section_id", [...new Set(created.map((row) => row.section_id))])
    .eq("status", "ACTIVE");
  const scopeIds = created.map((row) => (row as { scope_id?: string | null }).scope_id ?? null);
  for (const teacher of classTeachers ?? []) {
    await ensureVerifiedTestScopeMemberships({
      scopeIds: [...new Set(scopeIds)],
      userIds: [teacher.faculty_user_id ?? null],
    });
  }
}

export async function progressStudentEnrolment(input: unknown) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = progressInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  await assertCoordinatorAcademicScope({
    programmeId: parsed.data.programmeId,
    batchId: parsed.data.batchId,
    semesterId: parsed.data.semesterId,
    sectionId: parsed.data.sectionId,
  });

  const supabase = await createAuthenticatedServerClient();
  const { data: student } = await supabase
    .from("student_profiles")
    .select("id, institution_id, status")
    .eq("id", parsed.data.studentProfileId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!student) {
    throw new AppError("NOT_FOUND", "Student profile was not found.");
  }
  if (student.status !== "ACTIVE") {
    throw new AppError("CONFLICT", "An inactive student cannot receive a new active enrolment.");
  }

  const current = await getActiveStudentEnrolment(student.id);
  if (!current) {
    throw new AppError("NOT_FOUND", "This student has no active academic enrolment.");
  }
  await assertCoordinatorAcademicScope({
    programmeId: current.programme_id,
    batchId: current.batch_id,
    semesterId: current.semester_id,
    sectionId: current.section_id,
  });
  if (
    sameAcademicPlacement(
      {
        programmeId: current.programme_id,
        batchId: current.batch_id,
        semesterId: current.semester_id,
        sectionId: current.section_id,
        specializationId: current.specialization_id,
      },
      {
        programmeId: parsed.data.programmeId,
        batchId: parsed.data.batchId,
        semesterId: parsed.data.semesterId,
        sectionId: parsed.data.sectionId,
        specializationId: parsed.data.specializationId,
      },
    )
  ) {
    throw new AppError("VALIDATION_ERROR", "The new placement is the same as the current enrolment.");
  }

  const refs = await loadPlacementRefs(parsed.data);
  assertEnrolmentHierarchy(session.user.institution_id, refs);
  const specializationRequired = specializationAppliesForSemesterSequence(refs.semester?.sequence_no);
  if (specializationRequired && !parsed.data.specializationId) {
    throw new AppError("VALIDATION_ERROR", "Specialization is required from Semester 3 onward.", {
      fieldErrors: { specializationId: "Select a specialization." },
    });
  }
  const specializationId = specializationRequired ? parsed.data.specializationId : null;

  const { data: newId, error } = await supabase.rpc("progress_student_enrolment", {
    p_student_profile_id: parsed.data.studentProfileId,
    p_programme_id: parsed.data.programmeId,
    p_batch_id: parsed.data.batchId,
    p_semester_id: parsed.data.semesterId,
    p_section_id: parsed.data.sectionId,
    p_specialization_id: specializationId,
    p_effective_from: parsed.data.effectiveFrom,
    p_change_reason: parsed.data.changeReason,
  });
  if (error) {
    if (error.message?.includes("PROGRESSION_NO_OP")) {
      throw new AppError("VALIDATION_ERROR", "The new placement is the same as the current enrolment.");
    }
    if (error.message?.includes("NO_ACTIVE_ENROLMENT")) {
      throw new AppError("NOT_FOUND", "This student has no active academic enrolment.");
    }
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "This student already has an active academic enrolment.");
    }
    logger.error("Progression failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "STUDENT_PROGRESSED",
    entityType: "STUDENT_ACADEMIC_ENROLMENT",
    entityId: String(newId),
    before: {
      enrolment_id: current.id,
      programme_id: current.programme_id,
      batch_id: current.batch_id,
      semester_id: current.semester_id,
      section_id: current.section_id,
    },
    after: {
      enrolment_id: newId,
      programme_id: parsed.data.programmeId,
      batch_id: parsed.data.batchId,
      semester_id: parsed.data.semesterId,
      section_id: parsed.data.sectionId,
    },
    reason: parsed.data.changeReason,
  });
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "STUDENT_ENROLLED",
      sourceEntityId: String(newId),
    });
  } catch {
    // Notification failures must not roll back student progression.
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "ENROLMENT_CLOSED",
    entityType: "STUDENT_ACADEMIC_ENROLMENT",
    entityId: current.id,
    after: { status: "CLOSED" },
    reason: parsed.data.changeReason,
  });
  return { previousId: current.id, nextId: String(newId) };
}
