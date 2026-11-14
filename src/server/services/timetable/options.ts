import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { SCHEDULING_READ_PAGE_CAP, shouldContinueBoundedRead } from "@/lib/academic-scheduling";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import { requireTimetableManager } from "@/server/authz/timetable-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listFacultyMappingOptions } from "@/server/services/academic-mapping/faculty-selector";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";

export async function listTimetableAssignmentOptions(scope?: { sectionId?: string }) {
  if (!isPublicSupabaseConfigured()) {
    return { masters: await listAcademicSelectOptions(), assignments: [], truncated: false };
  }
  await requireTimetableManager();
  const supabase = await createAuthenticatedServerClient();
  const faculty = await listFacultyMappingOptions();
  const data: Array<{
    id: string;
    faculty_profile_id: string;
    subject_id: string;
    programme_id: string;
    batch_id: string;
    semester_id: string;
    section_id: string;
    subjects: { name?: string; code?: string } | null;
  }> = [];
  let truncated = false;
  for (let page = 1; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
    const from = (page - 1) * MAX_PAGE_SIZE;
    let request = supabase
      .from("faculty_assignments")
      .select("id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, subjects(name, code)")
      .eq("status", "ACTIVE")
      .order("id", { ascending: true });
    if (scope?.sectionId) request = request.eq("section_id", scope.sectionId);
    const { data: pageRows, error } = await request.range(from, from + MAX_PAGE_SIZE - 1);
    if (error) {
      throw new AppError("INTERNAL_ERROR");
    }
    data.push(...((pageRows ?? []) as typeof data));
    const decision = shouldContinueBoundedRead({
      page,
      pageCap: SCHEDULING_READ_PAGE_CAP,
      pageCount: pageRows?.length ?? 0,
      pageSize: MAX_PAGE_SIZE,
      loaded: data.length,
      total: null,
    });
    truncated = decision.truncated;
    if (!decision.continue) break;
  }
  const facultyNames = new Map(faculty.map((row) => [row.facultyProfileId, `${row.employeeId} — ${row.fullName}`]));
  return {
    masters: await listAcademicSelectOptions(),
    truncated,
    assignments: data.map((row) => {
      const subject = row.subjects as { name?: string; code?: string } | null;
      const subjectName = `${subject?.code ?? ""} ${subject?.name ?? "Subject"}`.trim();
      const facultyName = facultyNames.get(row.faculty_profile_id) ?? "Faculty";
      return {
        id: row.id,
        facultyProfileId: row.faculty_profile_id,
        subjectId: row.subject_id,
        subjectName,
        facultyName,
        programmeId: row.programme_id,
        batchId: row.batch_id,
        semesterId: row.semester_id,
        sectionId: row.section_id,
        label: `${facultyName} · ${subjectName}`,
      };
    }),
  };
}
