import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { requireAcademicRole } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listOwnFacultyAssignmentsLabeled } from "@/server/services/academic-mapping/assignments";
import { saveMarksDraft } from "@/server/services/academic-marks/service";
import type { AcademicAssessmentType } from "@/types/academic-assessments";
import type { AcademicMarkEntryStatus } from "@/types/academic-marks";

export type FacultyMarksRegisterScopeOption = {
  assignmentId: string;
  programmeId: string;
  programmeLabel: string;
  batchId: string;
  batchLabel: string;
  semesterId: string;
  semesterLabel: string;
  sectionId: string;
  sectionLabel: string;
  subjectId: string;
  subjectLabel: string;
};

export type MarksRegisterRosterStudent = {
  studentProfileId: string;
  registerNumber: string;
  studentName: string;
};

function embedLabel(value: unknown, fallback = "—"): string {
  const row = Array.isArray(value) ? value[0] : value;
  if (row && typeof row === "object") {
    const rec = row as { name?: string | null; code?: string | null };
    if (rec.name?.trim()) return rec.name.trim();
    if (rec.code?.trim()) return rec.code.trim();
  }
  return fallback;
}

export async function listFacultyMarksRegisterScopes(): Promise<FacultyMarksRegisterScopeOption[]> {
  await requireAcademicRole(["FACULTY"]);
  const rows = (await listOwnFacultyAssignmentsLabeled()) as Array<Record<string, unknown>>;
  const out: FacultyMarksRegisterScopeOption[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const assignmentId = String(row.id ?? "");
    const programmeId = String(row.programme_id ?? "");
    const batchId = String(row.batch_id ?? "");
    const semesterId = String(row.semester_id ?? "");
    const sectionId = String(row.section_id ?? "");
    const subjectId = String(row.subject_id ?? "");
    if (!assignmentId || !programmeId || !batchId || !semesterId || !sectionId || !subjectId) {
      continue;
    }
    const dedupe = `${programmeId}:${batchId}:${semesterId}:${sectionId}:${subjectId}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    out.push({
      assignmentId,
      programmeId,
      programmeLabel: embedLabel(row.programmes),
      batchId,
      batchLabel: embedLabel(row.batches),
      semesterId,
      semesterLabel: embedLabel(row.semesters),
      sectionId,
      sectionLabel: embedLabel(row.sections),
      subjectId,
      subjectLabel: embedLabel(row.subjects),
    });
  }
  return out;
}

export async function loadFacultyMarksRegisterRoster(assignmentId: string): Promise<{
  scope: FacultyMarksRegisterScopeOption;
  students: MarksRegisterRosterStudent[];
}> {
  const scopes = await listFacultyMarksRegisterScopes();
  const scope = scopes.find((item) => item.assignmentId === assignmentId);
  if (!scope) {
    throw new AppError("FORBIDDEN", "Selected subject/section is outside your teaching assignments.");
  }

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("student_academic_enrolments")
    .select("student_profile_id, student_profiles!inner(full_name, register_number)")
    .eq("programme_id", scope.programmeId)
    .eq("batch_id", scope.batchId)
    .eq("semester_id", scope.semesterId)
    .eq("section_id", scope.sectionId)
    .eq("status", "ACTIVE")
    .limit(500);

  if (error) {
    throw new AppError("INTERNAL_ERROR", "Authorized student roster could not be loaded.");
  }

  const students: MarksRegisterRosterStudent[] = [];
  const seen = new Set<string>();
  for (const row of data ?? []) {
    const studentProfileId = String(row.student_profile_id ?? "");
    if (!studentProfileId || seen.has(studentProfileId)) continue;
    seen.add(studentProfileId);
    const profRaw = row.student_profiles as
      | { full_name?: string; register_number?: string }
      | Array<{ full_name?: string; register_number?: string }>
      | null;
    const prof = Array.isArray(profRaw) ? profRaw[0] : profRaw;
    students.push({
      studentProfileId,
      registerNumber: String(prof?.register_number ?? "—"),
      studentName: String(prof?.full_name ?? "—"),
    });
  }
  students.sort(
    (a, b) =>
      a.registerNumber.localeCompare(b.registerNumber) ||
      a.studentName.localeCompare(b.studentName),
  );
  return { scope, students };
}

export async function createOrReuseMarksRegisterAndSaveDraft(input: {
  assignmentId: string;
  title: string;
  assessmentType: AcademicAssessmentType;
  maximumMarks: number;
  entries: Array<{
    studentProfileId: string;
    entryStatus: AcademicMarkEntryStatus;
    marksObtained: number | null;
    remarks: string | null;
  }>;
}): Promise<{ assessmentId: string; reused: boolean }> {
  const { scope } = await loadFacultyMarksRegisterRoster(input.assignmentId);
  const title = input.title.trim();
  if (title.length < 2 || title.length > 160) {
    throw new AppError("VALIDATION_ERROR", "Enter a marks register title (2–160 characters).");
  }
  if (!Number.isFinite(input.maximumMarks) || input.maximumMarks <= 0 || input.maximumMarks > 1000) {
    throw new AppError("VALIDATION_ERROR", "Maximum marks must be between 1 and 1000.");
  }

  const supabase = await createAuthenticatedServerClient();

  // Idempotency: reuse an existing completed register for the exact same class, subject, category, and title.
  const { data: existing } = await supabase
    .from("academic_assessments")
    .select("id, marks_status")
    .eq("programme_id", scope.programmeId)
    .eq("batch_id", scope.batchId)
    .eq("semester_id", scope.semesterId)
    .eq("section_id", scope.sectionId)
    .eq("subject_id", scope.subjectId)
    .eq("assessment_type", input.assessmentType)
    .eq("status", "COMPLETED")
    .ilike("title", title)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  let assessmentId = existing?.id ? String(existing.id) : "";
  const reused = Boolean(assessmentId);

  if (!assessmentId) {
    const now = Date.now();
    const startsAt = new Date(now - 5 * 60_000).toISOString();
    const endsAt = new Date(now - 60_000).toISOString();
    const created = await supabase.rpc("create_academic_assessment", {
      p_programme_id: scope.programmeId,
      p_batch_id: scope.batchId,
      p_semester_id: scope.semesterId,
      p_section_id: scope.sectionId,
      p_subject_id: scope.subjectId,
      p_title: title,
      p_assessment_type: input.assessmentType,
      p_starts_at: startsAt,
      p_ends_at: endsAt,
      p_maximum_marks: input.maximumMarks,
      p_instructions: "Created directly from Marks workspace.",
    });
    if (created.error || !created.data) {
      throw new AppError(
        "VALIDATION_ERROR",
        created.error?.message || "Marks register could not be created for this teaching assignment.",
      );
    }
    const createdRow = (Array.isArray(created.data) ? created.data[0] : created.data) as {
      id?: string;
    };
    assessmentId = String(createdRow?.id ?? "");
    if (!assessmentId) {
      throw new AppError("INTERNAL_ERROR", "Marks register ID was not returned.");
    }

    const scheduled = await supabase.rpc("schedule_academic_assessment", { p_id: assessmentId });
    if (scheduled.error) {
      throw new AppError("VALIDATION_ERROR", "Marks register could not be activated for entry.");
    }
    const completed = await supabase.rpc("complete_academic_assessment", { p_id: assessmentId });
    if (completed.error) {
      throw new AppError("VALIDATION_ERROR", "Marks register could not be opened for marks entry.");
    }
  }

  if (input.entries.length > 0) {
    const saved = await saveMarksDraft(assessmentId, input.entries);
    if (!saved.ok) {
      throw new AppError(
        saved.code === "FORBIDDEN" ? "FORBIDDEN" : "VALIDATION_ERROR",
        saved.message,
      );
    }
  }

  return { assessmentId, reused };
}
