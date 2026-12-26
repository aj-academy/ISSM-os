import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { isAcademicAdminSession } from "@/server/authz/academic-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  loadSuperAdminCampusView,
  resolveActorCampusIdForSession,
} from "@/server/services/campuses/access";
import { isGlobalSuperAdminRole } from "@/types/roles";
import {
  assignStudentAcademicHouse as assignViaSetup,
  listStudentsInAcademicHouse as listHouseRoster,
  listStudentsInSection as listSectionRoster,
  listCampusStudentsForHouseAssign,
} from "@/server/services/academic-mapping/campus-setup";
import type {
  AcademicHouseStudentRow,
  FacultyClassTeacherSectionRoster,
  FacultyMenteeRoster,
  HouseAssignableStudentOption,
} from "@/types/academic-campus-setup";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export async function assignStudentAcademicHouse(input: {
  studentProfileId: string;
  houseId: string;
  reason?: string | null;
  clientCampusId?: string | null;
}) {
  return assignViaSetup(input);
}

export async function assignStudentsAcademicHouse(input: {
  studentProfileIds: string[];
  houseId: string;
  reason?: string | null;
  clientCampusId?: string | null;
}): Promise<{ assigned: number; ids: string[] }> {
  requireConfigured();
  const ids = [...new Set(input.studentProfileIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Select at least one student.", {
      fieldErrors: { studentProfileIds: "Select at least one student." },
    });
  }
  if (ids.length > 100) {
    throw new AppError("VALIDATION_ERROR", "Assign at most 100 students at a time.");
  }
  const results: string[] = [];
  for (const studentProfileId of ids) {
    const row = await assignViaSetup({
      studentProfileId,
      houseId: input.houseId,
      reason: input.reason,
      clientCampusId: input.clientCampusId,
    });
    results.push(row.id);
  }
  return { assigned: results.length, ids: results };
}

export async function listStudentsInAcademicHouse(
  houseId: string,
): Promise<AcademicHouseStudentRow[]> {
  return listHouseRoster(houseId);
}

export async function listStudentsInSection(
  sectionId: string,
): Promise<AcademicHouseStudentRow[]> {
  return listSectionRoster(sectionId);
}

export async function listAssignableCampusStudents(
  search?: string,
): Promise<HouseAssignableStudentOption[]> {
  return listCampusStudentsForHouseAssign(search);
}

async function resolvePastoralCampusId(session: SessionUser): Promise<string | null> {
  if (isGlobalSuperAdminRole(session.roles)) {
    return (await loadSuperAdminCampusView())?.selected?.id ?? null;
  }
  try {
    return await resolveActorCampusIdForSession(session);
  } catch {
    return null;
  }
}

