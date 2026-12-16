import "server-only";

import { cache } from "react";
import { assertAssignmentHierarchy } from "@/lib/academic/hierarchy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  assignmentInputSchema,
  endAssignmentSchema,
  reactivateAssignmentSchema,
  updateAssignmentSchema,
  zodFieldErrors,
} from "@/lib/validation/academic-mapping";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertExpectedSoftDeskCampusScope } from "@/server/academics/assert-soft-desk-campus-scope";
import {
  assertCoordinatorAcademicScope,
  getFacultyAssignmentsFromSession,
  requireMappingManager,
} from "@/server/authz/academic-access";
import { requireActiveUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  assertFacultySelectableForMapping,
  listFacultyMappingOptions,
} from "@/server/services/academic-mapping/faculty-selector";
import { loadPlacementRefs } from "@/server/services/academic-mapping/refs";
import type {
  TeachingAssignmentRow,
  TeachingAssignmentsListQuery,
} from "@/lib/teaching-assignments";
import type { FacultyAssignment, MappingListQuery } from "@/types/academic-mapping";
import { hasAnyRole, isGlobalSuperAdminRole, type RoleCode } from "@/types/roles";
import { loadSuperAdminCampusView, resolveActorCampusIdForSession } from "@/server/services/campuses/access";

const OWN_ASSIGNMENT_LABEL_SELECT =
  "id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to, change_reason, created_at, updated_at, subjects(name, code), programmes(name, code), batches(name), semesters(name), sections(name)";

/** Avoid nested `batches → academic_years` embed (PGRST relationship fragility). Year labels resolved separately. */
const SUBJECT_LIST_SELECT =
  "id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to, change_reason, created_at, updated_at, subjects(name, code), programmes(name, code), batches(name, academic_year_id), semesters(name), sections(name, campus_id, campuses(name))";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

export async function listFacultyAssignments(query: MappingListQuery) {
  requireConfigured();
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const from = (query.page - 1) * query.pageSize;
  let request = supabase
    .from("faculty_assignments")
    .select(SUBJECT_LIST_SELECT, { count: "exact" })
    .eq("institution_id", session.user.institution_id)
    .order("updated_at", { ascending: false })
    .range(from, from + query.pageSize - 1);

  if (query.status !== "ALL") request = request.eq("status", query.status);
  if (query.programmeId) request = request.eq("programme_id", query.programmeId);
  if (query.batchId) request = request.eq("batch_id", query.batchId);
  if (query.semesterId) request = request.eq("semester_id", query.semesterId);
  if (query.sectionId) request = request.eq("section_id", query.sectionId);
  if (query.subjectId) request = request.eq("subject_id", query.subjectId);
  if (query.facultyProfileId) request = request.eq("faculty_profile_id", query.facultyProfileId);
  if (query.academicYearId) {
    request = request.eq("batches.academic_year_id", query.academicYearId);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Assignment list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const faculty = await listFacultyMappingOptions();
  const labels = new Map(faculty.map((row) => [row.facultyProfileId, row]));
  return {
    items: (data ?? []).map((row) => {
      const option = labels.get(String(row.faculty_profile_id));
      return {
        ...row,
        faculty_label: option ? `${option.employeeId} — ${option.fullName}` : "Faculty",
      };
    }),
    total: count ?? 0,
  };
}

export async function listOwnFacultyAssignments() {
  requireConfigured();
  await requireActiveUser();
  return getFacultyAssignmentsFromSession();
}

/** Request-scoped memoization of the caller's labeled ACTIVE assignments. */
export const listOwnFacultyAssignmentsLabeled = cache(async () => {
  requireConfigured();
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  const { data: profile } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!profile) return [];
  const { data, error } = await supabase
    .from("faculty_assignments")
    .select(OWN_ASSIGNMENT_LABEL_SELECT)
    .eq("faculty_profile_id", profile.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");
  return data ?? [];
});

export async function createFacultyAssignment(input: unknown, requestedInstitutionId?: string) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = assignmentInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const actorCampusId = await resolveActorCampusIdForSession(session);
  const supabase = await createAuthenticatedServerClient();
  const { data: sectionRow, error: sectionError } = await supabase
    .from("sections")
    .select("campus_id")
    .eq("id", parsed.data.sectionId)
    .maybeSingle();
  if (sectionError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!sectionRow || sectionRow.campus_id !== actorCampusId) {
    throw new AppError("FORBIDDEN", "That section belongs to another campus.");
  }

  await assertCoordinatorAcademicScope({
    programmeId: parsed.data.programmeId,
    batchId: parsed.data.batchId,
    semesterId: parsed.data.semesterId,
    sectionId: parsed.data.sectionId,
  });

  await assertFacultySelectableForMapping(parsed.data.facultyProfileId, actorCampusId);

  const refs = await loadPlacementRefs({
    ...parsed.data,
    subjectId: parsed.data.subjectId,
  });
  assertAssignmentHierarchy(institutionId, refs);

  const { data, error } = await supabase
    .from("faculty_assignments")
    .insert({
      institution_id: institutionId,
      faculty_profile_id: parsed.data.facultyProfileId,
      subject_id: parsed.data.subjectId,
      programme_id: parsed.data.programmeId,
      batch_id: parsed.data.batchId,
      semester_id: parsed.data.semesterId,
      section_id: parsed.data.sectionId,
      status: "ACTIVE",
      effective_from: parsed.data.effectiveFrom,
      effective_to: parsed.data.effectiveTo ?? null,
      change_reason: parsed.data.changeReason,
      created_by: session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "This exact active faculty assignment already exists.");
    }
    logger.error("Assignment create failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  await writeAuditLog({
    institutionId,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "FACULTY_ASSIGNMENT_CREATED",
    entityType: "FACULTY_ASSIGNMENT",
    entityId: data.id,
    after: {
      faculty_profile_id: data.faculty_profile_id,
      subject_id: data.subject_id,
      programme_id: data.programme_id,
      section_id: data.section_id,
    },
    reason: parsed.data.changeReason,
  });
  try {
    const { maybeNotifyAcademicUsers } = await import(
      "@/server/services/notifications/academics-notify"
    );
    await maybeNotifyAcademicUsers({
      eventKey: "SUBJECT_FACULTY_ASSIGNED",
      sourceEntityId: String(data.id),
      metadata: {
        facultyProfileId: data.faculty_profile_id,
        subjectId: data.subject_id,
        sectionId: data.section_id,
      },
    });
  } catch {
    // Notification failures must not roll back assignment creation.
  }

  return data as FacultyAssignment;
}

