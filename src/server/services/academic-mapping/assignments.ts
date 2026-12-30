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
import {
  ensureVerifiedTestScopeMemberships,
  resolveFacultyProfileUserId,
} from "@/server/identity/ensure-test-scope-membership";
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

/**
 * Flat faculty_assignments columns only.
 * Nested PostgREST embeds (subjects/programmes/batches/sections/campuses) caused
 * PostgreSQL 57014 statement timeouts under concurrent Academics desk load.
 * Labels are resolved in bounded follow-up queries.
 */
const SUBJECT_LIST_FLAT_SELECT =
  "id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to, change_reason, created_at, updated_at";

type TeachingLabelMaps = {
  programmeNameById: Map<string, string>;
  batchById: Map<string, { name: string; academicYearId: string | null }>;
  semesterNameById: Map<string, string>;
  sectionById: Map<string, { name: string; campusId: string | null; campusName: string }>;
  subjectNameById: Map<string, string>;
  yearNameById: Map<string, string>;
};

async function loadTeachingLabelMaps(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  rows: Array<Record<string, unknown>>,
): Promise<TeachingLabelMaps> {
  const programmeIds = [...new Set(rows.map((r) => String(r.programme_id ?? "")).filter(Boolean))];
  const batchIds = [...new Set(rows.map((r) => String(r.batch_id ?? "")).filter(Boolean))];
  const semesterIds = [...new Set(rows.map((r) => String(r.semester_id ?? "")).filter(Boolean))];
  const sectionIds = [...new Set(rows.map((r) => String(r.section_id ?? "")).filter(Boolean))];
  const subjectIds = [...new Set(rows.map((r) => String(r.subject_id ?? "")).filter(Boolean))];

  const [programmesRes, batchesRes, semestersRes, sectionsRes, subjectsRes] = await Promise.all([
    programmeIds.length
      ? supabase.from("programmes").select("id, name").in("id", programmeIds).limit(programmeIds.length)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
    batchIds.length
      ? supabase
          .from("batches")
          .select("id, name, academic_year_id")
          .in("id", batchIds)
          .limit(batchIds.length)
      : Promise.resolve({
          data: [] as Array<{ id: string; name: string | null; academic_year_id: string | null }>,
          error: null,
        }),
    semesterIds.length
      ? supabase.from("semesters").select("id, name").in("id", semesterIds).limit(semesterIds.length)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
    sectionIds.length
      ? supabase
          .from("sections")
          .select("id, name, campus_id")
          .in("id", sectionIds)
          .limit(sectionIds.length)
      : Promise.resolve({
          data: [] as Array<{ id: string; name: string | null; campus_id: string | null }>,
          error: null,
        }),
    subjectIds.length
      ? supabase.from("subjects").select("id, name").in("id", subjectIds).limit(subjectIds.length)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
  ]);

  if (programmesRes.error || batchesRes.error || semestersRes.error || sectionsRes.error || subjectsRes.error) {
    const code =
      programmesRes.error?.code ??
      batchesRes.error?.code ??
      semestersRes.error?.code ??
      sectionsRes.error?.code ??
      subjectsRes.error?.code;
    logger.error("Teaching assignment label resolve failed", { code });
    throw new AppError("INTERNAL_ERROR");
  }

  const campusIds = [
    ...new Set(
      (sectionsRes.data ?? [])
        .map((row) => (row.campus_id ? String(row.campus_id) : ""))
        .filter(Boolean),
    ),
  ];
  const campusNameById = new Map<string, string>();
  if (campusIds.length > 0) {
    const { data: campuses, error: campusError } = await supabase
      .from("campuses")
      .select("id, name")
      .in("id", campusIds)
      .limit(campusIds.length);
    if (campusError) {
      logger.error("Teaching assignment campus label resolve failed", { code: campusError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const campus of campuses ?? []) {
      campusNameById.set(String(campus.id), String(campus.name ?? "—"));
    }
  }

  const yearIds = [
    ...new Set(
      (batchesRes.data ?? [])
        .map((row) => (row.academic_year_id ? String(row.academic_year_id) : ""))
        .filter(Boolean),
    ),
  ];
  const yearNameById = new Map<string, string>();
  if (yearIds.length > 0) {
    const { data: years, error: yearError } = await supabase
      .from("academic_years")
      .select("id, name, code")
      .in("id", yearIds)
      .eq("institution_id", institutionId)
      .limit(yearIds.length);
    if (yearError) {
      logger.error("Teaching assignment year label resolve failed", { code: yearError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const year of years ?? []) {
      const id = String(year.id);
      const code = year.code ? String(year.code) : "";
      const name = String(year.name ?? "");
      yearNameById.set(id, code && name ? `${code} · ${name}` : name || code || "—");
    }
  }

  return {
    programmeNameById: new Map(
      (programmesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? "—")] as const),
    ),
    batchById: new Map(
      (batchesRes.data ?? []).map(
        (row) =>
          [
            String(row.id),
            {
              name: String(row.name ?? "—"),
              academicYearId: row.academic_year_id ? String(row.academic_year_id) : null,
            },
          ] as const,
      ),
    ),
    semesterNameById: new Map(
      (semestersRes.data ?? []).map((row) => [String(row.id), String(row.name ?? "—")] as const),
    ),
    sectionById: new Map(
      (sectionsRes.data ?? []).map((row) => {
        const campusId = row.campus_id ? String(row.campus_id) : null;
        return [
          String(row.id),
          {
            name: String(row.name ?? "—"),
            campusId,
            campusName: campusId ? (campusNameById.get(campusId) ?? "—") : "—",
          },
        ] as const;
      }),
    ),
    subjectNameById: new Map(
      (subjectsRes.data ?? []).map((row) => [String(row.id), String(row.name ?? "—")] as const),
    ),
    yearNameById,
  };
}

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export async function listFacultyAssignments(query: MappingListQuery) {
  requireConfigured();
  const session = await requireMappingManager();
  const supabase = await createAuthenticatedServerClient();
  const from = (query.page - 1) * query.pageSize;
  let request = supabase
    .from("faculty_assignments")
    .select(SUBJECT_LIST_FLAT_SELECT, { count: "exact" })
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
    const { data: yearBatches, error: yearBatchError } = await supabase
      .from("batches")
      .select("id")
      .eq("academic_year_id", query.academicYearId)
      .eq("institution_id", session.user.institution_id)
      .limit(2000);
    if (yearBatchError) {
      logger.error("Assignment list year filter failed", { code: yearBatchError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    const batchIds = (yearBatches ?? []).map((row) => String(row.id)).filter(Boolean);
    if (batchIds.length === 0) return { items: [], total: 0 };
    request = request.in("batch_id", batchIds);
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
        faculty_label: option ? `${option.employeeId} · ${option.fullName}` : "Faculty",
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

/** Request-scoped memoization of the caller's labeled ACTIVE assignments (scoped to selected campus). */
export const listOwnFacultyAssignmentsLabeled = cache(async () => {
  requireConfigured();
  const session = await requireActiveUser();
  const supabase = await createAuthenticatedServerClient();
  let campusId: string | null = null;
  try {
    campusId = await resolveActorCampusIdForSession(session);
  } catch {
    campusId = null;
  }
  const { data: profile } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("user_id", session.user.id)
    .maybeSingle();
  if (!profile) return [];
  let query = supabase
    .from("faculty_assignments")
    .select(
      campusId
        ? OWN_ASSIGNMENT_LABEL_SELECT.replace("sections(name)", "sections!inner(name, campus_id)")
        : OWN_ASSIGNMENT_LABEL_SELECT,
    )
    .eq("faculty_profile_id", profile.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (campusId) {
    query = query.eq("sections.campus_id", campusId);
  }
  const { data, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as unknown as Array<Record<string, unknown>>;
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

  const insertPayload: Record<string, unknown> = {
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
  };
  if (parsed.data.specializationId) {
    const { data: spec } = await supabase
      .from("specializations")
      .select("id, programme_id, institution_id")
      .eq("id", parsed.data.specializationId)
      .maybeSingle();
    if (
      !spec ||
      spec.institution_id !== institutionId ||
      spec.programme_id !== parsed.data.programmeId
    ) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Selected specialization does not belong to the chosen programme.",
      );
    }
    insertPayload.specialization_id = parsed.data.specializationId;
  }

  let { data, error } = await supabase
    .from("faculty_assignments")
    .insert(insertPayload)
    .select("*")
    .single();
  if (
    error &&
    insertPayload.specialization_id &&
    (error.code === "42703" || /specialization_id/i.test(error.message ?? ""))
  ) {
    delete insertPayload.specialization_id;
    ({ data, error } = await supabase
      .from("faculty_assignments")
      .insert(insertPayload)
      .select("*")
      .single());
  }
  if (error) {
    throwIfDataClassBlocked(error);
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

  const facultyUserId = await resolveFacultyProfileUserId(
    String(data.faculty_profile_id),
    supabase as unknown,
  );
  await ensureVerifiedTestScopeMemberships({
    scopeIds: [(data as { scope_id?: string | null }).scope_id ?? null],
    userIds: [facultyUserId],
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
  await assertAssignmentFacultyVisible(supabase, before.faculty_profile_id);
  if (before.status === "ENDED") {
    return before as FacultyAssignment;
  }
  if (parsed.data.effectiveTo < String(before.effective_from)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "The end date cannot be before the assignment start date.",
      { fieldErrors: { effectiveTo: "The end date cannot be before the assignment start date." } },
    );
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
    throwIfDataClassBlocked(error);
    if (error.code === "23514") {
      throw new AppError("VALIDATION_ERROR", "The end date cannot be before the assignment start date.");
    }
    logger.error("Assignment end failed", { code: error.code });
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

/** faculty_assignments_data_class_guard (20261228120000) rejects cross TEST/REAL writes. */
function throwIfDataClassBlocked(error: { message?: string | null }) {
  const message = error.message ?? "";
  if (message.includes("DATA_CLASS_FORBIDDEN") || message.includes("DATA_CLASS_MISMATCH")) {
    throw new AppError("FORBIDDEN", "This change was blocked by TEST/REAL data isolation.");
  }
}

/**
 * faculty_assignments RLS checks campus but not TEST/REAL data class. The faculty_profiles
 * restrictive select policy does, so a hidden profile means the assignment is out of scope.
 */
async function assertAssignmentFacultyVisible(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  facultyProfileId: string,
) {
  const { data, error } = await supabase
    .from("faculty_profiles")
    .select("id")
    .eq("id", facultyProfileId)
    .maybeSingle();
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("FORBIDDEN", "That assignment belongs to a faculty member outside your data scope.");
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
  await assertAssignmentFacultyVisible(supabase, before.faculty_profile_id);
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
    throwIfDataClassBlocked(error);
    if (error.code === "23514") {
      throw new AppError("VALIDATION_ERROR", "The end date cannot be before the start date.");
    }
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
    throwIfDataClassBlocked(error);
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
    before: {
      status: before.status,
      effective_from: before.effective_from,
      effective_to: before.effective_to,
    },
    after: { status: "ACTIVE", effective_from: data.effective_from, effective_to: null },
    reason: parsed.data.changeReason,
  });
  return data as FacultyAssignment;
}

function mapSubjectRow(
  row: Record<string, unknown>,
  facultyLabel: string,
  maps: TeachingLabelMaps,
): TeachingAssignmentRow {
  const batchId = String(row.batch_id ?? "") || null;
  const sectionId = String(row.section_id ?? "") || null;
  const programmeId = String(row.programme_id ?? "") || null;
  const semesterId = String(row.semester_id ?? "") || null;
  const subjectId = String(row.subject_id ?? "") || null;
  const batch = batchId ? maps.batchById.get(batchId) : undefined;
  const section = sectionId ? maps.sectionById.get(sectionId) : undefined;
  const yearId = batch?.academicYearId ?? null;
  return {
    id: `SUBJECT:${String(row.id)}`,
    recordId: String(row.id),
    assignmentType: "SUBJECT",
    status: row.status === "ENDED" ? "ENDED" : "ACTIVE",
    campusName: section?.campusName ?? "—",
    programmeName: programmeId ? (maps.programmeNameById.get(programmeId) ?? "—") : "—",
    academicYearName: yearId ? (maps.yearNameById.get(yearId) ?? "—") : "—",
    batchName: batch?.name ?? "—",
    semesterName: semesterId ? (maps.semesterNameById.get(semesterId) ?? "—") : "—",
    sectionName: section?.name ?? "—",
    subjectName: subjectId ? (maps.subjectNameById.get(subjectId) ?? "—") : "—",
    facultyName: facultyLabel,
    effectiveFrom: (row.effective_from as string | null) ?? null,
    effectiveTo: (row.effective_to as string | null) ?? null,
    changeReason: (row.change_reason as string | null) ?? null,
    sectionId,
    facultyProfileId: String(row.faculty_profile_id ?? "") || null,
    facultyUserId: null,
    programmeId,
    batchId,
    semesterId,
    subjectId,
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

  // Campus scope uses a minimal sections!inner(campus_id) filter only — no nested
  // campuses/programmes/batches embeds (those caused 57014 under desk load).
  const subjectSelect = campusId
    ? `${SUBJECT_LIST_FLAT_SELECT}, sections!inner(campus_id)`
    : SUBJECT_LIST_FLAT_SELECT;

  let request = supabase
    .from("faculty_assignments")
    .select(subjectSelect, { count: "exact" })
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

  const rawList = (data ?? []) as unknown as Array<Record<string, unknown>>;
  const [faculty, maps] = await Promise.all([
    listFacultyMappingOptions(campusId),
    loadTeachingLabelMaps(supabase, session.user.institution_id, rawList),
  ]);
  const labels = new Map(faculty.map((row) => [row.facultyProfileId, row]));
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

  let items = rawList.map((row) => {
    const option = labels.get(String(row.faculty_profile_id));
    const label = option
      ? option.employeeId
        ? `${option.employeeId} · ${option.fullName}`
        : option.fullName
      : "Faculty";
    return mapSubjectRow(row, label, maps);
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

  const { data: campusSections, error: campusSectionError } = await supabase
    .from("sections")
    .select("id, name, campus_id, batch_id, semester_id")
    .eq("institution_id", session.user.institution_id)
    .eq("campus_id", campusId)
    .limit(2000);
  if (campusSectionError) {
    logger.error("Teaching class-teacher section resolve failed", {
      code: campusSectionError.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const sectionRows = campusSections ?? [];
  if (sectionRows.length === 0) return { items: [], total: 0 };
  const campusSectionIds = sectionRows.map((row) => String(row.id)).filter(Boolean);
  const sectionMetaById = new Map(
    sectionRows.map((row) => [
      String(row.id),
      {
        name: String(row.name ?? "—"),
        campusId: row.campus_id ? String(row.campus_id) : null,
        batchId: row.batch_id ? String(row.batch_id) : null,
        semesterId: row.semester_id ? String(row.semester_id) : null,
      },
    ]),
  );

  let request = supabase
    .from("section_class_teacher_assignments")
    .select("id, section_id, faculty_user_id, status, effective_from, effective_to", {
      count: "exact",
    })
    .in("section_id", campusSectionIds)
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

  const assignmentRows = (data ?? []) as Array<Record<string, unknown>>;
  const userIds = [...new Set(assignmentRows.map((row) => String(row.faculty_user_id)).filter(Boolean))];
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
      nameByUser.set(userId, employee ? `${employee} · ${fullName}` : fullName);
    }
  }

  const batchIds = [
    ...new Set(
      [...sectionMetaById.values()]
        .map((row) => row.batchId ?? "")
        .filter(Boolean),
    ),
  ];
  const semesterIds = [
    ...new Set(
      [...sectionMetaById.values()]
        .map((row) => row.semesterId ?? "")
        .filter(Boolean),
    ),
  ];
  const [batchesRes, semestersRes, campusesRes] = await Promise.all([
    batchIds.length
      ? supabase
          .from("batches")
          .select("id, name, programme_id, academic_year_id")
          .in("id", batchIds)
          .limit(batchIds.length)
      : Promise.resolve({
          data: [] as Array<{
            id: string;
            name: string | null;
            programme_id: string | null;
            academic_year_id: string | null;
          }>,
          error: null,
        }),
    semesterIds.length
      ? supabase.from("semesters").select("id, name").in("id", semesterIds).limit(semesterIds.length)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
    supabase.from("campuses").select("id, name").eq("id", campusId).maybeSingle(),
  ]);
  if (batchesRes.error || semestersRes.error || campusesRes.error) {
    logger.error("Teaching class-teacher label resolve failed", {
      code: batchesRes.error?.code ?? semestersRes.error?.code ?? campusesRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const batchById = new Map(
    (batchesRes.data ?? []).map(
      (row) =>
        [
          String(row.id),
          {
            name: String(row.name ?? "—"),
            programmeId: row.programme_id ? String(row.programme_id) : null,
            academicYearId: row.academic_year_id ? String(row.academic_year_id) : null,
          },
        ] as const,
    ),
  );
  const semesterNameById = new Map(
    (semestersRes.data ?? []).map((row) => [String(row.id), String(row.name ?? "—")] as const),
  );
  const campusName = String(campusesRes.data?.name ?? "—");

  const programmeIds = [
    ...new Set(
      [...batchById.values()]
        .map((row) => row.programmeId ?? "")
        .filter(Boolean),
    ),
  ];
  const yearIds = [
    ...new Set(
      [...batchById.values()]
        .map((row) => row.academicYearId ?? "")
        .filter(Boolean),
    ),
  ];
  const [programmesRes, yearsRes] = await Promise.all([
    programmeIds.length
      ? supabase.from("programmes").select("id, name").in("id", programmeIds).limit(programmeIds.length)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
    yearIds.length
      ? supabase
          .from("academic_years")
          .select("id, name, code")
          .in("id", yearIds)
          .eq("institution_id", session.user.institution_id)
          .limit(yearIds.length)
      : Promise.resolve({
          data: [] as Array<{ id: string; name: string | null; code: string | null }>,
          error: null,
        }),
  ]);
  if (programmesRes.error || yearsRes.error) {
    logger.error("Teaching class-teacher programme/year resolve failed", {
      code: programmesRes.error?.code ?? yearsRes.error?.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const programmeNameById = new Map(
    (programmesRes.data ?? []).map((row) => [String(row.id), String(row.name ?? "—")] as const),
  );
  const yearNameById = new Map<string, string>();
  for (const year of yearsRes.data ?? []) {
    const id = String(year.id);
    const code = year.code ? String(year.code) : "";
    const name = String(year.name ?? "");
    yearNameById.set(id, code && name ? `${code} · ${name}` : name || code || "—");
  }

  let items: TeachingAssignmentRow[] = assignmentRows.map((row) => {
    const sectionId = String(row.section_id);
    const section = sectionMetaById.get(sectionId);
    const batch = section?.batchId ? batchById.get(section.batchId) : undefined;
    const facultyUserId = String(row.faculty_user_id);
    const academicYearId = batch?.academicYearId ?? null;
    const programmeId = batch?.programmeId ?? null;
    return {
      id: `CLASS_TEACHER:${String(row.id)}`,
      recordId: String(row.id),
      assignmentType: "CLASS_TEACHER" as const,
      status: row.status === "CLOSED" ? ("CLOSED" as const) : ("ACTIVE" as const),
      campusName,
      programmeName: programmeId ? (programmeNameById.get(programmeId) ?? "—") : "—",
      academicYearName: academicYearId ? (yearNameById.get(academicYearId) ?? "—") : "—",
      batchName: batch?.name ?? "—",
      semesterName: section?.semesterId
        ? (semesterNameById.get(section.semesterId) ?? "—")
        : "—",
      sectionName: section?.name ?? "—",
      subjectName: "—",
      facultyName: nameByUser.get(facultyUserId) ?? "Faculty",
      effectiveFrom: (row.effective_from as string | null) ?? null,
      effectiveTo: (row.effective_to as string | null) ?? null,
      sectionId,
      facultyProfileId: null,
      facultyUserId,
      programmeId,
      batchId: section?.batchId ?? null,
      semesterId: section?.semesterId ?? null,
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