/** Lightweight counts for faculty dashboard cards (no student payloads, campus-scoped). */
export async function getOwnPastoralCounts(): Promise<{
  classTeacherSections: number;
  classStudents: number;
  mentorHouses: number;
  mentees: number;
}> {
  requireConfigured();
  const session = await requireActiveUser();
  if (!session.roles.includes("FACULTY") && !isAcademicAdminSession(session)) {
    throw new AppError("FORBIDDEN");
  }
  const campusId = await resolvePastoralCampusId(session);
  const supabase = await createAuthenticatedServerClient();
  let ctQuery = supabase
    .from("section_class_teacher_assignments")
    .select(campusId ? "section_id, sections!inner(campus_id)" : "section_id")
    .eq("faculty_user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .limit(50);
  if (campusId) {
    ctQuery = ctQuery.eq("sections.campus_id", campusId);
  }
  let mentorQuery = supabase
    .from("academic_house_mentor_assignments")
    .select(campusId ? "house_id, academic_houses!inner(campus_id)" : "house_id")
    .eq("faculty_user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .limit(50);
  if (campusId) {
    mentorQuery = mentorQuery.eq("academic_houses.campus_id", campusId);
  }

  const [{ data: ctRows }, { data: mentorRows }] = await Promise.all([ctQuery, mentorQuery]);

  const sectionIds = [
    ...new Set(((ctRows ?? []) as unknown as Array<{ section_id: string }>).map((row) => String(row.section_id))),
  ];
  const houseIds = [
    ...new Set(((mentorRows ?? []) as unknown as Array<{ house_id: string }>).map((row) => String(row.house_id))),
  ];

  const [classStudentsRes, menteesRes] = await Promise.all([
    sectionIds.length > 0
      ? (() => {
          let req = supabase
            .from("student_academic_enrolments")
            .select(
              campusId
                ? "student_profile_id, student_profiles!inner(status, current_campus_id)"
                : "student_profile_id, student_profiles!inner(status)",
              { count: "exact", head: true },
            )
            .eq("institution_id", session.user.institution_id)
            .eq("status", "ACTIVE")
            .eq("student_profiles.status", "ACTIVE")
            .in("section_id", sectionIds);
          if (campusId) {
            req = req.eq("student_profiles.current_campus_id", campusId);
          }
          return req;
        })()
      : Promise.resolve({ count: 0, error: null }),
    houseIds.length > 0
      ? (() => {
          let req = supabase
            .from("student_house_assignments")
            .select(
              campusId
                ? "student_profile_id, student_profiles!inner(status, current_campus_id)"
                : "student_profile_id, student_profiles!inner(status)",
              { count: "exact", head: true },
            )
            .eq("institution_id", session.user.institution_id)
            .eq("status", "ACTIVE")
            .eq("student_profiles.status", "ACTIVE")
            .in("house_id", houseIds);
          if (campusId) {
            req = req.eq("student_profiles.current_campus_id", campusId);
          }
          return req;
        })()
      : Promise.resolve({ count: 0, error: null }),
  ]);

  if (classStudentsRes.error) {
    logger.error("Class teacher student count failed", { code: classStudentsRes.error.code });
  }
  if (menteesRes.error) {
    logger.error("Mentee count failed", { code: menteesRes.error.code });
  }

  return {
    classTeacherSections: sectionIds.length,
    classStudents: classStudentsRes.error ? 0 : (classStudentsRes.count ?? 0),
    mentorHouses: houseIds.length,
    mentees: menteesRes.error ? 0 : (menteesRes.count ?? 0),
  };
}

/** Faculty: ACTIVE class-teacher sections with enrolled students (campus-scoped). */
export async function listOwnClassTeacherRosters(): Promise<FacultyClassTeacherSectionRoster[]> {
  requireConfigured();
  const session = await requireActiveUser();
  if (!session.roles.includes("FACULTY") && !isAcademicAdminSession(session)) {
    throw new AppError("FORBIDDEN");
  }
  const campusId = await resolvePastoralCampusId(session);
  const supabase = await createAuthenticatedServerClient();
  let ctQuery = supabase
    .from("section_class_teacher_assignments")
    .select(
      "id, section_id, effective_from, sections!inner(id, name, campus_id, batch_id, semester_id, batches(name, programme_id, programmes(name)), semesters(name), campuses(name))",
    )
    .eq("faculty_user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .limit(50);
  if (campusId) {
    ctQuery = ctQuery.eq("sections.campus_id", campusId);
  }
  const { data: ctRows, error } = await ctQuery;
  if (error) {
    logger.error("Own class-teacher list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Class teacher sections could not be loaded.");
  }

  const sectionIds = [...new Set((ctRows ?? []).map((row) => String(row.section_id)))];
  const studentsBySection = new Map<string, AcademicHouseStudentRow[]>();
  if (sectionIds.length > 0) {
    let enrolQuery = supabase
      .from("student_academic_enrolments")
      .select(
        "section_id, student_profile_id, student_profiles!inner(id, register_number, full_name, status, official_email, current_campus_id)",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("status", "ACTIVE")
      .in("section_id", sectionIds)
      .limit(2000);
    if (campusId) {
      enrolQuery = enrolQuery.eq("student_profiles.current_campus_id", campusId);
    }
    const { data: enrolments, error: enrolError } = await enrolQuery;
    if (enrolError) {
      logger.error("Class teacher section roster failed", { code: enrolError.code });
      throw new AppError("INTERNAL_ERROR", "Class students could not be loaded.");
    }
    for (const row of enrolments ?? []) {
      const sectionId = String(row.section_id);
      const profile = Array.isArray(row.student_profiles)
        ? row.student_profiles[0]
        : row.student_profiles;
      if (!profile || String(profile.status) !== "ACTIVE") continue;
      const list = studentsBySection.get(sectionId) ?? [];
      list.push({
        assignmentId: String(row.student_profile_id),
        studentProfileId: String(profile.id),
        registerNumber: String(profile.register_number ?? "—"),
        fullName: String(profile.full_name ?? "—"),
        status: String(profile.status ?? "ACTIVE"),
        officialEmail: profile.official_email ? String(profile.official_email) : null,
        effectiveFrom: null,
      });
      studentsBySection.set(sectionId, list);
    }
  }

  return (ctRows ?? []).map((row) => {
    const section = Array.isArray(row.sections) ? row.sections[0] : row.sections;
    const batch = section && (Array.isArray(section.batches) ? section.batches[0] : section.batches);
    const programme =
      batch && (Array.isArray(batch.programmes) ? batch.programmes[0] : batch.programmes);
    const semester =
      section && (Array.isArray(section.semesters) ? section.semesters[0] : section.semesters);
    const campus =
      section && (Array.isArray(section.campuses) ? section.campuses[0] : section.campuses);
    const sectionId = String(row.section_id);
    const students = (studentsBySection.get(sectionId) ?? []).sort((a, b) =>
      a.fullName.localeCompare(b.fullName),
    );
    return {
      classTeacherAssignmentId: String(row.id),
      sectionId,
      sectionName: String(section?.name ?? "Section"),
      campusName: String(campus?.name ?? "—"),
      label:
        [programme?.name, batch?.name, semester?.name, section?.name].filter(Boolean).join(" · ") ||
        "Section",
      studentCount: students.length,
      students,
    };
  });
}

/** Faculty: students in houses where the caller is ACTIVE mentor (campus-scoped). */
export async function listOwnMenteeRosters(): Promise<FacultyMenteeRoster[]> {
  requireConfigured();
  const session = await requireActiveUser();
  if (!session.roles.includes("FACULTY") && !isAcademicAdminSession(session)) {
    throw new AppError("FORBIDDEN");
  }
  const campusId = await resolvePastoralCampusId(session);
  const supabase = await createAuthenticatedServerClient();
  let mentorQuery = supabase
    .from("academic_house_mentor_assignments")
    .select(
      "id, house_id, effective_from, academic_houses!inner(id, code, name, campus_id, status, campuses(name))",
    )
    .eq("faculty_user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .limit(50);
  if (campusId) {
    mentorQuery = mentorQuery.eq("academic_houses.campus_id", campusId);
  }
  const { data: mentorRows, error } = await mentorQuery;
  if (error) {
    logger.error("Own mentor houses failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Mentor houses could not be loaded.");
  }

  const houseIds = [...new Set((mentorRows ?? []).map((row) => String(row.house_id)))];
  const studentsByHouse = new Map<string, AcademicHouseStudentRow[]>();
  if (houseIds.length > 0) {
    let assignQuery = supabase
      .from("student_house_assignments")
      .select(
        "id, house_id, student_profile_id, effective_from, student_profiles!inner(id, register_number, full_name, status, official_email, current_campus_id)",
      )
      .eq("institution_id", session.user.institution_id)
      .eq("status", "ACTIVE")
      .in("house_id", houseIds)
      .limit(2000);
    if (campusId) {
      assignQuery = assignQuery.eq("student_profiles.current_campus_id", campusId);
    }
    const { data: assignments, error: assignError } = await assignQuery;
    if (assignError) {
      logger.error("Mentee roster failed", { code: assignError.code });
      throw new AppError("INTERNAL_ERROR", "Mentees could not be loaded.");
    }
    for (const row of assignments ?? []) {
      const houseId = String(row.house_id);
      const profile = Array.isArray(row.student_profiles)
        ? row.student_profiles[0]
        : row.student_profiles;
      if (!profile || String(profile.status) !== "ACTIVE") continue;
      const list = studentsByHouse.get(houseId) ?? [];
      list.push({
        assignmentId: String(row.id),
        studentProfileId: String(profile.id),
        registerNumber: String(profile.register_number ?? "—"),
        fullName: String(profile.full_name ?? "—"),
        status: String(profile.status ?? "ACTIVE"),
        officialEmail: profile.official_email ? String(profile.official_email) : null,
        effectiveFrom: row.effective_from ? String(row.effective_from) : null,
      });
      studentsByHouse.set(houseId, list);
    }
  }

  return (mentorRows ?? []).map((row) => {
    const house = Array.isArray(row.academic_houses)
      ? row.academic_houses[0]
      : row.academic_houses;
    const campus = house && (Array.isArray(house.campuses) ? house.campuses[0] : house.campuses);
    const houseId = String(row.house_id);
    const students = (studentsByHouse.get(houseId) ?? []).sort((a, b) =>
      a.fullName.localeCompare(b.fullName),
    );
    return {
      mentorAssignmentId: String(row.id),
      houseId,
      houseCode: String(house?.code ?? ""),
      houseName: String(house?.name ?? "House"),
      campusName: String(campus?.name ?? "—"),
      studentCount: students.length,
      students,
    };
  });
}