export async function endFacultyAssignment(input: unknown) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = endAssignmentSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("faculty_assignments")
    .select("*")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) {
    throw new AppError("NOT_FOUND", "Faculty assignment was not found.");
  }
  if (!hasAnyRole(session.roles, ["SUPER_ADMIN"])) {
    await assertCoordinatorAcademicScope({
      programmeId: before.programme_id,
      batchId: before.batch_id,
      semesterId: before.semester_id,
      sectionId: before.section_id,
    });
  }
  const actorCampusId = await resolveActorCampusIdForSession(session);
  await assertAssignmentCampusOwnership(supabase, before.section_id, session.roles, actorCampusId);
  if (before.status === "ENDED") {
    return before as FacultyAssignment;
  }

  const { countFuturePublishedForAssignment } = await import(
    "@/server/services/timetable/entries"
  );
  const futureCount = await countFuturePublishedForAssignment(before.id, parsed.data.effectiveTo);
  if (futureCount > 0) {
    throw new AppError(
      "CONFLICT",
      "This faculty assignment has future published timetable entries. Resolve or archive those timetable entries before ending the assignment.",
    );
  }

  const { data, error } = await supabase
    .from("faculty_assignments")
    .update({
      status: "ENDED",
      effective_to: parsed.data.effectiveTo,
      change_reason: parsed.data.changeReason,
      ended_by: session.user.id,
    })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "FACULTY_ASSIGNMENT_ENDED",
    entityType: "FACULTY_ASSIGNMENT",
    entityId: parsed.data.id,
    before: { status: before.status },
    after: { status: "ENDED" },
    reason: parsed.data.changeReason,
  });
  return data as FacultyAssignment;
}

async function assertAssignmentCampusOwnership(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  sectionId: string,
  roles: RoleCode[],
  actorCampusId: string,
) {
  if (isGlobalSuperAdminRole(roles)) return;
  const { data: sectionRow, error: sectionError } = await supabase
    .from("sections")
    .select("campus_id")
    .eq("id", sectionId)
    .maybeSingle();
  if (sectionError) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!sectionRow || sectionRow.campus_id !== actorCampusId) {
    throw new AppError("FORBIDDEN", "That assignment belongs to another campus.");
  }
}

