import "server-only";

import { specializationAppliesForSemesterSequence } from "@/lib/academic/specialization-policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireAcademicAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

export type PlacementAcademicReadinessRow = {
  studentProfileId: string;
  studentName: string;
  registerNumber: string;
  programme: string;
  batch: string;
  semester: string;
  section: string;
  specialization: string | null;
  semesterSequence: number | null;
  academicStatus: string;
  placementDataStatus: "Ready" | "Incomplete";
  missing: string[];
};

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    const row = value as { code?: string; name?: string };
    return row.code ? `${row.code} — ${row.name}` : String(row.name ?? "—");
  }
  return "—";
}

export async function listPlacementAcademicReadiness(): Promise<PlacementAcademicReadinessRow[]> {
  if (!isPublicSupabaseConfigured()) {
    return [];
  }
  const session = await requireAcademicAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select(
      "id, status, student_profile_id, specialization_id, student_profiles(full_name, register_number, status), programmes(name, code), batches(name), semesters(name, sequence_no), sections(name), specializations(name)",
    )
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }

  return (data ?? []).map((row) => {
    const profile = Array.isArray(row.student_profiles)
      ? row.student_profiles[0]
      : row.student_profiles;
    const semester = Array.isArray(row.semesters) ? row.semesters[0] : row.semesters;
    const sequence =
      semester && typeof semester === "object" && "sequence_no" in semester
        ? Number((semester as { sequence_no?: number }).sequence_no ?? 0)
        : null;
    const specializationNeeded = specializationAppliesForSemesterSequence(sequence);
    const specializationName = nameOf(row.specializations);
    const missing: string[] = [];
    if (!row.programmes) missing.push("Programme");
    if (!row.batches) missing.push("Batch");
    if (!row.semesters) missing.push("Semester");
    if (!row.sections) missing.push("Section");
    if (specializationNeeded && !row.specialization_id) missing.push("Specialization");
    if (profile && typeof profile === "object" && "status" in profile && profile.status !== "ACTIVE") {
      missing.push("Active student profile");
    }

    return {
      studentProfileId: String(row.student_profile_id),
      studentName: String((profile as { full_name?: string } | null)?.full_name ?? "Student"),
      registerNumber: String((profile as { register_number?: string } | null)?.register_number ?? "—"),
      programme: nameOf(row.programmes),
      batch: nameOf(row.batches),
      semester: nameOf(row.semesters),
      section: nameOf(row.sections),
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
