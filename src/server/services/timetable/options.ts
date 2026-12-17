import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { SCHEDULING_READ_PAGE_CAP, shouldContinueBoundedRead } from "@/lib/academic-scheduling";
import { MAX_PAGE_SIZE } from "@/lib/pagination";
import type { StaffTimetableOption } from "@/lib/timetable/staff-history";
import { requireTimetableManager } from "@/server/authz/timetable-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { resolveSetupCampus } from "@/server/services/academic-mapping/campus-setup";
import { resolveActorCampusIdForSession } from "@/server/services/campuses/access";
import { hasAnyRole, isGlobalSuperAdminRole, isModuleAdminRole } from "@/types/roles";

export async function listTimetableAssignmentOptions(scope?: { sectionId?: string }) {
  if (!isPublicSupabaseConfigured()) {
    return {
      masters: await listAcademicSelectOptions(),
      assignments: [],
      allAssignments: [],
      staffOptions: [] as StaffTimetableOption[],
      campusName: null as string | null,
      isAdmin: false,
      truncated: false,
    };
  }
  const session = await requireTimetableManager();
  const supabase = await createAuthenticatedServerClient();
  const isAdmin =
    isGlobalSuperAdminRole(session.roles) ||
    isModuleAdminRole(session.roles) ||
    hasAnyRole(session.roles, ["SUPER_ADMIN"]);
  let actorCampusId: string | null = null;
  try {
    actorCampusId = await resolveActorCampusIdForSession(session);
  } catch {
    actorCampusId = null;
  }
  const assignmentSelect = actorCampusId
    ? "id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, subjects(name, code), sections!inner(campus_id)"
    : "id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, subjects(name, code)";
  let firstPageReq = supabase
    .from("faculty_assignments")
    .select(assignmentSelect)
    .eq("status", "ACTIVE")
    .order("id", { ascending: true })
    .range(0, MAX_PAGE_SIZE - 1);
  if (actorCampusId) {
    firstPageReq = firstPageReq.eq("sections.campus_id", actorCampusId);
  }

  const [masters, setupCampus, firstPageRes] = await Promise.all([
    listAcademicSelectOptions(actorCampusId),
    resolveSetupCampus().catch(() => null),
    firstPageReq,
  ]);
  const campusName = setupCampus?.name ?? null;
  const faculty = masters.faculty;

  if (firstPageRes.error) {
    throw new AppError("INTERNAL_ERROR");
  }

  const rawRows: Array<{
    id: string;
    faculty_profile_id: string;
    subject_id: string;
    programme_id: string;
    batch_id: string;
    semester_id: string;
    section_id: string;
    subjects: { name?: string; code?: string } | null;
  }> = [...((firstPageRes.data ?? []) as unknown as Array<{
    id: string;
    faculty_profile_id: string;
    subject_id: string;
    programme_id: string;
    batch_id: string;
    semester_id: string;
    section_id: string;
    subjects: { name?: string; code?: string } | null;
  }>)];
  let truncated = false;
  const firstDecision = shouldContinueBoundedRead({
    page: 1,
    pageCap: SCHEDULING_READ_PAGE_CAP,
    pageCount: firstPageRes.data?.length ?? 0,
    pageSize: MAX_PAGE_SIZE,
    loaded: rawRows.length,
    total: null,
  });
  truncated = firstDecision.truncated;

  if (firstDecision.continue) {
    for (let page = 2; page <= SCHEDULING_READ_PAGE_CAP; page += 1) {
      const from = (page - 1) * MAX_PAGE_SIZE;
      let req = supabase
        .from("faculty_assignments")
        .select(assignmentSelect)
        .eq("status", "ACTIVE")
        .order("id", { ascending: true })
        .range(from, from + MAX_PAGE_SIZE - 1);
      if (actorCampusId) {
        req = req.eq("sections.campus_id", actorCampusId);
      }
      const { data: pageRows, error } = await req;
      if (error) {
        throw new AppError("INTERNAL_ERROR");
      }
      rawRows.push(...((pageRows ?? []) as unknown as typeof rawRows));
      const decision = shouldContinueBoundedRead({
        page,
        pageCap: SCHEDULING_READ_PAGE_CAP,
        pageCount: pageRows?.length ?? 0,
        pageSize: MAX_PAGE_SIZE,
        loaded: rawRows.length,
        total: null,
      });
      truncated = decision.truncated;
      if (!decision.continue) break;
    }
  }

  let sectionRows = scope?.sectionId
    ? rawRows.filter((row) => row.section_id === scope.sectionId)
    : rawRows;
  if (truncated && scope?.sectionId) {
    let targetedReq = supabase
      .from("faculty_assignments")
      .select(assignmentSelect)
      .eq("status", "ACTIVE")
      .eq("section_id", scope.sectionId)
      .order("id", { ascending: true })
      .limit(MAX_PAGE_SIZE);
    if (actorCampusId) {
      targetedReq = targetedReq.eq("sections.campus_id", actorCampusId);
    }
    const { data: targeted, error: targetedError } = await targetedReq;
    if (targetedError) throw new AppError("INTERNAL_ERROR");
    sectionRows = (targeted ?? []) as unknown as typeof rawRows;
  }

  const facultyNames = new Map(faculty.map((row) => [row.id, row.label]));
  const batchYearMap = new Map(
    masters.batches.map((b) => [b.id, b.academicYearId]),
  );
  const sectionYearMap = new Map(
    masters.sections.map((s) => [s.id, s.academicYearId]),
  );

  const mapAssignment = (row: (typeof rawRows)[number]) => {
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
      academicYearId:
        sectionYearMap.get(row.section_id) ?? batchYearMap.get(row.batch_id) ?? null,
      label: `${facultyName} · ${subjectName}`,
    };
  };

  const allAssignments = rawRows.map(mapAssignment);
  const assignments = scope?.sectionId ? sectionRows.map(mapAssignment) : allAssignments;

  const staffMap = new Map<
    string,
    {
      id: string;
      label: string;
      programmeIds: Set<string>;
      academicYearIds: Set<string>;
      sectionIds: Set<string>;
    }
  >();

  for (const row of allAssignments) {
    let entry = staffMap.get(row.facultyProfileId);
    if (!entry) {
      entry = {
        id: row.facultyProfileId,
        label: row.facultyName,
        programmeIds: new Set(),
        academicYearIds: new Set(),
        sectionIds: new Set(),
      };
      staffMap.set(row.facultyProfileId, entry);
    }
    if (row.programmeId) entry.programmeIds.add(row.programmeId);
    if (row.academicYearId) entry.academicYearIds.add(row.academicYearId);
    if (row.sectionId) entry.sectionIds.add(row.sectionId);
  }

  // Admins (non-coordinator-only) may also inspect campus faculty without current assignments;
  // Coordinators strictly see only faculty within their RLS-scoped assignments.
  if (isAdmin) {
    for (const f of faculty) {
      if (!staffMap.has(f.id)) {
        staffMap.set(f.id, {
          id: f.id,
          label: f.label,
          programmeIds: new Set(),
          academicYearIds: new Set(),
          sectionIds: new Set(),
        });
      }
    }
  }

  const staffOptions: StaffTimetableOption[] = [...staffMap.values()]
    .map((entry) => ({
      id: entry.id,
      label: entry.label,
      programmeIds: [...entry.programmeIds],
      academicYearIds: [...entry.academicYearIds],
      sectionIds: [...entry.sectionIds],
    }))
    .sort((a, b) => a.label.localeCompare(b.label));

  return {
    masters,
    truncated,
    assignments,
    allAssignments,
    staffOptions,
    campusName,
    isAdmin,
  };
}
