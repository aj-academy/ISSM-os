import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { isCampusMembershipCurrentlyEffective } from "@/server/services/campuses/session-campus-prefetch";
import {
  excludeHiddenIds,
  loadCampusHiddenAcademicSetupIds,
} from "@/server/services/academic-masters/campus-visibility";

export type FacultyEditorSubjectAssignment = {
  id: string;
  programmeId: string;
  programmeName: string;
  academicYearId: string | null;
  academicYearName: string;
  batchId: string;
  batchName: string;
  semesterId: string;
  semesterName: string;
  sectionId: string;
  sectionName: string;
  subjectId: string;
  subjectName: string;
  specializationId: string | null;
  specializationName: string | null;
  status: "ACTIVE" | "ENDED";
  effectiveFrom: string;
  effectiveTo: string | null;
  changeReason: string | null;
};

export type FacultyEditorClassTeacherAssignment = {
  id: string;
  sectionId: string;
  sectionName: string;
  programmeName: string;
  academicYearName: string;
  batchName: string;
  semesterName: string;
  status: "ACTIVE" | "CLOSED";
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type FacultyEditorMentorAssignment = {
  id: string;
  houseId: string;
  houseName: string;
  houseCode: string;
  status: "ACTIVE" | "CLOSED";
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type FacultyAssignmentsEditorContext = {
  faculty: {
    id: string;
    userId: string;
    employeeId: string;
    fullName: string;
    officialEmail: string;
    department: string | null;
    designation: string | null;
    status: "ACTIVE" | "INACTIVE";
  };
  campus: {
    id: string;
    name: string;
    code: string;
  };
  subjectAssignments: FacultyEditorSubjectAssignment[];
  classTeacherAssignments: FacultyEditorClassTeacherAssignment[];
  mentorAssignments: FacultyEditorMentorAssignment[];
  options: {
    programmes: Array<{ id: string; label: string }>;
    academicYears: Array<{ id: string; label: string }>;
    batches: Array<{ id: string; label: string; programmeId: string; academicYearId: string | null }>;
    semesters: Array<{ id: string; label: string; programmeId: string }>;
    sections: Array<{
      id: string;
      label: string;
      batchId: string;
      semesterId: string;
      currentClassTeacher: FacultyEditorCurrentHolder | null;
    }>;
    subjects: Array<{ id: string; label: string; programmeId: string; semesterId: string | null }>;
    specializations: Array<{ id: string; label: string; programmeId: string }>;
    houses: Array<{
      id: string;
      label: string;
      code: string;
      currentMentor: FacultyEditorCurrentHolder | null;
    }>;
  };
};

/** Active holder of a section class-teacher or house-mentor slot; assigning someone else replaces them. */
export type FacultyEditorCurrentHolder = {
  userId: string;
  name: string;
};

export async function loadFacultyAssignmentsEditorContext(
  facultyProfileId: string,
): Promise<FacultyAssignmentsEditorContext> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireAcademicAdmin();
  const institutionId = session.user.institution_id;
  const campusId = await resolveActorCampusIdForSession(session);
  const supabase = await createAuthenticatedServerClient();

  const [{ data: facultyRow, error: facultyError }, { data: campusRow, error: campusError }] =
    await Promise.all([
      supabase
        .from("faculty_profiles")
        .select("id, user_id, employee_id, full_name, official_email, department, designation, status")
        .eq("id", facultyProfileId)
        .eq("institution_id", institutionId)
        .maybeSingle(),
      supabase
        .from("campuses")
        .select("id, name, code")
        .eq("id", campusId)
        .eq("institution_id", institutionId)
        .maybeSingle(),
    ]);

  if (facultyError || campusError) {
    logger.error("Faculty assignments editor lookup failed", {
      facultyCode: facultyError?.code,
      campusCode: campusError?.code,
    });
    throw new AppError("INTERNAL_ERROR", "Faculty assignments could not be loaded.");
  }
  if (!facultyRow) {
    throw new AppError("NOT_FOUND", "Faculty profile was not found.");
  }
  if (!campusRow) {
    throw new AppError("FORBIDDEN", "Selected campus could not be verified.");
  }

  // Verify the faculty member holds currently-effective membership on the selected campus.
  const { data: membershipRows, error: memError } = await supabase
    .from("user_campus_access")
    .select("campus_id, effective_from, effective_to")
    .eq("institution_id", institutionId)
    .eq("user_id", facultyRow.user_id)
    .eq("campus_id", campusId)
    .eq("status", "ACTIVE");
  if (memError) {
    logger.error("Faculty campus membership check failed", { code: memError.code });
    throw new AppError("INTERNAL_ERROR", "Faculty campus access could not be verified.");
  }
  const nowMs = Date.now();
  const hasMembership = (membershipRows ?? []).some((row) =>
    isCampusMembershipCurrentlyEffective(
      row as { effective_from?: string | null; effective_to?: string | null },
      nowMs,
    ),
  );
  if (!hasMembership) {
    throw new AppError("NOT_FOUND", "Faculty member is not assigned to the selected campus.");
  }

  const [
    hiddenIds,
    programmesRes,
    yearsRes,
    batchesRes,
    semestersRes,
    sectionsRes,
    subjectsRes,
    specializationsRes,
    housesRes,
    ctRes,
    mentorRes,
    activeCtRes,
    activeMentorRes,
  ] = await Promise.all([
    loadCampusHiddenAcademicSetupIds(campusId),
    supabase
      .from("programmes")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name")
      .limit(500),
    supabase
      .from("academic_years")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name", { ascending: false })
      .limit(500),
    supabase
      .from("batches")
      .select("id, name, programme_id, academic_year_id")
      .eq("institution_id", institutionId)
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name")
      .limit(1000),
    supabase
      .from("semesters")
      .select("id, name, programme_id, sequence_no")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("sequence_no")
      .limit(1000),
    supabase
      .from("sections")
      .select("id, name, batch_id, semester_id, campus_id")
      .eq("institution_id", institutionId)
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name")
      .limit(1000),
    supabase
      .from("subjects")
      .select("id, code, name, programme_id, semester_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name")
      .limit(1500),
    supabase
      .from("specializations")
      .select("id, code, name, programme_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("name")
      .limit(500),
    supabase
      .from("academic_houses")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE")
      .is("deleted_at", null)
      .order("display_order")
      .order("name")
      .limit(200),
    supabase
      .from("section_class_teacher_assignments")
      .select("id, section_id, status, effective_from, effective_to, sections!inner(id, name, campus_id, batch_id, semester_id)")
      .eq("institution_id", institutionId)
      .eq("faculty_user_id", facultyRow.user_id)
      .eq("sections.campus_id", campusId)
      .order("effective_from", { ascending: false })
      .limit(200),
    supabase
      .from("academic_house_mentor_assignments")
      .select("id, house_id, status, effective_from, effective_to, academic_houses!inner(id, name, code, campus_id)")
      .eq("institution_id", institutionId)
      .eq("faculty_user_id", facultyRow.user_id)
      .eq("academic_houses.campus_id", campusId)
      .order("effective_from", { ascending: false })
      .limit(200),
    supabase
      .from("section_class_teacher_assignments")
      .select("section_id, faculty_user_id, sections!inner(campus_id)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .eq("sections.campus_id", campusId)
      .limit(2000),
    supabase
      .from("academic_house_mentor_assignments")
      .select("house_id, faculty_user_id, academic_houses!inner(campus_id)")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .eq("academic_houses.campus_id", campusId)
      .limit(500),
  ]);

  // Subject assignments query tolerates pre-migration schema without specialization_id.
  const baseSubjectSelect =
    "id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to, change_reason, sections!inner(campus_id)";
  let subjectAssignRes = await supabase
    .from("faculty_assignments")
    .select(`${baseSubjectSelect}, specialization_id`)
    .eq("institution_id", institutionId)
    .eq("faculty_profile_id", facultyRow.id)
    .eq("sections.campus_id", campusId)
    .order("updated_at", { ascending: false })
    .limit(500);
  if (
    subjectAssignRes.error &&
    (subjectAssignRes.error.code === "42703" ||
      /specialization_id/i.test(subjectAssignRes.error.message ?? ""))
  ) {
    subjectAssignRes = (await supabase
      .from("faculty_assignments")
      .select(baseSubjectSelect)
      .eq("institution_id", institutionId)
      .eq("faculty_profile_id", facultyRow.id)
      .eq("sections.campus_id", campusId)
      .order("updated_at", { ascending: false })
      .limit(500)) as unknown as typeof subjectAssignRes;
  }

  if (
    subjectAssignRes.error ||
    ctRes.error ||
    mentorRes.error ||
    activeCtRes.error ||
    activeMentorRes.error
  ) {
    logger.error("Faculty editor assignment list failed", {
      subjectCode: subjectAssignRes.error?.code,
      ctCode: ctRes.error?.code,
      mentorCode: mentorRes.error?.code,
      activeCtCode: activeCtRes.error?.code,
      activeMentorCode: activeMentorRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR", "Faculty assignments could not be loaded.");
  }

  const activeCtBySection = new Map(
    (activeCtRes.data ?? []).map((row) => [String(row.section_id), String(row.faculty_user_id)]),
  );
  const activeMentorByHouse = new Map(
    (activeMentorRes.data ?? []).map((row) => [String(row.house_id), String(row.faculty_user_id)]),
  );
  const holderUserIds = [
    ...new Set([...activeCtBySection.values(), ...activeMentorByHouse.values()]),
  ];
  const holderNameByUserId = new Map<string, string>();
  if (holderUserIds.length > 0) {
    // Profiles outside the actor's TEST/REAL data class stay hidden by RLS and render as unnamed.
    const { data: holderRows, error: holderError } = await supabase
      .from("faculty_profiles")
      .select("user_id, full_name")
      .eq("institution_id", institutionId)
      .in("user_id", holderUserIds);
    if (holderError) {
      logger.error("Faculty editor current holder lookup failed", { code: holderError.code });
      throw new AppError("INTERNAL_ERROR", "Faculty assignments could not be loaded.");
    }
    for (const row of holderRows ?? []) {
      holderNameByUserId.set(String(row.user_id), String(row.full_name ?? "Faculty"));
    }
  }
  const toHolder = (userId: string | undefined): FacultyEditorCurrentHolder | null =>
    userId
      ? { userId, name: holderNameByUserId.get(userId) ?? "another faculty member" }
      : null;

  // Build lookup maps including archived rows referenced by historical assignments.
  const progRows = programmesRes.data ?? [];
  const yearRows = yearsRes.data ?? [];
  const batchRows = batchesRes.data ?? [];
  const semRows = semestersRes.data ?? [];
  const secRows = sectionsRes.data ?? [];
  const subRows = subjectsRes.data ?? [];
  const specRows = specializationsRes.data ?? [];
  const houseRows = housesRes.data ?? [];

  const progById = new Map(progRows.map((r) => [String(r.id), String(r.name ?? "—")]));
  const yearById = new Map(
    yearRows.map((r) => [
      String(r.id),
      r.code && r.name ? `${String(r.code)} · ${String(r.name)}` : String(r.name ?? r.code ?? "—"),
    ]),
  );
  const batchById = new Map(
    batchRows.map((r) => [
      String(r.id),
      {
        name: String(r.name ?? "—"),
        programmeId: String(r.programme_id ?? ""),
        academicYearId: r.academic_year_id ? String(r.academic_year_id) : null,
      },
    ]),
  );
  const semById = new Map(semRows.map((r) => [String(r.id), String(r.name ?? "—")]));
  const secById = new Map(secRows.map((r) => [String(r.id), String(r.name ?? "—")]));
  const subById = new Map(
    subRows.map((r) => [
      String(r.id),
      r.code ? `${String(r.code)} · ${String(r.name ?? "")}` : String(r.name ?? "—"),
    ]),
  );
  const specById = new Map(specRows.map((r) => [String(r.id), String(r.name ?? "—")]));

  const subjectAssignments: FacultyEditorSubjectAssignment[] = (
    (subjectAssignRes.data ?? []) as unknown as Array<Record<string, unknown>>
  ).map((row) => {
    const progId = String(row.programme_id ?? "");
    const batchId = String(row.batch_id ?? "");
    const semId = String(row.semester_id ?? "");
    const secId = String(row.section_id ?? "");
    const subId = String(row.subject_id ?? "");
    const specId = row.specialization_id ? String(row.specialization_id) : null;
    const batch = batchById.get(batchId);
    const yearId = batch?.academicYearId ?? null;
    return {
      id: String(row.id),
      programmeId: progId,
      programmeName: progById.get(progId) ?? "Archived programme",
      academicYearId: yearId,
      academicYearName: yearId ? (yearById.get(yearId) ?? "—") : "—",
      batchId,
      batchName: batch?.name ?? "Archived batch",
      semesterId: semId,
      semesterName: semById.get(semId) ?? "Archived semester",
      sectionId: secId,
      sectionName: secById.get(secId) ?? "Archived section",
      subjectId: subId,
      subjectName: subById.get(subId) ?? "Archived subject",
      specializationId: specId,
      specializationName: specId ? (specById.get(specId) ?? "—") : null,
      status: row.status === "ENDED" ? "ENDED" : "ACTIVE",
      effectiveFrom: String(row.effective_from ?? ""),
      effectiveTo: row.effective_to ? String(row.effective_to) : null,
      changeReason: row.change_reason ? String(row.change_reason) : null,
    };
  });

  const classTeacherAssignments: FacultyEditorClassTeacherAssignment[] = (ctRes.data ?? []).map(
    (row) => {
      const secRel = Array.isArray(row.sections) ? row.sections[0] : row.sections;
      const sec = secRel as {
        id?: string;
        name?: string;
        batch_id?: string | null;
        semester_id?: string | null;
      } | null;
      const batch = sec?.batch_id ? batchById.get(String(sec.batch_id)) : undefined;
      const yearId = batch?.academicYearId ?? null;
      return {
        id: String(row.id),
        sectionId: String(row.section_id),
        sectionName: String(sec?.name ?? "Archived section"),
        programmeName: batch?.programmeId ? (progById.get(batch.programmeId) ?? "—") : "—",
        academicYearName: yearId ? (yearById.get(yearId) ?? "—") : "—",
        batchName: batch?.name ?? "—",
        semesterName: sec?.semester_id ? (semById.get(String(sec.semester_id)) ?? "—") : "—",
        status: row.status === "CLOSED" ? "CLOSED" : "ACTIVE",
        effectiveFrom: String(row.effective_from ?? ""),
        effectiveTo: row.effective_to ? String(row.effective_to) : null,
      };
    },
  );

  const mentorAssignments: FacultyEditorMentorAssignment[] = (mentorRes.data ?? []).map((row) => {
    const houseRel = Array.isArray(row.academic_houses)
      ? row.academic_houses[0]
      : row.academic_houses;
    const house = houseRel as { id?: string; name?: string; code?: string } | null;
    return {
      id: String(row.id),
      houseId: String(row.house_id),
      houseName: String(house?.name ?? "Archived house"),
      houseCode: String(house?.code ?? ""),
      status: row.status === "CLOSED" ? "CLOSED" : "ACTIVE",
      effectiveFrom: String(row.effective_from ?? ""),
      effectiveTo: row.effective_to ? String(row.effective_to) : null,
    };
  });

  // Campus-scoped dropdown options (exclude campus-hidden setup records)
  const visibleProgs = excludeHiddenIds(progRows, hiddenIds.PROGRAMME);
  const visibleYears = excludeHiddenIds(yearRows, hiddenIds.ACADEMIC_YEAR);
  const visibleSems = excludeHiddenIds(semRows, hiddenIds.SEMESTER).filter(
    (s) => !hiddenIds.PROGRAMME.includes(String(s.programme_id)),
  );
  const visibleSubs = excludeHiddenIds(subRows, hiddenIds.SUBJECT).filter(
    (s) => !hiddenIds.PROGRAMME.includes(String(s.programme_id)),
  );
  const visibleSpecs = excludeHiddenIds(specRows, hiddenIds.SPECIALIZATION).filter(
    (s) => !hiddenIds.PROGRAMME.includes(String(s.programme_id)),
  );
  const visibleBatches = batchRows.filter(
    (b) => !hiddenIds.PROGRAMME.includes(String(b.programme_id)),
  );
  const visibleBatchIds = new Set(visibleBatches.map((b) => String(b.id)));
  const visibleSecs = secRows.filter((s) => visibleBatchIds.has(String(s.batch_id)));

  return {
    faculty: {
      id: String(facultyRow.id),
      userId: String(facultyRow.user_id),
      employeeId: String(facultyRow.employee_id ?? ""),
      fullName: String(facultyRow.full_name ?? "Faculty"),
      officialEmail: String(facultyRow.official_email ?? ""),
      department: facultyRow.department ? String(facultyRow.department) : null,
      designation: facultyRow.designation ? String(facultyRow.designation) : null,
      status: facultyRow.status === "INACTIVE" ? "INACTIVE" : "ACTIVE",
    },
    campus: {
      id: String(campusRow.id),
      name: String(campusRow.name ?? "Campus"),
      code: String(campusRow.code ?? ""),
    },
    subjectAssignments,
    classTeacherAssignments,
    mentorAssignments,
    options: {
      programmes: visibleProgs.map((r) => ({
        id: String(r.id),
        label: r.code ? `${String(r.code)} · ${String(r.name)}` : String(r.name),
      })),
      academicYears: visibleYears.map((r) => ({
        id: String(r.id),
        label: r.code ? `${String(r.code)} · ${String(r.name)}` : String(r.name),
      })),
      batches: visibleBatches.map((r) => ({
        id: String(r.id),
        label: String(r.name),
        programmeId: String(r.programme_id),
        academicYearId: r.academic_year_id ? String(r.academic_year_id) : null,
      })),
      semesters: visibleSems.map((r) => ({
        id: String(r.id),
        label: String(r.name),
        programmeId: String(r.programme_id),
      })),
      sections: visibleSecs.map((r) => ({
        id: String(r.id),
        label: String(r.name),
        batchId: String(r.batch_id),
        semesterId: String(r.semester_id),
        currentClassTeacher: toHolder(activeCtBySection.get(String(r.id))),
      })),
      subjects: visibleSubs.map((r) => ({
        id: String(r.id),
        label: r.code ? `${String(r.code)} · ${String(r.name)}` : String(r.name),
        programmeId: String(r.programme_id),
        semesterId: r.semester_id ? String(r.semester_id) : null,
      })),
      specializations: visibleSpecs.map((r) => ({
        id: String(r.id),
        label: r.code ? `${String(r.code)} · ${String(r.name)}` : String(r.name),
        programmeId: String(r.programme_id),
      })),
      houses: houseRows.map((r) => ({
        id: String(r.id),
        label: String(r.name),
        code: String(r.code ?? ""),
        currentMentor: toHolder(activeMentorByHouse.get(String(r.id))),
      })),
    },
  };
}
