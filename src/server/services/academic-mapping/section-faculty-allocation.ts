import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireMappingManager } from "@/server/authz/academic-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  createFacultyAssignment,
  endFacultyAssignment,
} from "@/server/services/academic-mapping/assignments";
import {
  assignSectionClassTeacher,
  listCampusAcademicsFaculty,
} from "@/server/services/academic-mapping/campus-setup";
import {
  assertFacultySelectableForMapping,
  listFacultyMappingOptions,
} from "@/server/services/academic-mapping/faculty-selector";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import type { ClassTeacherSnapshot } from "@/types/academic-campus-setup";
import type {
  SectionFacultyAllocationContext,
  SectionSubjectFacultyRow,
} from "@/types/section-faculty-allocation";

export type { SectionFacultyAllocationContext, SectionSubjectFacultyRow };

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function civilTodayKolkata(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * ACTIVE class teacher only — no section student roster.
 * Allocation UI must not pay a full section student roster load (57014 risk under load).
 */
async function loadActiveClassTeacher(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  sectionId: string,
): Promise<ClassTeacherSnapshot | null> {
  const { data, error } = await supabase
    .from("section_class_teacher_assignments")
    .select("id, faculty_user_id, effective_from, effective_to, status")
    .eq("section_id", sectionId)
    .eq("status", "ACTIVE")
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("Section faculty allocation class-teacher load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Class teacher could not be loaded.");
  }
  if (!data) return null;
  const { data: userRow } = await supabase
    .from("users")
    .select("id, full_name")
    .eq("id", data.faculty_user_id)
    .maybeSingle();
  return {
    assignmentId: String(data.id),
    facultyUserId: String(data.faculty_user_id),
    facultyName: String(userRow?.full_name ?? "Faculty"),
    effectiveFrom: String(data.effective_from),
    effectiveTo: data.effective_to ? String(data.effective_to) : null,
    status: "ACTIVE",
  };
}