export async function updateFacultyAssignment(input: unknown) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = updateAssignmentSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const actorCampusId = await resolveActorCampusIdForSession(session);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("faculty_assignments")
    .select("*")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) {
    throw new AppError("NOT_FOUND", "Faculty assignment was not found.");
  }
  await assertAssignmentCampusOwnership(supabase, before.section_id, session.roles, actorCampusId);
  if (!hasAnyRole(session.roles, ["SUPER_ADMIN"])) {
    await assertCoordinatorAcademicScope({
      programmeId: before.programme_id,
      batchId: before.batch_id,
      semesterId: before.semester_id,
      sectionId: before.section_id,
    });
  }
  if (before.status !== "ACTIVE") {
    throw new AppError(
      "CONFLICT",
      "Ended assignments cannot be edited directly. Reactivate this assignment first.",
    );
  }
  if (parsed.data.effectiveTo) {
    const { countFuturePublishedForAssignment } = await import(
      "@/server/services/timetable/entries"
    );
    const futureCount = await countFuturePublishedForAssignment(before.id, parsed.data.effectiveTo);
    if (futureCount > 0) {
      throw new AppError(
        "CONFLICT",
        "This faculty assignment has future published timetable entries. Resolve or archive those entries before setting an earlier end date.",
      );
    }
  }

  const { data, error } = await supabase
    .from("faculty_assignments")
    .update({
      effective_from: parsed.data.effectiveFrom,
      effective_to: parsed.data.effectiveTo ?? null,
      change_reason: parsed.data.changeReason,
    })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    logger.error("Assignment update failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "FACULTY_ASSIGNMENT_UPDATED",
    entityType: "FACULTY_ASSIGNMENT",
    entityId: parsed.data.id,
    before: {
      effective_from: before.effective_from,
      effective_to: before.effective_to,
      change_reason: before.change_reason,
    },
    after: {
      effective_from: data.effective_from,
      effective_to: data.effective_to,
      change_reason: data.change_reason,
    },
    reason: parsed.data.changeReason,
  });
  return data as FacultyAssignment;
}

export async function reactivateFacultyAssignment(input: unknown) {
  requireConfigured();
  const session = await requireMappingManager();
  const parsed = reactivateAssignmentSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const actorCampusId = await resolveActorCampusIdForSession(session);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("faculty_assignments")
    .select("*")
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) {
    throw new AppError("NOT_FOUND", "Faculty assignment was not found.");
  }
  await assertAssignmentCampusOwnership(supabase, before.section_id, session.roles, actorCampusId);
  if (!hasAnyRole(session.roles, ["SUPER_ADMIN"])) {
    await assertCoordinatorAcademicScope({
      programmeId: before.programme_id,
      batchId: before.batch_id,
      semesterId: before.semester_id,
      sectionId: before.section_id,
    });
  }
  if (before.status === "ACTIVE") {
    return before as FacultyAssignment;
  }
  await assertFacultySelectableForMapping(before.faculty_profile_id, actorCampusId);

  const { data, error } = await supabase
    .from("faculty_assignments")
    .update({
      status: "ACTIVE",
      effective_from: parsed.data.effectiveFrom ?? before.effective_from,
      effective_to: null,
      ended_by: null,
      change_reason: parsed.data.changeReason ?? before.change_reason,
    })
    .eq("id", parsed.data.id)
    .eq("institution_id", session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError(
        "CONFLICT",
        "An active assignment for this faculty, subject, and section already exists.",
      );
    }
    logger.error("Assignment reactivate failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles.includes("SUPER_ADMIN") ? "SUPER_ADMIN" : "FACULTY_COORDINATOR",
    action: "FACULTY_ASSIGNMENT_REACTIVATED",
    entityType: "FACULTY_ASSIGNMENT",
    entityId: parsed.data.id,
    before: { status: before.status, effective_to: before.effective_to },
    after: { status: "ACTIVE", effective_to: null },
    reason: parsed.data.changeReason,
  });
  return data as FacultyAssignment;
}

function nestedName(value: unknown, ...keys: string[]): string {
  let current: unknown = value;
  for (const key of keys) {
    if (!current || typeof current !== "object") return "—";
    current = (current as Record<string, unknown>)[key];
  }
  if (current == null || current === "") return "—";
  return String(current);
}

