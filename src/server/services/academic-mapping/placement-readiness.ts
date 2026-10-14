import "server-only";

import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { resolveActorCampusId } from "@/server/services/campuses/access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type PlacementAcademicReadinessRow = {
  studentProfileId: string;
  studentName: string;
  registerNumber: string;
  programme: string;
  batch: string;
  semester: string;
  section: string;
  /** Operational campus name from student_profiles.current_campus_id. Not the placement campus label. */
  campusName: string;
  house: string | null;
  mentor: string | null;
  specialization: string | null;
  semesterSequence: number | null;
  academicStatus: string;
  placementDataStatus: "Ready" | "Incomplete";
  missing: string[];
};

type Embedded<T> = T | T[] | null;

function one<T>(value: Embedded<T>): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

function nameOf(value: unknown) {
  const row = one(value as Embedded<{ code?: string; name?: string }>);
  if (row && typeof row === "object" && "name" in row) {
    return row.code ? `${row.code} — ${row.name}` : String(row.name ?? "—");
  }
  return "—";
}

function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

async function loadCampusName(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  campusId: string,
) {
  const { data, error } = await supabase
    .from("campuses")
    .select("id, name")
    .eq("id", campusId)
    .limit(1);
  if (error) {
    logger.error("Placement readiness campus lookup failed", { code: error.code });
    return "—";
  }
  return textOrNull(one(data)?.name) ?? "—";
}

async function loadHouseAndMentor(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  campusId: string,
  studentIds: string[],
) {
  const byStudent = new Map<string, { house: string | null; mentor: string | null }>();
  if (studentIds.length === 0) return byStudent;
  const { data, error } = await supabase
    .from("student_house_assignments")
    .select(
      "student_profile_id, status, academic_houses!inner(name, campus_id, academic_house_mentor_assignments(status, faculty_user_id))",
    )
    .eq("status", "ACTIVE")
    .eq("academic_houses.campus_id", campusId)
    .in("student_profile_id", studentIds);
  if (error) {
    logger.error("Placement readiness house lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const mentorUserByStudent = new Map<string, string>();
  for (const row of data ?? []) {
    const studentId = textOrNull(row.student_profile_id);
    const house = one(
      row.academic_houses as Embedded<{
        name?: string;
        campus_id?: string;
        academic_house_mentor_assignments?: Embedded<{
          status?: string;
          faculty_user_id?: string;
        }>;
      }>,
    );
    if (!studentId || !house || house.campus_id !== campusId) continue;
    const mentors = Array.isArray(house.academic_house_mentor_assignments)
      ? house.academic_house_mentor_assignments
      : house.academic_house_mentor_assignments
        ? [house.academic_house_mentor_assignments]
        : [];
    const mentorUserId = textOrNull(
      mentors.find((mentor) => mentor.status === "ACTIVE")?.faculty_user_id,
    );
    if (mentorUserId) mentorUserByStudent.set(studentId, mentorUserId);
    byStudent.set(studentId, { house: textOrNull(house.name), mentor: null });
  }

  const mentorIds = [...new Set(mentorUserByStudent.values())];
  if (mentorIds.length === 0) return byStudent;
  const { data: faculty, error: facultyError } = await supabase
    .from("faculty_profiles")
    .select("user_id, full_name")
    .in("user_id", mentorIds);
  if (facultyError) {
    logger.error("Placement readiness mentor lookup failed", { code: facultyError.code });
    return byStudent;
  }
  const names = new Map<string, string>();
  for (const row of faculty ?? []) {
    const userId = textOrNull(row.user_id);
    const name = textOrNull(row.full_name);
    if (userId && name) names.set(userId, name);
  }
  for (const [studentId, mentorUserId] of mentorUserByStudent) {
    const current = byStudent.get(studentId);
    if (!current) continue;
    byStudent.set(studentId, { ...current, mentor: names.get(mentorUserId) ?? null });
  }
  return byStudent;
}

export async function listPlacementAcademicReadiness(): Promise<PlacementAcademicReadinessRow[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  const session = await requireAcademicAdmin();
  const campusId = await resolveActorCampusId();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select(
      "id, status, student_profile_id, specialization_id, student_profiles!inner(full_name, register_number, status, current_campus_id), programmes(name, code), batches(name), semesters(name, sequence_no), sections!inner(name, campus_id), specializations(name)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .eq("student_profiles.current_campus_id", campusId)
    .eq("sections.campus_id", campusId)
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }

  const visible = (data ?? []).filter((row) => {
    const profile = one(
      row.student_profiles as Embedded<{ current_campus_id?: string | null }>,
    );
    const section = one(row.sections as Embedded<{ campus_id?: string | null }>);
    return profile?.current_campus_id === campusId && section?.campus_id === campusId;
  });
  const [campusName, houseByStudent] = await Promise.all([
    loadCampusName(supabase, campusId),
    loadHouseAndMentor(
      supabase,
      campusId,
      visible.map((row) => String(row.student_profile_id)),
    ),
  ]);

  return visible.map((row) => {
    const profile = one(
      row.student_profiles as Embedded<{
        full_name?: string;
        register_number?: string;
        status?: string;
        current_campus_id?: string | null;
      }>,
    );
    const semester = one(row.semesters as Embedded<{ sequence_no?: number }>);
    const sequence =
      semester && typeof semester === "object" && "sequence_no" in semester
        ? Number(semester.sequence_no ?? 0)
        : null;
    const specializationNeeded = specializationAppliesForSemesterSequence(sequence);
    const specializationName = nameOf(row.specializations);
    const missing: string[] = [];
    if (!row.programmes) missing.push("Programme");
    if (!row.batches) missing.push("Batch");
    if (!row.semesters) missing.push("Semester");
    if (!row.sections) missing.push("Section");
    if (specializationNeeded && !row.specialization_id) missing.push("Specialization");
    if (profile && profile.status !== "ACTIVE") {
      missing.push("Active student profile");
    }
    const context = houseByStudent.get(String(row.student_profile_id));

    return {
      studentProfileId: String(row.student_profile_id),
      studentName: String(profile?.full_name ?? "Student"),
      registerNumber: String(profile?.register_number ?? "—"),
      programme: nameOf(row.programmes),
      batch: nameOf(row.batches),
      semester: nameOf(row.semesters),
      section: nameOf(row.sections),
      campusName,
      house: context?.house ?? null,
      mentor: context?.mentor ?? null,
      specialization: specializationNeeded
        ? row.specialization_id
          ? specializationName
          : null
        : null,
      semesterSequence: sequence,
      academicStatus: String(row.status),
      placementDataStatus: missing.length === 0 ? "Ready" : "Incomplete",
      missing,
    };
  });
}
