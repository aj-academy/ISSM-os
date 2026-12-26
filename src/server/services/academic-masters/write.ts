import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  buildProgrammeYearCohortLabels,
  decideProgrammeAcademicYearCohortLink,
  sectionsReferencingOtherProgrammeForYear,
  type CohortCandidate,
  type SectionCohortRef,
} from "@/lib/academic-year-cohort";
import {
  academicYearCreateInputSchema,
  academicYearInputSchema,
  archiveInputSchema,
  batchInputSchema,
  deleteMasterInputSchema,
  linkProgrammeAcademicYearSchema,
  programmeInputSchema,
  restoreMasterInputSchema,
  sectionInputSchema,
  semesterInputSchema,
  specializationInputSchema,
  subjectInputSchema,
  zodFieldErrors,
} from "@/lib/validation/academic-masters";
import { writeAuditLog } from "@/server/audit/write-audit";
import { assertCanManageAcademicMasters } from "@/server/authz/academic-masters";
import { requireActiveUser, type SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { DeletedAcademicSetupRecord, MasterEntityType } from "@/types/academic-masters";
import { masterStatusAuditAction } from "@/server/services/academic-masters/audit-actions";
import { mapMasterWriteError } from "@/server/services/academic-masters/db";
import {
  assertBatchAcademicYear,
  assertSectionCompatibility,
  assertSubjectSemester,
  resolveInstitutionId,
} from "@/server/services/academic-masters/hierarchy";
import {
  inheritSectionCampus,
  mapCampusSetupError,
  readClientCampusId,
  resolveSetupCampus,
  visibleInNormalSetupList,
} from "@/server/services/academic-mapping/campus-setup";
import {
  assertSharedMasterAvailableOnCampus,
  isMissingCampusRemovalRelation,
  isSharedMasterHiddenOnCampus,
  type SharedAcademicSetupEntity,
} from "@/server/services/academic-masters/campus-visibility";

type Client = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

async function requireManager() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const session = await requireActiveUser();
  assertCanManageAcademicMasters(session.roles);
  return session;
}

function parseOrThrow<T>(schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: import("zod").ZodError } }, input: unknown): T {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

async function audit(
  session: SessionUser,
  action: "MASTER_CREATED" | "MASTER_UPDATED" | "MASTER_ARCHIVED" | "MASTER_REACTIVATED",
  entityType: MasterEntityType,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action,
    entityType,
    entityId,
    before,
    after,
  });
}

function throwArchiveDependencyError(
  table: string,
  error: { code?: string; message?: string },
): never {
  logger.error("Archive dependency check failed", { table, code: error.code });
  mapCampusSetupError(error);
  mapMasterWriteError(error);
  throw new AppError(
    "FORBIDDEN",
    "You do not have permission to inspect dependent academic records for this archive.",
  );
}

async function countActive(
  supabase: Client,
  table: string,
  column: string,
  id: string,
) {
  const { count, error } = await supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq(column, id)
    .eq("status", "ACTIVE");
  if (error) {
    throwArchiveDependencyError(table, error);
  }
  return count ?? 0;
}

async function countByValuesAndStatus(
  supabase: Client,
  table: string,
  column: string,
  values: string[],
  statusFilter: { eq?: string; neq?: string },
) {
  if (values.length === 0) return 0;
  let query = supabase
    .from(table)
    .select("id", { count: "exact", head: true })
    .in(column, values);
  if (statusFilter.eq) {
    query = query.eq("status", statusFilter.eq);
  }
  if (statusFilter.neq) {
    query = query.neq("status", statusFilter.neq);
  }
  const { count, error } = await query;
  if (error) {
    throwArchiveDependencyError(table, error);
  }
  return count ?? 0;
}

async function archiveUnusedLinkedBatches(
  session: SessionUser,
  supabase: Client,
  filterColumn: "academic_year_id" | "programme_id",
  parentId: string,
  parentLabel: string,
  options?: { dryRun?: boolean },
) {
  const { data: activeBatches, error } = await supabase
    .from("batches")
    .select("id")
    .eq("institution_id", session.user.institution_id)
    .eq(filterColumn, parentId)
    .eq("status", "ACTIVE");
  if (error) {
    logger.error("Linked batch lookup failed during archive", { filterColumn, code: error.code });
    mapCampusSetupError(error);
    mapMasterWriteError(error);
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to inspect linked programme cohorts for this archive.",
    );
  }
  const batchIds = (activeBatches ?? []).map((row) => String(row.id));
  if (batchIds.length === 0) return;

  const [activeSections, activeEnrolments, activeAssignments] = await Promise.all([
    countByValuesAndStatus(supabase, "sections", "batch_id", batchIds, { eq: "ACTIVE" }),
    countByValuesAndStatus(supabase, "student_academic_enrolments", "batch_id", batchIds, { eq: "ACTIVE" }),
    countByValuesAndStatus(supabase, "faculty_assignments", "batch_id", batchIds, { eq: "ACTIVE" }),
  ]);

  if (activeSections > 0) {
    throw new AppError(
      "CONFLICT",
      `Cannot archive this ${parentLabel} while ${activeSections} active section${activeSections === 1 ? "" : "s"} still exist. Archive those sections first.`,
    );
  }
  if (activeEnrolments > 0) {
    throw new AppError(
      "CONFLICT",
      `Cannot archive this ${parentLabel} while ${activeEnrolments} active student enrolment${activeEnrolments === 1 ? "" : "s"} still reference it.`,
    );
  }
  if (activeAssignments > 0) {
    throw new AppError(
      "CONFLICT",
      `Cannot archive this ${parentLabel} while ${activeAssignments} active faculty assignment${activeAssignments === 1 ? "" : "s"} still reference it.`,
    );
  }

  if (options?.dryRun) return;

  const { error: batchArchiveError } = await supabase
    .from("batches")
    .update({ status: "ARCHIVED", updated_by: session.user.id })
    .in("id", batchIds)
    .eq("institution_id", session.user.institution_id);
  if (batchArchiveError) {
    mapCampusSetupError(batchArchiveError);
    mapMasterWriteError(batchArchiveError);
  }
}

