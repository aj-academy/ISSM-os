import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  sessionMayCompleteCampusTransfer,
} from "@/server/services/campuses/transfer";
import {
  excludeHiddenIds,
  loadCampusHiddenAcademicSetupIds,
} from "@/server/services/academic-masters/campus-visibility";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CampusTransferSetup = {
  transferId: string;
  studentName: string;
  registerNumber: string;
  previousCampusName: string;
  currentCampusName: string;
  programmeId: string;
  programmeName: string;
  awardingUniversityName: string;
  effectiveOn: string;
  academicYears: { id: string; name: string }[];
  batches: { id: string; academicYearId: string | null; name: string }[];
  semesters: { id: string; name: string }[];
  sections: { id: string; batchId: string; semesterId: string; name: string; classTeacherName: string }[];
  houses: { id: string; name: string; mentorName: string }[];
};

export async function getCampusTransferSetup(transferId: string): Promise<CampusTransferSetup> {
  const session = await requireActiveUser();
  if (!sessionMayCompleteCampusTransfer(session)) {
    throw new AppError("FORBIDDEN", "You cannot allocate this student.");
  }
  if (!UUID.test(transferId)) {
    throw new AppError("VALIDATION_ERROR", "Campus transfer was not found.");
  }
  const { resolveActorCampusId } = await import("@/server/services/campuses/access");
  const campusId = await resolveActorCampusId();
  const supabase = await createAuthenticatedServerClient();
  const { data: transfer, error } = await supabase
    .from("student_campus_transfers")
    .select(
      "id, student_profile_id, from_campus_id, to_campus_id, effective_on, status, student_profiles!student_campus_transfers_student_profile_id_fkey(full_name, register_number), from_campus:campuses!student_campus_transfers_from_campus_id_fkey(name), to_campus:campuses!student_campus_transfers_to_campus_id_fkey(name)",
    )
    .eq("id", transferId)
    .eq("status", "READY_FOR_ALLOCATION")
    .maybeSingle();
  if (error) {
    logger.error("Campus transfer setup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!transfer || transfer.to_campus_id !== campusId) {
    throw new AppError("NOT_FOUND", "Campus transfer was not found.");
  }

  const studentId = String(transfer.student_profile_id);
  const { data: enrolment } = await supabase
    .from("student_academic_enrolments")
    .select(
      "programme_id, awarding_university_id, updated_at, programmes!student_academic_enrolments_programme_id_fkey(name)",
    )
    .eq("student_profile_id", studentId)
    .eq("status", "CLOSED")
    .eq("change_reason", "CAMPUS_TRANSFER")
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const programmeJoin = enrolment?.programmes as { name?: string } | { name?: string }[] | null;
  const programmeName = (Array.isArray(programmeJoin) ? programmeJoin[0]?.name : programmeJoin?.name) ?? "";
  const programmeId = enrolment?.programme_id ? String(enrolment.programme_id) : "";
  let awardingUniversityName = "";
  if (enrolment?.awarding_university_id) {
    const { data: university } = await supabase
      .from("admission_awarding_universities")
      .select("name")
      .eq("id", enrolment.awarding_university_id)
      .maybeSingle();
    awardingUniversityName = university?.name ? String(university.name) : "";
  }

  const [years, batches, semesters, sections, houses, teachers, mentors] = await Promise.all([
    supabase.from("academic_years").select("id, name").eq("status", "ACTIVE").order("name"),
    supabase
      .from("batches")
      .select("id, name, academic_year_id, programme_id")
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE")
      .order("name"),
    supabase.from("semesters").select("id, name, programme_id").eq("status", "ACTIVE").order("sequence_no"),
    supabase
      .from("sections")
      .select("id, name, batch_id, semester_id")
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE")
      .order("name"),
    supabase
      .from("academic_houses")
      .select("id, name")
      .eq("campus_id", campusId)
      .eq("status", "ACTIVE")
      .order("display_order"),
    supabase
      .from("section_class_teacher_assignments")
      .select("section_id, faculty_user_id")
      .eq("status", "ACTIVE"),
    supabase
      .from("academic_house_mentor_assignments")
      .select("house_id, faculty_user_id")
      .eq("status", "ACTIVE"),
  ]);

  const facultyIds = [
    ...new Set(
      [...(teachers.data ?? []), ...(mentors.data ?? [])]
        .map((row) => String(row.faculty_user_id))
        .filter(Boolean),
    ),
  ];
  const facultyName = new Map<string, string>();
  if (facultyIds.length > 0) {
    const { data: faculty } = await supabase
      .from("faculty_profiles")
      .select("user_id, full_name")
      .in("user_id", facultyIds);
    for (const row of faculty ?? []) {
      facultyName.set(String(row.user_id), String(row.full_name ?? ""));
    }
  }
  const teacherBySection = new Map<string, string>();
  for (const row of teachers.data ?? []) {
    teacherBySection.set(
      String(row.section_id),
      facultyName.get(String(row.faculty_user_id)) ?? "",
    );
  }
  const mentorByHouse = new Map<string, string>();
  for (const row of mentors.data ?? []) {
    mentorByHouse.set(String(row.house_id), facultyName.get(String(row.faculty_user_id)) ?? "");
  }

  const student = transfer.student_profiles as
    | { full_name?: string; register_number?: string }
    | { full_name?: string; register_number?: string }[]
    | null;
  const studentRow = Array.isArray(student) ? student[0] : student;
  const fromCampus = transfer.from_campus as { name?: string } | { name?: string }[] | null;
  const toCampus = transfer.to_campus as { name?: string } | { name?: string }[] | null;
  const hidden = await loadCampusHiddenAcademicSetupIds(campusId);
  const visibleYears = excludeHiddenIds(
    (years.data ?? []).map((row) => ({ ...row, id: String(row.id) })),
    hidden.ACADEMIC_YEAR,
  );
  const programmeBatches = (batches.data ?? []).filter(
    (batch) => !programmeId || String(batch.programme_id) === programmeId,
  );
  const programmeSemesters = excludeHiddenIds(
    (semesters.data ?? [])
      .filter((semester) => !programmeId || String(semester.programme_id) === programmeId)
      .map((row) => ({ ...row, id: String(row.id) })),
    hidden.SEMESTER,
  );

  return {
    transferId: String(transfer.id),
    studentName: String(studentRow?.full_name ?? ""),
    registerNumber: String(studentRow?.register_number ?? ""),
    previousCampusName: String((Array.isArray(fromCampus) ? fromCampus[0]?.name : fromCampus?.name) ?? ""),
    currentCampusName: String((Array.isArray(toCampus) ? toCampus[0]?.name : toCampus?.name) ?? ""),
    programmeId,
    programmeName,
    awardingUniversityName,
    effectiveOn: String(transfer.effective_on),
    academicYears: visibleYears.map((year) => ({ id: String(year.id), name: String(year.name) })),
    batches: programmeBatches.map((batch) => ({
      id: String(batch.id),
      academicYearId: batch.academic_year_id ? String(batch.academic_year_id) : null,
      name: String(batch.name),
    })),
    semesters: programmeSemesters.map((semester) => ({
      id: String(semester.id),
      name: String(semester.name),
    })),
    sections: (sections.data ?? []).map((section) => ({
      id: String(section.id),
      batchId: String(section.batch_id),
      semesterId: String(section.semester_id),
      name: String(section.name),
      classTeacherName: teacherBySection.get(String(section.id)) || "Not assigned",
    })),
    houses: (houses.data ?? []).map((house) => ({
      id: String(house.id),
      name: String(house.name),
      mentorName: mentorByHouse.get(String(house.id)) || "Not assigned",
    })),
  };
}