export async function loadSectionFacultyAllocation(input: {
  sectionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
}): Promise<SectionFacultyAllocationContext> {
  requireConfigured();
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveActorCampusIdForSession(session);

  const { data: section, error: sectionError } = await supabase
    .from("sections")
    .select("id, name, campus_id, batch_id, semester_id")
    .eq("id", input.sectionId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (sectionError) {
    logger.error("Section faculty allocation section load failed", { code: sectionError.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!section || section.campus_id !== campusId) {
    throw new AppError("FORBIDDEN", "That section belongs to another campus.");
  }

  const [classTeacher, classTeacherOptions, subjectFacultyOptions, subjectsRes, assignmentsRes] =
    await Promise.all([
      loadActiveClassTeacher(supabase, input.sectionId),
      listCampusAcademicsFaculty(),
      listFacultyMappingOptions(campusId),
      supabase
        .from("subjects")
        .select("id, code, name, programme_id, semester_id, status")
        .eq("institution_id", session.user.institution_id)
        .eq("programme_id", input.programmeId)
        .eq("semester_id", input.semesterId)
        .eq("status", "ACTIVE")
        .order("code")
        .limit(200),
      // Flat assignment rows — avoid nested faculty_profiles embed under RLS (57014 risk).
      supabase
        .from("faculty_assignments")
        .select("id, subject_id, faculty_profile_id, status")
        .eq("institution_id", session.user.institution_id)
        .eq("section_id", input.sectionId)
        .eq("programme_id", input.programmeId)
        .eq("batch_id", input.batchId)
        .eq("semester_id", input.semesterId)
        .eq("status", "ACTIVE")
        .limit(200),
    ]);

  if (subjectsRes.error) {
    logger.error("Section faculty subjects load failed", { code: subjectsRes.error.code });
    throw new AppError("INTERNAL_ERROR", "Subjects could not be loaded.");
  }
  if (assignmentsRes.error) {
    logger.error("Section faculty assignments load failed", { code: assignmentsRes.error.code });
    throw new AppError("INTERNAL_ERROR", "Faculty assignments could not be loaded.");
  }

  const facultyProfileIds = [
    ...new Set(
      (assignmentsRes.data ?? [])
        .map((row) => String(row.faculty_profile_id ?? ""))
        .filter(Boolean),
    ),
  ];
  const profilesRes =
    facultyProfileIds.length > 0
      ? await supabase
          .from("faculty_profiles")
          .select("id, full_name, employee_id")
          .in("id", facultyProfileIds)
          .limit(100)
      : { data: [] as Array<{ id: string; full_name?: string; employee_id?: string | null }>, error: null };

  const profileById = new Map(
    (profilesRes.data ?? []).map((row) => [
      String(row.id),
      {
        name: row.full_name ? String(row.full_name) : null,
        employeeId: row.employee_id ? String(row.employee_id) : null,
      },
    ]),
  );

  const assignmentBySubject = new Map<
    string,
    {
      assignmentId: string;
      facultyProfileId: string;
      facultyName: string | null;
      facultyEmployeeId: string | null;
    }
  >();
  for (const raw of assignmentsRes.data ?? []) {
    const row = raw as Record<string, unknown>;
    const subjectId = String(row.subject_id ?? "");
    if (!subjectId || assignmentBySubject.has(subjectId)) continue;
    const facultyProfileId = String(row.faculty_profile_id ?? "");
    const profile = profileById.get(facultyProfileId);
    assignmentBySubject.set(subjectId, {
      assignmentId: String(row.id),
      facultyProfileId,
      facultyName: profile?.name ?? null,
      facultyEmployeeId: profile?.employeeId ?? null,
    });
  }

  return {
    sectionId: input.sectionId,
    sectionName: String(section.name ?? "Section"),
    programmeId: input.programmeId,
    batchId: input.batchId,
    semesterId: input.semesterId,
    classTeacher,
    subjects: (subjectsRes.data ?? []).map((row) => {
      const current = assignmentBySubject.get(String(row.id));
      return {
        subjectId: String(row.id),
        code: String(row.code ?? ""),
        name: String(row.name ?? ""),
        assignmentId: current?.assignmentId ?? null,
        facultyProfileId: current?.facultyProfileId ?? null,
        facultyName: current?.facultyName ?? null,
        facultyEmployeeId: current?.facultyEmployeeId ?? null,
      };
    }),
    classTeacherOptions,
    subjectFacultyOptions,
  };
}

/**
 * Assign or reassign subject faculty for a section (canonical faculty_assignments).
 * Ends the prior ACTIVE row when the faculty changes, preserving history.
 * Does not reload the full allocation UI context (avoids roster/option stampede on save).
 */
export async function upsertSectionSubjectFaculty(input: {
  sectionId: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  subjectId: string;
  facultyProfileId: string;
  changeReason?: string | null;
}) {
  requireConfigured();
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveActorCampusIdForSession(session);

  const { data: section, error: sectionError } = await supabase
    .from("sections")
    .select("id, campus_id")
    .eq("id", input.sectionId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (sectionError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!section || section.campus_id !== campusId) {
    throw new AppError("FORBIDDEN", "That section belongs to another campus.");
  }

  const { data: subject, error: subjectError } = await supabase
    .from("subjects")
    .select("id, status")
    .eq("id", input.subjectId)
    .eq("institution_id", session.user.institution_id)
    .eq("programme_id", input.programmeId)
    .eq("semester_id", input.semesterId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (subjectError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!subject) {
    throw new AppError("VALIDATION_ERROR", "That subject is not eligible for this programme and semester.");
  }

  await assertFacultySelectableForMapping(input.facultyProfileId, campusId);

  const { data: currentRows, error: currentError } = await supabase
    .from("faculty_assignments")
    .select("id, faculty_profile_id, status")
    .eq("institution_id", session.user.institution_id)
    .eq("section_id", input.sectionId)
    .eq("programme_id", input.programmeId)
    .eq("batch_id", input.batchId)
    .eq("semester_id", input.semesterId)
    .eq("subject_id", input.subjectId)
    .eq("status", "ACTIVE")
    .limit(5);
  if (currentError) {
    throw new AppError("INTERNAL_ERROR", "Faculty assignments could not be loaded.");
  }
  const current = (currentRows ?? [])[0] ?? null;
  if (current && String(current.faculty_profile_id) === input.facultyProfileId) {
    return { assignmentId: String(current.id), changed: false as const };
  }

  const today = civilTodayKolkata();
  if (current) {
    await endFacultyAssignment({
      id: String(current.id),
      effectiveTo: today,
      changeReason: input.changeReason?.trim() || "Section subject faculty reassigned",
    });
  }

  try {
    const created = await createFacultyAssignment({
      facultyProfileId: input.facultyProfileId,
      subjectId: input.subjectId,
      programmeId: input.programmeId,
      batchId: input.batchId,
      semesterId: input.semesterId,
      sectionId: input.sectionId,
      effectiveFrom: today,
      changeReason: input.changeReason?.trim() || "Section subject faculty assigned",
    });
    return { assignmentId: created.id, changed: true as const };
  } catch (error) {
    // Concurrent double-submit: treat identical ACTIVE row as success (no duplicate).
    if (error instanceof AppError && error.code === "CONFLICT") {
      const { data: raced } = await supabase
        .from("faculty_assignments")
        .select("id, faculty_profile_id")
        .eq("institution_id", session.user.institution_id)
        .eq("section_id", input.sectionId)
        .eq("programme_id", input.programmeId)
        .eq("batch_id", input.batchId)
        .eq("semester_id", input.semesterId)
        .eq("subject_id", input.subjectId)
        .eq("faculty_profile_id", input.facultyProfileId)
        .eq("status", "ACTIVE")
        .maybeSingle();
      if (raced?.id) {
        return { assignmentId: String(raced.id), changed: false as const };
      }
    }
    throw error;
  }
}

export async function upsertSectionClassTeacher(input: {
  sectionId: string;
  facultyUserId: string;
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  requireConfigured();
  return assignSectionClassTeacher(input);
}