function mapSubjectRow(
  row: Record<string, unknown>,
  facultyLabel: string,
  yearNameById?: Map<string, string>,
): TeachingAssignmentRow {
  const academicYearId = nestedName(row.batches, "academic_year_id");
  const yearId = academicYearId === "—" ? null : academicYearId;
  return {
    id: `SUBJECT:${String(row.id)}`,
    recordId: String(row.id),
    assignmentType: "SUBJECT",
    status: row.status === "ENDED" ? "ENDED" : "ACTIVE",
    campusName: nestedName(row.sections, "campuses", "name"),
    programmeName: nestedName(row.programmes, "name"),
    academicYearName: yearId ? (yearNameById?.get(yearId) ?? "—") : "—",
    batchName: nestedName(row.batches, "name"),
    semesterName: nestedName(row.semesters, "name"),
    sectionName: nestedName(row.sections, "name"),
    subjectName: nestedName(row.subjects, "name"),
    facultyName: facultyLabel,
    effectiveFrom: (row.effective_from as string | null) ?? null,
    effectiveTo: (row.effective_to as string | null) ?? null,
    changeReason: (row.change_reason as string | null) ?? null,
    sectionId: String(row.section_id ?? "") || null,
    facultyProfileId: String(row.faculty_profile_id ?? "") || null,
    facultyUserId: null,
    programmeId: String(row.programme_id ?? "") || null,
    batchId: String(row.batch_id ?? "") || null,
    semesterId: String(row.semester_id ?? "") || null,
    subjectId: String(row.subject_id ?? "") || null,
    academicYearId: yearId,
    updatedAt: String(row.updated_at ?? row.created_at ?? ""),
  };
}