export async function createProgramme(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseOrThrow(programmeInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("programmes")
    .insert({
      institution_id: institutionId,
      code: data.code,
      name: data.name,
      description: data.description,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, code, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_CREATED", "PROGRAMME", row!.id, null, row ?? undefined);
  return row;
}

export async function updateProgramme(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(programmeInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("programmes")
    .select("id, code, name, description, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "Programme was not found.");
  const { data: row, error } = await supabase
    .from("programmes")
    .update({
      code: data.code,
      name: data.name,
      description: data.description,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, code, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_UPDATED", "PROGRAMME", id, before, row ?? undefined);
  return row;
}

export async function setProgrammeStatus(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(archiveInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  if (data.nextStatus === "ARCHIVED") {
    const [semesters, subjects, specializations] = await Promise.all([
      countActive(supabase, "semesters", "programme_id", data.id),
      countActive(supabase, "subjects", "programme_id", data.id),
      countActive(supabase, "specializations", "programme_id", data.id),
    ]);
    if (semesters > 0 || subjects > 0 || specializations > 0) {
      throw new AppError(
        "CONFLICT",
        "Cannot archive this programme while active semesters, subjects, or specializations exist. Archive them first.",
      );
    }
    // Validate linked cohorts first; archive the programme, then unused cohorts.
    await archiveUnusedLinkedBatches(session, supabase, "programme_id", data.id, "programme", {
      dryRun: true,
    });
    const row = await setStatus(session, supabase, "programmes", "PROGRAMME", data.id, data.nextStatus);
    await archiveUnusedLinkedBatches(session, supabase, "programme_id", data.id, "programme");
    return row;
  }
  return setStatus(session, supabase, "programmes", "PROGRAMME", data.id, data.nextStatus);
}

async function loadProgrammeYearCohortCandidates(
  supabase: Client,
  input: { institutionId: string; programmeId: string; academicYearId: string; campusId: string },
): Promise<CohortCandidate[]> {
  const { data, error } = await supabase
    .from("batches")
    .select("id, status, programme_id, academic_year_id, campus_id, name")
    .eq("institution_id", input.institutionId)
    .eq("programme_id", input.programmeId)
    .eq("academic_year_id", input.academicYearId)
    .eq("campus_id", input.campusId)
    .limit(20);
  if (error) {
    logger.error("Programme–year cohort lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Programme cohort could not be verified.");
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    status: String(row.status ?? "ACTIVE"),
    programmeId: String(row.programme_id),
    academicYearId: row.academic_year_id ? String(row.academic_year_id) : null,
    campusId: row.campus_id ? String(row.campus_id) : null,
    name: row.name ? String(row.name) : null,
  }));
}

async function loadSectionCohortRefsForYear(
  supabase: Client,
  input: { institutionId: string; academicYearId: string; campusId: string },
): Promise<SectionCohortRef[]> {
  const { data: batches, error: batchError } = await supabase
    .from("batches")
    .select("id, programme_id, academic_year_id, campus_id")
    .eq("institution_id", input.institutionId)
    .eq("academic_year_id", input.academicYearId)
    .eq("campus_id", input.campusId)
    .limit(50);
  if (batchError) {
    logger.error("Section cohort batch lookup failed", { code: batchError.code });
    throw new AppError("INTERNAL_ERROR", "Existing sections could not be verified.");
  }
  const batchRows = batches ?? [];
  if (batchRows.length === 0) return [];
  const batchIds = batchRows.map((row) => String(row.id));
  const byId = new Map(
    batchRows.map((row) => [
      String(row.id),
      {
        programmeId: row.programme_id ? String(row.programme_id) : null,
        academicYearId: row.academic_year_id ? String(row.academic_year_id) : null,
        campusId: row.campus_id ? String(row.campus_id) : null,
      },
    ]),
  );
  const { data: sections, error: sectionError } = await supabase
    .from("sections")
    .select("id, name, batch_id, campus_id, status")
    .eq("institution_id", input.institutionId)
    .eq("campus_id", input.campusId)
    .eq("status", "ACTIVE")
    .in("batch_id", batchIds)
    .limit(200);
  if (sectionError) {
    logger.error("Section cohort lookup failed", { code: sectionError.code });
    throw new AppError("INTERNAL_ERROR", "Existing sections could not be verified.");
  }
  return (sections ?? []).map((row) => {
    const batch = byId.get(String(row.batch_id));
    return {
      id: String(row.id),
      name: String(row.name ?? "Section"),
      batchId: String(row.batch_id),
      batchProgrammeId: batch?.programmeId ?? null,
      batchAcademicYearId: batch?.academicYearId ?? null,
      batchCampusId: batch?.campusId ?? null,
    };
  });
}

/**
 * Ensure one campus cohort for programme + academic year.
 * Explicit repair / create path — never auto-runs on app init.
 */
export async function ensureProgrammeAcademicYearCohort(input: {
  session: SessionUser;
  supabase: Client;
  institutionId: string;
  programmeId: string;
  academicYearId: string;
  academicYearCode: string;
  academicYearName: string;
  campusId: string;
  campusCode: string;
  mode: "create" | "link";
}) {
  const { data: programme } = await input.supabase
    .from("programmes")
    .select("id, code, name, institution_id, status")
    .eq("id", input.programmeId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (!programme || programme.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Select an active programme.", {
      fieldErrors: { programmeId: "Select an active programme." },
    });
  }

  const candidates = await loadProgrammeYearCohortCandidates(input.supabase, {
    institutionId: input.institutionId,
    programmeId: programme.id,
    academicYearId: input.academicYearId,
    campusId: input.campusId,
  });
  const decision = decideProgrammeAcademicYearCohortLink(candidates, {
    programmeId: programme.id,
    academicYearId: input.academicYearId,
    campusId: input.campusId,
  });

  if (decision.action === "refuse") {
    throw new AppError(
      "VALIDATION_ERROR",
      decision.reason === "ambiguous_active"
        ? `Multiple active batches (${decision.count}) already link this programme and academic year on the campus. Resolve duplicates in Academic Setup before linking again.`
        : `Multiple archived batches (${decision.count}) match this programme and academic year. Resolve them in Academic Setup before linking.`,
      { fieldErrors: { programmeId: "Ambiguous programme–year cohort mapping." } },
    );
  }

  if (input.mode === "link") {
    const otherSections = sectionsReferencingOtherProgrammeForYear(
      await loadSectionCohortRefsForYear(input.supabase, {
        institutionId: input.institutionId,
        academicYearId: input.academicYearId,
        campusId: input.campusId,
      }),
      {
        academicYearId: input.academicYearId,
        campusId: input.campusId,
        programmeId: programme.id,
      },
    );
    if (otherSections.length > 0) {
      // Informational only — other-programme sections keep their existing batch_id FKs.
      logger.info("Programme–year link: sections already use another programme cohort", {
        academicYearId: input.academicYearId,
        otherSectionCount: otherSections.length,
      });
    }
  }

  if (decision.action === "reuse") {
    return { batchId: decision.batchId, created: false, reactivated: false };
  }

  if (decision.action === "reactivate") {
    const { data: before } = await input.supabase
      .from("batches")
      .select("id, name, programme_id, status")
      .eq("id", decision.batchId)
      .maybeSingle();
    const { data: row, error } = await input.supabase
      .from("batches")
      .update({ status: "ACTIVE", updated_by: input.session.user.id })
      .eq("id", decision.batchId)
      .eq("institution_id", input.institutionId)
      .select("id, name, programme_id, status")
      .single();
    if (error) {
      mapCampusSetupError(error);
      mapMasterWriteError(error);
    }
    await audit(
      input.session,
      "MASTER_REACTIVATED",
      "BATCH",
      decision.batchId,
      before ?? undefined,
      row ?? undefined,
    );
    return { batchId: decision.batchId, created: false, reactivated: true };
  }

  const labels = buildProgrammeYearCohortLabels({
    campusCode: input.campusCode,
    programmeCode: String(programme.code),
    academicYearName: input.academicYearName,
    academicYearCode: input.academicYearCode,
  });
  const { data: cohort, error: cohortError } = await input.supabase
    .from("batches")
    .insert({
      institution_id: input.institutionId,
      programme_id: programme.id,
      academic_year_id: input.academicYearId,
      campus_id: input.campusId,
      name: labels.name,
      code: labels.code,
      created_by: input.session.user.id,
      updated_by: input.session.user.id,
    })
    .select("id, name, programme_id, status")
    .single();
  if (cohortError) {
    mapCampusSetupError(cohortError);
    mapMasterWriteError(cohortError);
  }
  await audit(input.session, "MASTER_CREATED", "BATCH", cohort!.id, null, cohort ?? undefined);
  return { batchId: cohort!.id, created: true, reactivated: false };
}

export async function createAcademicYear(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseOrThrow(academicYearCreateInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("academic_years")
    .insert({
      institution_id: institutionId,
      code: data.code,
      name: data.name,
      starts_on: data.startsOn,
      ends_on: data.endsOn,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, code, name, starts_on, ends_on, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }

  await ensureProgrammeAcademicYearCohort({
    session,
    supabase,
    institutionId,
    programmeId: data.programmeId,
    academicYearId: row!.id,
    academicYearCode: data.code,
    academicYearName: data.name,
    campusId: setupCampus.id,
    campusCode: setupCampus.code || "CAMPUS",
    mode: "create",
  });

  await audit(session, "MASTER_CREATED", "ACADEMIC_YEAR", row!.id, null, row ?? undefined);
  return row;
}

/**
 * Authorized repair: link an existing academic year to a programme cohort on the active campus.
 * Requires explicit confirm=link-programme-cohort. Does not create duplicate years.
 */
export async function linkProgrammeToAcademicYear(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(linkProgrammeAcademicYearSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: year } = await supabase
    .from("academic_years")
    .select("id, code, name, status")
    .eq("id", data.academicYearId)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!year) throw new AppError("NOT_FOUND", "Academic year was not found.");
  if (year.status !== "ACTIVE") {
    throw new AppError("VALIDATION_ERROR", "Activate the academic year before linking a programme.", {
      fieldErrors: { academicYearId: "Academic year must be active." },
    });
  }

  const result = await ensureProgrammeAcademicYearCohort({
    session,
    supabase,
    institutionId: session.user.institution_id,
    programmeId: data.programmeId,
    academicYearId: year.id,
    academicYearCode: String(year.code),
    academicYearName: String(year.name),
    campusId: setupCampus.id,
    campusCode: setupCampus.code || "CAMPUS",
    mode: "link",
  });

  return {
    academicYearId: year.id,
    programmeId: data.programmeId,
    batchId: result.batchId,
    created: result.created,
    reactivated: result.reactivated,
  };
}

export async function updateAcademicYear(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(academicYearInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("academic_years")
    .select("id, code, name, starts_on, ends_on, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const { data: row, error } = await supabase
    .from("academic_years")
    .update({
      code: data.code,
      name: data.name,
      starts_on: data.startsOn,
      ends_on: data.endsOn,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, code, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_UPDATED", "ACADEMIC_YEAR", id, before, row ?? undefined);
  return row;
}

export async function setAcademicYearStatus(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(archiveInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  if (data.nextStatus === "ARCHIVED") {
    await archiveUnusedLinkedBatches(
      session,
      supabase,
      "academic_year_id",
      data.id,
      "academic year",
      { dryRun: true },
    );
    const row = await setStatus(
      session,
      supabase,
      "academic_years",
      "ACADEMIC_YEAR",
      data.id,
      data.nextStatus,
    );
    await archiveUnusedLinkedBatches(
      session,
      supabase,
      "academic_year_id",
      data.id,
      "academic year",
    );
    return row;
  }
  return setStatus(session, supabase, "academic_years", "ACADEMIC_YEAR", data.id, data.nextStatus);
}

export async function createBatch(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseOrThrow(batchInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const [{ data: programme }, yearResult] = await Promise.all([
    supabase.from("programmes").select("id, institution_id, status").eq("id", data.programmeId).maybeSingle(),
    data.academicYearId
      ? supabase
          .from("academic_years")
          .select("id, institution_id, status")
          .eq("id", data.academicYearId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  assertBatchAcademicYear(institutionId, programme, yearResult.data);
  await assertSharedMasterAvailableOnCampus({
    entity: "PROGRAMME",
    id: data.programmeId,
    campusId: setupCampus.id,
    label: "Programme",
  });
  if (data.academicYearId) {
    await assertSharedMasterAvailableOnCampus({
      entity: "ACADEMIC_YEAR",
      id: data.academicYearId,
      campusId: setupCampus.id,
      label: "Academic year",
    });
  }
  const { data: row, error } = await supabase
    .from("batches")
    .insert({
      institution_id: institutionId,
      programme_id: data.programmeId,
      academic_year_id: data.academicYearId,
      campus_id: setupCampus.id,
      name: data.name,
      code: data.code,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, name, programme_id, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_CREATED", "BATCH", row!.id, null, row ?? undefined);
  return row;
}

export async function updateBatch(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(batchInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("batches")
    .select("id, name, code, programme_id, academic_year_id, campus_id, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "That cohort was not found.");
  if (!visibleInNormalSetupList(before.campus_id, setupCampus.id)) {
    throw new AppError("FORBIDDEN", "That cohort belongs to another campus.");
  }
  const [{ data: programme }, yearResult] = await Promise.all([
    supabase.from("programmes").select("id, institution_id, status").eq("id", data.programmeId).maybeSingle(),
    data.academicYearId
      ? supabase
          .from("academic_years")
          .select("id, institution_id, status")
          .eq("id", data.academicYearId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  assertBatchAcademicYear(session.user.institution_id, programme, yearResult.data);
  const { data: row, error } = await supabase
    .from("batches")
    .update({
      programme_id: data.programmeId,
      academic_year_id: data.academicYearId,
      name: data.name,
      code: data.code,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_UPDATED", "BATCH", id, before, row ?? undefined);
  return row;
}

export async function setBatchStatus(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(archiveInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("batches")
    .select("id, campus_id, status")
    .eq("id", data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "That cohort was not found.");
  if (!visibleInNormalSetupList(before.campus_id, setupCampus.id)) {
    throw new AppError("FORBIDDEN", "That cohort belongs to another campus.");
  }
  if (data.nextStatus === "ARCHIVED") {
    const [sections, enrolments, assignments] = await Promise.all([
      countActive(supabase, "sections", "batch_id", data.id),
      countActive(supabase, "student_academic_enrolments", "batch_id", data.id),
      countActive(supabase, "faculty_assignments", "batch_id", data.id),
    ]);
    if (sections > 0) {
      throw new AppError("CONFLICT", "Archive active sections in this batch first.");
    }
    if (enrolments > 0) {
      throw new AppError("CONFLICT", "Cannot archive this batch while active student enrolments exist.");
    }
    if (assignments > 0) {
      throw new AppError("CONFLICT", "Cannot archive this batch while active faculty assignments exist.");
    }
  }
  return setStatus(session, supabase, "batches", "BATCH", data.id, data.nextStatus);
}

export async function createSemester(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseOrThrow(semesterInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: programme } = await supabase
    .from("programmes")
    .select("id, institution_id, status")
    .eq("id", data.programmeId)
    .maybeSingle();
  assertBatchAcademicYear(institutionId, programme, null);
  await assertSharedMasterAvailableOnCampus({
    entity: "PROGRAMME",
    id: data.programmeId,
    campusId: setupCampus.id,
    label: "Programme",
  });
  const { data: row, error } = await supabase
    .from("semesters")
    .insert({
      institution_id: institutionId,
      programme_id: data.programmeId,
      name: data.name,
      sequence_no: data.sequenceNo,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, name, sequence_no, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_CREATED", "SEMESTER", row!.id, null, row ?? undefined);
  return row;
}

export async function updateSemester(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(semesterInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("semesters")
    .select("id, name, sequence_no, programme_id, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const { data: programme } = await supabase
    .from("programmes")
    .select("id, institution_id, status")
    .eq("id", data.programmeId)
    .maybeSingle();
  assertBatchAcademicYear(session.user.institution_id, programme, null);
  const { data: row, error } = await supabase
    .from("semesters")
    .update({
      programme_id: data.programmeId,
      name: data.name,
      sequence_no: data.sequenceNo,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_UPDATED", "SEMESTER", id, before, row ?? undefined);
  return row;
}

export async function setSemesterStatus(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(archiveInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  if (data.nextStatus === "ARCHIVED") {
    const dependents =
      (await countActive(supabase, "sections", "semester_id", data.id)) +
      (await countActive(supabase, "subjects", "semester_id", data.id));
    if (dependents > 0) {
      throw new AppError("VALIDATION_ERROR", "Archive active sections and subjects that use this semester first.");
    }
  }
  return setStatus(session, supabase, "semesters", "SEMESTER", data.id, data.nextStatus);
}

export async function createSection(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseOrThrow(sectionInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const [{ data: batch }, { data: semester }] = await Promise.all([
    supabase
      .from("batches")
      .select("id, institution_id, programme_id, status, campus_id")
      .eq("id", data.batchId)
      .maybeSingle(),
    supabase.from("semesters").select("id, institution_id, programme_id, status").eq("id", data.semesterId).maybeSingle(),
  ]);
  assertSectionCompatibility(institutionId, batch, semester);
  if (data.semesterId) {
    await assertSharedMasterAvailableOnCampus({
      entity: "SEMESTER",
      id: data.semesterId,
      campusId: setupCampus.id,
      label: "Semester",
    });
  }
  const campusId = inheritSectionCampus({
    actorCampusId: setupCampus.id,
    batchCampusId: batch?.campus_id ?? null,
    clientCampusId: readClientCampusId(input),
  });
  const { data: row, error } = await supabase
    .from("sections")
    .insert({
      institution_id: institutionId,
      batch_id: data.batchId,
      semester_id: data.semesterId,
      campus_id: campusId,
      name: data.name,
      code: data.code,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_CREATED", "SECTION", row!.id, null, row ?? undefined);
  return row;
}

export async function updateSection(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(sectionInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("sections")
    .select("id, name, code, batch_id, semester_id, campus_id, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "That section was not found.");
  if (!visibleInNormalSetupList(before.campus_id, setupCampus.id)) {
    throw new AppError("FORBIDDEN", "That section belongs to another campus.");
  }
  const [{ data: batch }, { data: semester }] = await Promise.all([
    supabase
      .from("batches")
      .select("id, institution_id, programme_id, status, campus_id")
      .eq("id", data.batchId)
      .maybeSingle(),
    supabase.from("semesters").select("id, institution_id, programme_id, status").eq("id", data.semesterId).maybeSingle(),
  ]);
  assertSectionCompatibility(session.user.institution_id, batch, semester);
  const campusId = inheritSectionCampus({
    actorCampusId: setupCampus.id,
    batchCampusId: batch?.campus_id ?? null,
    clientCampusId: readClientCampusId(input),
  });
  const { data: row, error } = await supabase
    .from("sections")
    .update({
      batch_id: data.batchId,
      semester_id: data.semesterId,
      campus_id: campusId,
      name: data.name,
      code: data.code,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_UPDATED", "SECTION", id, before, row ?? undefined);
  return row;
}

export async function setSectionStatus(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(archiveInputSchema, input);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("sections")
    .select("id, campus_id, status")
    .eq("id", data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND", "That section was not found.");
  if (!visibleInNormalSetupList(before.campus_id, setupCampus.id)) {
    throw new AppError("FORBIDDEN", "That section belongs to another campus.");
  }
  if (data.nextStatus === "ARCHIVED") {
    const [enrolments, assignments, classTeachers, timetableEntries] = await Promise.all([
      countActive(supabase, "student_academic_enrolments", "section_id", data.id),
      countActive(supabase, "faculty_assignments", "section_id", data.id),
      countActive(supabase, "section_class_teacher_assignments", "section_id", data.id),
      countByValuesAndStatus(supabase, "timetable_entries", "section_id", [data.id], {
        neq: "ARCHIVED",
      }),
    ]);
    if (enrolments > 0) {
      throw new AppError(
        "CONFLICT",
        `Cannot archive this section while ${enrolments} active student enrolment${enrolments === 1 ? "" : "s"} exist. Move or close them first.`,
      );
    }
    if (assignments > 0) {
      throw new AppError(
        "CONFLICT",
        `Cannot archive this section while ${assignments} active faculty assignment${assignments === 1 ? "" : "s"} exist. End them first.`,
      );
    }
    if (classTeachers > 0) {
      throw new AppError(
        "CONFLICT",
        "Cannot archive this section while an active class teacher is assigned.",
      );
    }
    if (timetableEntries > 0) {
      throw new AppError(
        "CONFLICT",
        `Cannot archive this section while ${timetableEntries} active timetable entr${timetableEntries === 1 ? "y" : "ies"} exist. Archive them first.`,
      );
    }
  }
  return setStatus(session, supabase, "sections", "SECTION", data.id, data.nextStatus);
}

export async function createSubject(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseOrThrow(subjectInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const [{ data: programme }, semesterResult] = await Promise.all([
    supabase.from("programmes").select("id, institution_id, status").eq("id", data.programmeId).maybeSingle(),
    data.semesterId
      ? supabase
          .from("semesters")
          .select("id, institution_id, programme_id, status")
          .eq("id", data.semesterId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  assertSubjectSemester(institutionId, programme, semesterResult.data);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  await assertSharedMasterAvailableOnCampus({
    entity: "PROGRAMME",
    id: data.programmeId,
    campusId: setupCampus.id,
    label: "Programme",
  });
  if (data.semesterId) {
    await assertSharedMasterAvailableOnCampus({
      entity: "SEMESTER",
      id: data.semesterId,
      campusId: setupCampus.id,
      label: "Semester",
    });
  }
  const { data: row, error } = await supabase
    .from("subjects")
    .insert({
      institution_id: institutionId,
      programme_id: data.programmeId,
      semester_id: data.semesterId,
      code: data.code,
      name: data.name,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, code, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_CREATED", "SUBJECT", row!.id, null, row ?? undefined);
  return row;
}

export async function updateSubject(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(subjectInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("subjects")
    .select("id, code, name, programme_id, semester_id, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const [{ data: programme }, semesterResult] = await Promise.all([
    supabase.from("programmes").select("id, institution_id, status").eq("id", data.programmeId).maybeSingle(),
    data.semesterId
      ? supabase
          .from("semesters")
          .select("id, institution_id, programme_id, status")
          .eq("id", data.semesterId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  assertSubjectSemester(session.user.institution_id, programme, semesterResult.data);
  const { data: row, error } = await supabase
    .from("subjects")
    .update({
      programme_id: data.programmeId,
      semester_id: data.semesterId,
      code: data.code,
      name: data.name,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, code, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_UPDATED", "SUBJECT", id, before, row ?? undefined);
  return row;
}

export async function setSubjectStatus(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(archiveInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  if (data.nextStatus === "ARCHIVED") {
    const [assignments, assessments] = await Promise.all([
      countActive(supabase, "faculty_assignments", "subject_id", data.id),
      countByValuesAndStatus(supabase, "academic_assessments", "subject_id", [data.id], {
        neq: "CANCELLED",
      }),
    ]);
    if (assignments > 0) {
      throw new AppError(
        "CONFLICT",
        `Cannot archive this subject while ${assignments} active faculty assignment${assignments === 1 ? "" : "s"} exist. End them first.`,
      );
    }
    if (assessments > 0) {
      throw new AppError(
        "CONFLICT",
        `Cannot archive this subject while ${assessments} non-cancelled assessment${assessments === 1 ? "" : "s"} reference it.`,
      );
    }
  }
  return setStatus(session, supabase, "subjects", "SUBJECT", data.id, data.nextStatus);
}

export async function createSpecialization(input: unknown, requestedInstitutionId?: string) {
  const session = await requireManager();
  const institutionId = resolveInstitutionId(session.user.institution_id, requestedInstitutionId);
  const data = parseOrThrow(specializationInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: programme } = await supabase
    .from("programmes")
    .select("id, institution_id, status")
    .eq("id", data.programmeId)
    .maybeSingle();
  assertBatchAcademicYear(institutionId, programme, null);
  const setupCampus = await resolveSetupCampus(readClientCampusId(input));
  await assertSharedMasterAvailableOnCampus({
    entity: "PROGRAMME",
    id: data.programmeId,
    campusId: setupCampus.id,
    label: "Programme",
  });
  const { data: row, error } = await supabase
    .from("specializations")
    .insert({
      institution_id: institutionId,
      programme_id: data.programmeId,
      name: data.name,
      code: data.code,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select("id, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_CREATED", "SPECIALIZATION", row!.id, null, row ?? undefined);
  return row;
}

export async function updateSpecialization(id: string, input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(specializationInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before } = await supabase
    .from("specializations")
    .select("id, name, code, programme_id, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const { data: programme } = await supabase
    .from("programmes")
    .select("id, institution_id, status")
    .eq("id", data.programmeId)
    .maybeSingle();
  assertBatchAcademicYear(session.user.institution_id, programme, null);
  const { data: row, error } = await supabase
    .from("specializations")
    .update({
      programme_id: data.programmeId,
      name: data.name,
      code: data.code,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, name, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(session, "MASTER_UPDATED", "SPECIALIZATION", id, before, row ?? undefined);
  return row;
}

export async function setSpecializationStatus(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(archiveInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  if (data.nextStatus === "ARCHIVED") {
    const enrolments = await countActive(
      supabase,
      "student_academic_enrolments",
      "specialization_id",
      data.id,
    );
    if (enrolments > 0) {
      throw new AppError(
        "CONFLICT",
        `Cannot archive this specialization while ${enrolments} active student enrolment${enrolments === 1 ? "" : "s"} reference it.`,
      );
    }
  }
  return setStatus(session, supabase, "specializations", "SPECIALIZATION", data.id, data.nextStatus);
}

async function setStatus(
  session: SessionUser,
  supabase: Client,
  table: string,
  entityType: MasterEntityType,
  id: string,
  nextStatus: "ACTIVE" | "ARCHIVED",
) {
  const { data: before } = await supabase
    .from(table)
    .select("id, status")
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (!before) throw new AppError("NOT_FOUND");
  const { data: row, error } = await supabase
    .from(table)
    .update({ status: nextStatus, updated_by: session.user.id })
    .eq("id", id)
    .eq("institution_id", session.user.institution_id)
    .select("id, status")
    .single();
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  await audit(
    session,
    masterStatusAuditAction(nextStatus),
    entityType,
    id,
    before,
    row ?? undefined,
  );
  return row;
}

const DELETE_ENTITY_BY_TAB = {
  programmes: "PROGRAMME",
  "academic-years": "ACADEMIC_YEAR",
  batches: "BATCH",
  semesters: "SEMESTER",
  sections: "SECTION",
  subjects: "SUBJECT",
  specializations: "SPECIALIZATION",
} as const;

export type DeletableAcademicTab = keyof typeof DELETE_ENTITY_BY_TAB;

const TABLE_BY_DELETABLE_TAB: Record<DeletableAcademicTab, string> = {
  programmes: "programmes",
  "academic-years": "academic_years",
  batches: "batches",
  semesters: "semesters",
  sections: "sections",
  subjects: "subjects",
  specializations: "specializations",
};

const SHARED_DELETE_TABS = new Set<DeletableAcademicTab>([
  "programmes",
  "academic-years",
  "semesters",
  "subjects",
  "specializations",
]);

const SHARED_DELETED_SOURCES = [
  { table: "programmes", entity: "PROGRAMME", category: "Programme", select: "id, name, code" },
  { table: "academic_years", entity: "ACADEMIC_YEAR", category: "Academic Year", select: "id, name, code" },
  { table: "semesters", entity: "SEMESTER", category: "Semester", select: "id, name" },
  { table: "subjects", entity: "SUBJECT", category: "Subject", select: "id, name, code" },
  { table: "specializations", entity: "SPECIALIZATION", category: "Specialization", select: "id, name, code" },
] as const;

const CAMPUS_DELETED_SOURCES = [
  {
    table: "batches",
    entity: "BATCH",
    category: "Batch",
    select: "id, name, code, campus_id, deleted_at, deleted_by, deletion_reason",
  },
  {
    table: "sections",
    entity: "SECTION",
    category: "Section",
    select: "id, name, code, campus_id, deleted_at, deleted_by, deletion_reason",
  },
  {
    table: "academic_houses",
    entity: "HOUSE",
    category: "House",
    select: "id, name, code, campus_id, deleted_at, deleted_by, deletion_reason",
  },
] as const;

type SoftDeleteRpcPayload = {
  ok?: boolean;
  id?: string;
  name?: string;
  entity?: string;
  deleted_at?: string;
  preserved_attendance_sessions?: number;
};

export type AcademicSetupDeleteBlockerDetails = {
  facultyAssignments: Array<{
    id: string;
    facultyProfileId?: string | null;
    facultyName: string;
    employeeId?: string | null;
    programmeName?: string | null;
    academicYearName?: string | null;
    batchName?: string | null;
    semesterName?: string | null;
    sectionName?: string | null;
    subjectName?: string | null;
    status?: string | null;
    effectiveFrom?: string | null;
  }>;
  classTeacherAssignments: Array<{
    id: string;
    facultyUserId?: string | null;
    facultyProfileId?: string | null;
    facultyName: string;
    employeeId?: string | null;
    programmeName?: string | null;
    academicYearName?: string | null;
    batchName?: string | null;
    semesterName?: string | null;
    sectionName?: string | null;
    sectionId?: string | null;
    status?: string | null;
    effectiveFrom?: string | null;
  }>;
  assessments: Array<{
    id: string;
    title: string;
    programmeName?: string | null;
    academicYearName?: string | null;
    batchName?: string | null;
    semesterName?: string | null;
    sectionName?: string | null;
    subjectName?: string | null;
    status?: string | null;
    marksCount?: number;
  }>;
  timetableEntries: Array<{
    id: string;
    dayOrDate?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    facultyName?: string | null;
    programmeName?: string | null;
    semesterName?: string | null;
    sectionName?: string | null;
    subjectName?: string | null;
    status?: string | null;
  }>;
  teachingMaterials: Array<{
    id: string;
    title: string;
    programmeName?: string | null;
    semesterName?: string | null;
    subjectName?: string | null;
    status?: string | null;
  }>;
  studentEnrolments: Array<{
    id: string;
    studentName: string;
    registerNumber?: string | null;
    programmeName?: string | null;
    semesterName?: string | null;
    sectionName?: string | null;
    status?: string | null;
  }>;
  houseStudents: Array<{
    id: string;
    studentName: string;
    registerNumber?: string | null;
  }>;
  houseMentors: Array<{
    id: string;
    facultyName: string;
    employeeId?: string | null;
    effectiveFrom?: string | null;
  }>;
};

export type AcademicSetupDeleteImpact = {
  entity: string;
  id: string;
  name: string;
  campusId: string;
  campusName: string;
  shared: boolean;
  canDelete: boolean;
  willArchive: {
    programmes: number;
    academicYears: number;
    batches: number;
    sections: number;
    semesters: number;
    subjects: number;
    specializations: number;
    houses: number;
  };
  preserved: {
    attendanceSessions: number;
  };
  blockers: {
    studentEnrolments: number;
    facultyAssignments: number;
    classTeacherAssignments: number;
    assessments: number;
    assessmentMarks: number;
    teachingMaterials: number;
    timetableEntries: number;
    admissionHandovers: number;
    houseStudents: number;
    houseMentors: number;
  };
  blockerDetails?: AcademicSetupDeleteBlockerDetails;
};

/** Read-only campus-scoped delete impact preview via SECURITY DEFINER RPC. */
export async function previewAcademicSetupDeleteImpact(
  tab: DeletableAcademicTab | "houses",
  input: unknown,
): Promise<AcademicSetupDeleteImpact> {
  await requireManager();
  const data = parseOrThrow(deleteMasterInputSchema, input);
  const campus = await resolveSetupCampus(readClientCampusId(input));
  const entity = tab === "houses" ? "HOUSE" : DELETE_ENTITY_BY_TAB[tab];
  const supabase = await createAuthenticatedServerClient();
  const { data: rpcResult, error } = await supabase.rpc(
    "preview_academic_setup_delete_impact",
    {
      p_entity: entity,
      p_id: data.id,
      p_campus_id: campus.id,
    },
  );
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
    throw new AppError(
      "INTERNAL_ERROR",
      "Delete impact preview could not be loaded for this campus.",
    );
  }
  if (!rpcResult || typeof rpcResult !== "object") {
    throw new AppError(
      "INTERNAL_ERROR",
      "Delete impact preview returned an invalid response.",
    );
  }
  return rpcResult as AcademicSetupDeleteImpact;
}

/** Recoverable soft-delete via SECURITY DEFINER RPC (no table DELETE grant). */
export async function deleteAcademicSetupMaster(
  tab: DeletableAcademicTab,
  input: unknown,
) {
  const session = await requireManager();
  const data = parseOrThrow(deleteMasterInputSchema, input);
  const campus = await resolveSetupCampus(readClientCampusId(input));
  const entity = DELETE_ENTITY_BY_TAB[tab];
  const supabase = await createAuthenticatedServerClient();
  const { data: rpcResult, error } = await supabase.rpc("soft_delete_academic_setup_record", {
    p_entity: entity,
    p_id: data.id,
    p_campus_id: campus.id,
    p_reason: data.reason ?? null,
  });
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  const payload =
    rpcResult && typeof rpcResult === "object" ? (rpcResult as SoftDeleteRpcPayload) : null;
  if (!payload?.ok || payload.id !== data.id) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Deletion did not complete. The record may still be active.",
    );
  }

  const table = TABLE_BY_DELETABLE_TAB[tab];
  const { data: verified, error: verifyError } = await supabase
    .from(table)
    .select("id, deleted_at")
    .eq("id", data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (verifyError) {
    mapCampusSetupError(verifyError);
    mapMasterWriteError(verifyError);
  }
  if (!verified) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Deletion did not complete. The record may still be active.",
    );
  }
  if (SHARED_DELETE_TABS.has(tab)) {
    if (verified.deleted_at != null) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion did not complete. The shared Academic Setup record must stay available to other campuses.",
      );
    }
    if (!(await isSharedMasterHiddenOnCampus(entity as SharedAcademicSetupEntity, data.id, campus.id))) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion did not complete. The record may still be active on this campus.",
      );
    }
  } else if (verified.deleted_at == null) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Deletion did not complete. The record may still be active.",
    );
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "MASTER_DELETED",
    entityType: entity,
    entityId: data.id,
    before: { id: data.id, name: payload.name ?? null, campus_id: campus.id },
    after: { deleted_at: payload.deleted_at ?? verified.deleted_at, campus_id: campus.id },
  });

  return { id: data.id, name: payload.name ?? null, entity };
}

export async function deleteAcademicHouseRecord(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(deleteMasterInputSchema, input);
  const campus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: rpcResult, error } = await supabase.rpc("soft_delete_academic_setup_record", {
    p_entity: "HOUSE",
    p_id: data.id,
    p_campus_id: campus.id,
    p_reason: data.reason ?? null,
  });
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  const payload =
    rpcResult && typeof rpcResult === "object" ? (rpcResult as SoftDeleteRpcPayload) : null;
  if (!payload?.ok || payload.id !== data.id) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Deletion did not complete. The record may still be active.",
    );
  }
  const { data: verified, error: verifyError } = await supabase
    .from("academic_houses")
    .select("id, deleted_at")
    .eq("id", data.id)
    .maybeSingle();
  if (verifyError) {
    mapCampusSetupError(verifyError);
    mapMasterWriteError(verifyError);
  }
  if (!verified || verified.deleted_at == null) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Deletion did not complete. The record may still be active.",
    );
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "MASTER_DELETED",
    entityType: "HOUSE",
    entityId: data.id,
    before: { id: data.id, name: payload.name ?? null },
    after: { deleted_at: verified.deleted_at },
  });
  return { id: data.id, name: payload.name ?? null };
}

export async function restoreAcademicSetupMaster(
  tab: DeletableAcademicTab,
  input: unknown,
) {
  const session = await requireManager();
  const data = parseOrThrow(restoreMasterInputSchema, input);
  const campus = await resolveSetupCampus(readClientCampusId(input));
  const entity = DELETE_ENTITY_BY_TAB[tab];
  const supabase = await createAuthenticatedServerClient();
  const { data: rpcResult, error } = await supabase.rpc("restore_academic_setup_record", {
    p_entity: entity,
    p_id: data.id,
    p_campus_id: campus.id,
  });
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  const payload =
    rpcResult && typeof rpcResult === "object"
      ? (rpcResult as { ok?: boolean; id?: string; name?: string; entity?: string })
      : null;
  if (!payload?.ok || payload.id !== data.id) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Restore did not complete. The record may still be deleted.",
    );
  }

  const table = TABLE_BY_DELETABLE_TAB[tab];
  const { data: verified, error: verifyError } = await supabase
    .from(table)
    .select("id, deleted_at")
    .eq("id", data.id)
    .eq("institution_id", session.user.institution_id)
    .maybeSingle();
  if (verifyError) {
    mapCampusSetupError(verifyError);
    mapMasterWriteError(verifyError);
  }
  if (!verified || verified.deleted_at != null) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Restore did not complete. The record may still be deleted.",
    );
  }
  if (
    SHARED_DELETE_TABS.has(tab) &&
    (await isSharedMasterHiddenOnCampus(entity as SharedAcademicSetupEntity, data.id, campus.id))
  ) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Restore did not complete. The record may still be deleted on this campus.",
    );
  }

  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "MASTER_RESTORED",
    entityType: entity,
    entityId: data.id,
    before: { id: data.id, name: payload.name ?? null, deleted_at: true, campus_id: campus.id },
    after: { deleted_at: null, campus_id: campus.id },
  });

  return { id: data.id, name: payload.name ?? null, entity };
}

export async function restoreAcademicHouseRecord(input: unknown) {
  const session = await requireManager();
  const data = parseOrThrow(restoreMasterInputSchema, input);
  const campus = await resolveSetupCampus(readClientCampusId(input));
  const supabase = await createAuthenticatedServerClient();
  const { data: rpcResult, error } = await supabase.rpc("restore_academic_setup_record", {
    p_entity: "HOUSE",
    p_id: data.id,
    p_campus_id: campus.id,
  });
  if (error) {
    mapCampusSetupError(error);
    mapMasterWriteError(error);
  }
  const payload =
    rpcResult && typeof rpcResult === "object"
      ? (rpcResult as { ok?: boolean; id?: string; name?: string })
      : null;
  if (!payload?.ok || payload.id !== data.id) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Restore did not complete. The record may still be deleted.",
    );
  }
  const { data: verified, error: verifyError } = await supabase
    .from("academic_houses")
    .select("id, deleted_at")
    .eq("id", data.id)
    .maybeSingle();
  if (verifyError) {
    mapCampusSetupError(verifyError);
    mapMasterWriteError(verifyError);
  }
  if (!verified || verified.deleted_at != null) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Restore did not complete. The record may still be deleted.",
    );
  }
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: session.roles[0] ?? null,
    action: "MASTER_RESTORED",
    entityType: "HOUSE",
    entityId: data.id,
    before: { id: data.id, name: payload.name ?? null, deleted_at: true },
    after: { deleted_at: null },
  });
  return { id: data.id, name: payload.name ?? null };
}

export async function listDeletedAcademicSetupRecords(): Promise<DeletedAcademicSetupRecord[]> {
  const session = await requireManager();
  const campus = await resolveSetupCampus();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;

  const campusQueries = CAMPUS_DELETED_SOURCES.map((source) =>
    supabase
      .from(source.table)
      .select(source.select as string)
      .eq("institution_id", institutionId)
      .eq("campus_id", campus.id)
      .not("deleted_at", "is", null)
      .limit(500)
      .then((result) => ({
        source,
        data: ((result.data ?? []) as unknown) as Array<Record<string, unknown>>,
        error: result.error,
      })),
  );

  const [campusResults, hideResult] = await Promise.all([
    Promise.all(campusQueries),
    supabase
      .from("academic_setup_campus_removals")
      .select("entity, entity_id, deleted_at, deleted_by, deletion_reason")
      .eq("institution_id", institutionId)
      .eq("campus_id", campus.id)
      .limit(500),
  ]);
  for (const result of campusResults) {
    if (result.error) {
      logger.error("Deleted Academic Setup list failed", {
        table: result.source.table,
        code: result.error.code,
      });
      mapCampusSetupError(result.error);
      mapMasterWriteError(result.error);
      throw new AppError("INTERNAL_ERROR", "Deleted Academic Setup records could not be loaded.");
    }
  }
  if (hideResult.error && !isMissingCampusRemovalRelation(hideResult.error)) {
    logger.error("Deleted Academic Setup campus hide list failed", { code: hideResult.error.code });
    throw new AppError("INTERNAL_ERROR", "Deleted Academic Setup records could not be loaded.");
  }

  const rows: Array<{
    id: string;
    entity: string;
    category: string;
    name: string;
    code: string | null;
    campusId: string | null;
    deletedAt: string;
    deletedBy: string | null;
    deletionReason: string | null;
  }> = [];

  for (const result of campusResults) {
    for (const record of result.data) {
      const deletedAt = record.deleted_at;
      if (typeof deletedAt !== "string" || !deletedAt) continue;
      const campusId =
        typeof record.campus_id === "string" && record.campus_id.length > 0
          ? record.campus_id
          : null;
      if (!visibleInNormalSetupList(campusId, campus.id)) continue;
      rows.push({
        id: String(record.id),
        entity: result.source.entity,
        category: result.source.category,
        name: String(record.name ?? "—"),
        code: typeof record.code === "string" ? record.code : null,
        campusId,
        deletedAt,
        deletedBy: typeof record.deleted_by === "string" ? record.deleted_by : null,
        deletionReason:
          typeof record.deletion_reason === "string" ? record.deletion_reason : null,
      });
    }
  }

  const hides = (hideResult.data ?? []).filter((row) => row.deleted_at != null);
  for (const source of SHARED_DELETED_SOURCES) {
    const ids = hides
      .filter((row) => row.entity === source.entity)
      .map((row) => String(row.entity_id));
    if (ids.length === 0) continue;
    const { data, error } = await supabase
      .from(source.table)
      .select(source.select as string)
      .eq("institution_id", institutionId)
      .in("id", ids);
    if (error) {
      logger.error("Deleted shared Academic Setup lookup failed", {
        table: source.table,
        code: error.code,
      });
      throw new AppError("INTERNAL_ERROR", "Deleted Academic Setup records could not be loaded.");
    }
    const byId = new Map(
      ((data ?? []) as unknown as Array<Record<string, unknown>>).map((row) => [String(row.id), row]),
    );
    for (const hide of hides.filter((row) => row.entity === source.entity)) {
      const master = byId.get(String(hide.entity_id));
      if (!master || typeof hide.deleted_at !== "string") continue;
      rows.push({
        id: String(master.id),
        entity: source.entity,
        category: source.category,
        name: String(master.name ?? "—"),
        code: typeof master.code === "string" ? master.code : null,
        campusId: campus.id,
        deletedAt: hide.deleted_at,
        deletedBy: typeof hide.deleted_by === "string" ? hide.deleted_by : null,
        deletionReason: typeof hide.deletion_reason === "string" ? hide.deletion_reason : null,
      });
    }
  }

  const userIds = [...new Set(rows.map((row) => row.deletedBy).filter(Boolean))] as string[];
  const campusIds = [...new Set(rows.map((row) => row.campusId).filter(Boolean))] as string[];
  const [usersResult, campusesResult] = await Promise.all([
    userIds.length > 0
      ? supabase.from("users").select("id, full_name, email").in("id", userIds)
      : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null; email: string | null }>, error: null }),
    campusIds.length > 0
      ? supabase.from("campuses").select("id, name").in("id", campusIds)
      : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
  ]);

  const deletedByNames = new Map<string, string>();
  for (const user of usersResult.data ?? []) {
    const label =
      (typeof user.full_name === "string" && user.full_name.trim()) ||
      (typeof user.email === "string" && user.email.trim()) ||
      "Unknown";
    deletedByNames.set(user.id, label);
  }
  const campusNames = new Map<string, string>();
  for (const campusRow of campusesResult.data ?? []) {
    campusNames.set(campusRow.id, String(campusRow.name ?? "Campus"));
  }
  // Always include the actor campus name for campus-scoped rows.
  campusNames.set(campus.id, campus.name);

  return rows
    .map((row) => ({
      id: row.id,
      entity: row.entity,
      category: row.category,
      name: row.name,
      code: row.code,
      campusId: row.campusId,
      campusName: row.campusId ? (campusNames.get(row.campusId) ?? null) : null,
      deletedAt: row.deletedAt,
      deletedBy: row.deletedBy,
      deletedByName: row.deletedBy ? (deletedByNames.get(row.deletedBy) ?? null) : null,
      deletionReason: row.deletionReason,
    }))
    .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}