async function listSubjectTeachingRows(
  query: TeachingAssignmentsListQuery,
  expectedCampusId?: unknown,
): Promise<{ items: TeachingAssignmentRow[]; total: number }> {
  const session = await requireMappingManager();
  if (expectedCampusId !== undefined && expectedCampusId !== null) {
    await assertExpectedSoftDeskCampusScope(session, expectedCampusId);
  }
  const supabase = await createAuthenticatedServerClient();
  const from = (query.page - 1) * query.pageSize;
  const paginate = query.assignmentType === "SUBJECT";
  let campusId: string | null = null;
  if (isGlobalSuperAdminRole(session.roles)) {
    campusId = (await loadSuperAdminCampusView())?.selected?.id ?? null;
  } else if (session.activeCampusIds?.length === 1) {
    campusId = session.activeCampusIds[0] ?? null;
  } else {
    try {
      campusId = await resolveActorCampusIdForSession(session);
    } catch {
      return { items: [], total: 0 };
    }
  }

  const selectColumns = campusId
    ? SUBJECT_LIST_SELECT.replace("sections(name, campus_id, campuses(name))", "sections!inner(name, campus_id, campuses(name))")
    : SUBJECT_LIST_SELECT;

  let request = supabase
    .from("faculty_assignments")
    .select(selectColumns, { count: "exact" })
    .eq("institution_id", session.user.institution_id)
    .order("updated_at", { ascending: false });
  if (campusId) {
    request = request.eq("sections.campus_id", campusId);
  }

  if (paginate) {
    request = request.range(from, from + query.pageSize - 1);
  } else {
    request = request.limit(500);
  }

  if (query.status === "ACTIVE" || query.status === "ENDED") {
    request = request.eq("status", query.status);
  }
  if (query.programmeId) request = request.eq("programme_id", query.programmeId);
  if (query.batchId) request = request.eq("batch_id", query.batchId);
  if (query.semesterId) request = request.eq("semester_id", query.semesterId);
  if (query.sectionId) request = request.eq("section_id", query.sectionId);
  if (query.subjectId) request = request.eq("subject_id", query.subjectId);
  if (query.facultyProfileId) request = request.eq("faculty_profile_id", query.facultyProfileId);

  const { data, error, count } = await request;
  if (error) {
    logger.error("Teaching subject list failed", {
      code: error.code,
      message: error.message,
      details: error.details,
      hint: error.hint,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const faculty = await listFacultyMappingOptions(campusId);
  const labels = new Map(faculty.map((row) => [row.facultyProfileId, row]));
  const rawList = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const missingFacultyIds = [
    ...new Set(
      rawList
        .map((row) => String(row.faculty_profile_id ?? ""))
        .filter((id) => id && !labels.has(id)),
    ),
  ];
  if (missingFacultyIds.length > 0) {
    const { data: fallbackProfiles } = await supabase
      .from("faculty_profiles")
      .select("id, employee_id, full_name")
      .in("id", missingFacultyIds)
      .limit(missingFacultyIds.length);
    for (const profile of fallbackProfiles ?? []) {
      const pid = String(profile.id);
      labels.set(pid, {
        facultyProfileId: pid,
        employeeId: String(profile.employee_id ?? ""),
        fullName: String(profile.full_name ?? "Faculty"),
        department: null,
        designation: null,
        status: "ACTIVE",
      });
    }
  }

  const yearIds = [
    ...new Set(
      rawList
        .map((row) => nestedName(row.batches, "academic_year_id"))
        .filter((id) => id && id !== "—"),
    ),
  ];
  const yearNameById = new Map<string, string>();
  if (yearIds.length > 0) {
    const { data: years } = await supabase
      .from("academic_years")
      .select("id, name, code")
      .in("id", yearIds)
      .eq("institution_id", session.user.institution_id)
      .limit(yearIds.length);
    for (const year of years ?? []) {
      const id = String(year.id);
      const code = year.code ? String(year.code) : "";
      const name = String(year.name ?? "");
      yearNameById.set(id, code && name ? `${code} — ${name}` : name || code || "—");
    }
  }

  let items = rawList.map((row) => {
    const option = labels.get(String(row.faculty_profile_id));
    const label = option
      ? option.employeeId
        ? `${option.employeeId} — ${option.fullName}`
        : option.fullName
      : "Faculty";
    return mapSubjectRow(row, label, yearNameById);
  });

  if (query.academicYearId) {
    items = items.filter((row) => row.academicYearId === query.academicYearId);
  }
  if (query.search.trim()) {
    const term = query.search.trim().toLowerCase();
    items = items.filter((row) =>
      [
        row.facultyName,
        row.subjectName,
        row.programmeName,
        row.sectionName,
        row.batchName,
        row.campusName,
        row.academicYearName,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }

  return {
    items,
    total: query.academicYearId || query.search.trim() ? items.length : (count ?? items.length),
  };
}

async function listClassTeacherTeachingRows(
  query: TeachingAssignmentsListQuery,
): Promise<{ items: TeachingAssignmentRow[]; total: number }> {
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const campusId = await resolveActorCampusIdForSession(session);
  const from = (query.page - 1) * query.pageSize;
  const paginate = query.assignmentType === "CLASS_TEACHER";
  const ctStatus =
    query.status === "ENDED" ? "CLOSED" : query.status === "ACTIVE" ? "ACTIVE" : null;

  let request = supabase
    .from("section_class_teacher_assignments")
    .select(
      "id, section_id, faculty_user_id, status, effective_from, effective_to, sections!inner(id, name, campus_id, batch_id, semester_id, institution_id, campuses(name), batches(name, programme_id, academic_year_id, programmes(name, code)), semesters(name))",
      { count: "exact" },
    )
    .eq("sections.institution_id", session.user.institution_id)
    .eq("sections.campus_id", campusId)
    .order("effective_from", { ascending: false });

  if (ctStatus) request = request.eq("status", ctStatus);
  if (query.sectionId) request = request.eq("section_id", query.sectionId);
  if (paginate) {
    request = request.range(from, from + query.pageSize - 1);
  } else {
    request = request.limit(500);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Teaching class-teacher list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const userIds = [...new Set((data ?? []).map((row) => String(row.faculty_user_id)))];
  const nameByUser = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, full_name")
      .in("id", userIds)
      .limit(userIds.length);
    for (const user of users ?? []) {
      nameByUser.set(String(user.id), String(user.full_name ?? "Faculty"));
    }
    const { data: profiles } = await supabase
      .from("faculty_profiles")
      .select("user_id, employee_id, full_name")
      .in("user_id", userIds)
      .limit(userIds.length);
    for (const profile of profiles ?? []) {
      const userId = String(profile.user_id);
      const employee = profile.employee_id ? String(profile.employee_id) : "";
      const fullName = String(profile.full_name ?? nameByUser.get(userId) ?? "Faculty");
      nameByUser.set(userId, employee ? `${employee} — ${fullName}` : fullName);
    }
  }

  const ctYearIds = [
    ...new Set(
      (data ?? [])
        .map((row) => {
          const section = row.sections as unknown as Record<string, unknown> | null;
          const batch = (section?.batches ?? null) as Record<string, unknown> | null;
          return batch?.academic_year_id ? String(batch.academic_year_id) : "";
        })
        .filter(Boolean),
    ),
  ];
  const ctYearNameById = new Map<string, string>();
  if (ctYearIds.length > 0) {
    const { data: years } = await supabase
      .from("academic_years")
      .select("id, name, code")
      .in("id", ctYearIds)
      .eq("institution_id", session.user.institution_id)
      .limit(ctYearIds.length);
    for (const year of years ?? []) {
      const id = String(year.id);
      const code = year.code ? String(year.code) : "";
      const name = String(year.name ?? "");
      ctYearNameById.set(id, code && name ? `${code} — ${name}` : name || code || "—");
    }
  }

  let items: TeachingAssignmentRow[] = (data ?? []).map((row) => {
    const section = row.sections as unknown as Record<string, unknown> | null;
    const batch = (section?.batches ?? null) as Record<string, unknown> | null;
    const programme = (batch?.programmes ?? null) as Record<string, unknown> | null;
    const campus = (section?.campuses ?? null) as Record<string, unknown> | null;
    const semester = (section?.semesters ?? null) as Record<string, unknown> | null;
    const facultyUserId = String(row.faculty_user_id);
    const academicYearId = batch?.academic_year_id ? String(batch.academic_year_id) : null;
    return {
      id: `CLASS_TEACHER:${String(row.id)}`,
      recordId: String(row.id),
      assignmentType: "CLASS_TEACHER" as const,
      status: row.status === "CLOSED" ? ("CLOSED" as const) : ("ACTIVE" as const),
      campusName: String(campus?.name ?? "—"),
      programmeName: String(programme?.name ?? "—"),
      academicYearName: academicYearId ? (ctYearNameById.get(academicYearId) ?? "—") : "—",
      batchName: String(batch?.name ?? "—"),
      semesterName: String(semester?.name ?? "—"),
      sectionName: String(section?.name ?? "—"),
      subjectName: "—",
      facultyName: nameByUser.get(facultyUserId) ?? "Faculty",
      effectiveFrom: (row.effective_from as string | null) ?? null,
      effectiveTo: (row.effective_to as string | null) ?? null,
      sectionId: String(row.section_id),
      facultyProfileId: null,
      facultyUserId,
      programmeId: batch?.programme_id ? String(batch.programme_id) : null,
      batchId: section?.batch_id ? String(section.batch_id) : null,
      semesterId: section?.semester_id ? String(section.semester_id) : null,
      subjectId: null,
      academicYearId,
      updatedAt: String(row.effective_from ?? ""),
    };
  });

  if (query.programmeId) items = items.filter((row) => row.programmeId === query.programmeId);
  if (query.batchId) items = items.filter((row) => row.batchId === query.batchId);
  if (query.semesterId) items = items.filter((row) => row.semesterId === query.semesterId);
  if (query.academicYearId) {
    items = items.filter((row) => row.academicYearId === query.academicYearId);
  }
  if (query.subjectId || query.facultyProfileId) items = [];
  if (query.search.trim()) {
    const term = query.search.trim().toLowerCase();
    items = items.filter((row) =>
      [
        row.facultyName,
        row.programmeName,
        row.sectionName,
        row.batchName,
        row.campusName,
        row.academicYearName,
      ]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }

  const clientFiltered = Boolean(
    query.programmeId ||
      query.batchId ||
      query.semesterId ||
      query.academicYearId ||
      query.search.trim() ||
      query.subjectId ||
      query.facultyProfileId,
  );

  return {
    items,
    total: clientFiltered ? items.length : (count ?? items.length),
  };
}

/** Unified Teaching Assignments list over existing assignment tables (no new schema). */
export async function listTeachingAssignments(
  query: TeachingAssignmentsListQuery,
  options?: { expectedCampusId?: unknown },
): Promise<{
  items: TeachingAssignmentRow[];
  total: number;
}> {
  requireConfigured();
  const type = query.assignmentType ?? "ALL";

  if (type === "SUBJECT") return listSubjectTeachingRows(query, options?.expectedCampusId);
  if (type === "CLASS_TEACHER") {
    if (options?.expectedCampusId !== undefined && options?.expectedCampusId !== null) {
      const session = await requireMappingManager();
      await assertExpectedSoftDeskCampusScope(session, options.expectedCampusId);
    }
    return listClassTeacherTeachingRows(query);
  }

  const [subject, classTeacher] = await Promise.all([
    listSubjectTeachingRows({ ...query, assignmentType: "ALL" }, options?.expectedCampusId),
    listClassTeacherTeachingRows({ ...query, assignmentType: "ALL" }),
  ]);
  const merged = [...subject.items, ...classTeacher.items].sort((left, right) =>
    String(right.updatedAt).localeCompare(String(left.updatedAt)),
  );
  const from = (query.page - 1) * query.pageSize;
  return {
    items: merged.slice(from, from + query.pageSize),
    total: merged.length,
  };
}

