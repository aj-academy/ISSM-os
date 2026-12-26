import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  admissionCycleInputSchema,
  admissionCycleStatusSchema,
  admissionCycleUpdateSchema,
  admissionIntakeInputSchema,
  admissionIntakeStatusSchema,
  admissionIntakeUpdateSchema,
  admissionProgramOfferingInputSchema,
  admissionProgramOfferingStatusSchema,
  admissionProgramOfferingUpdateSchema,
  admissionsListOffset,
  admissionsMastersListQuerySchema,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsSetupManager,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  assertActiveForNewUse,
  assertSameInstitution,
  resolveInstitutionId,
} from "@/server/services/academic-masters/hierarchy";
import {
  ADMISSION_CYCLE_TRANSITIONS,
  ADMISSION_INTAKE_TRANSITIONS,
  ADMISSION_PROGRAM_OFFERING_TRANSITIONS,
  admissionCycleAuditSnapshot,
  admissionIntakeAuditSnapshot,
  admissionProgramOfferingAuditSnapshot,
  type AdmissionCycle,
  type AdmissionCycleStatus,
  type AdmissionIntake,
  type AdmissionIntakeStatus,
  type AdmissionProgramOffering,
  type AdmissionProgramOfferingListItem,
  type AdmissionProgramOfferingStatus,
  type CanonicalProgrammeOption,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function requireManager() {
  requireConfigured();
  return requireAdmissionsSetupManager();
}

function parseOrThrow<T>(
  schema: { safeParse: (input: unknown) => { success: true; data: T } | { success: false; error: import("zod").ZodError } },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapWriteError(error: { message?: string; code?: string } | null, duplicateMessage: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", duplicateMessage);
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions masters mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function assertTransition<T extends string>(
  current: T,
  next: T,
  allowed: Record<T, T[]>,
  label: string,
) {
  if (current === next) {
    throw new AppError("VALIDATION_ERROR", `${label} is already ${next}.`);
  }
  if (!allowed[current]?.includes(next)) {
    throw new AppError("VALIDATION_ERROR", `${label} cannot move from ${current} to ${next}.`);
  }
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityType: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType,
    entityId,
    before,
    after,
  });
}

function toIsoDateTime(value: string | null | undefined) {
  if (!value || typeof value !== "string" || value.trim().length === 0) return null;
  const parsed = Date.parse(value.trim());
  if (!Number.isFinite(parsed)) {
    throw new AppError("VALIDATION_ERROR", "Please provide a valid date and time.");
  }
  return new Date(parsed).toISOString();
}

export async function listAdmissionCycles(input: unknown) {
  const ctx = await requireManager();
  const query = parseOrThrow(admissionsMastersListQuerySchema, input);
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);
  let request = supabase
    .from("admission_cycles")
    .select("*", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .order("starts_on", { ascending: false })
    .range(from, from + query.pageSize - 1);

  if (query.status !== "ALL") {
    request = request.eq("status", query.status);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(["code", "name", "academic_year_label"], term);
    if (filters) request = request.or(filters);
  }

  const { data, error, count } = await request;
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  return {
    rows: (data ?? []) as AdmissionCycle[],
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createAdmissionCycle(input: unknown, clientInstitutionId: string) {
  const ctx = await requireManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionCycleInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: row, error } = await supabase
    .from("admission_cycles")
    .insert({
      institution_id: institutionId,
      code: data.code,
      name: data.name,
      academic_year_label: data.academicYearLabel,
      starts_on: data.startsOn,
      ends_on: data.endsOn,
      status: "DRAFT",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "A cycle with this code already exists.");
  }
  await audit(
    ctx.session,
    "ADMISSION_CYCLE_CREATED",
    "ADMISSION_CYCLE",
    row!.id,
    null,
    admissionCycleAuditSnapshot(row as AdmissionCycle),
  );
  return row as AdmissionCycle;
}

export async function updateAdmissionCycle(input: unknown, clientInstitutionId: string) {
  const ctx = await requireManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionCycleUpdateSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_cycles")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Admission cycle was not found.");
  if (before.status === "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Archived cycles cannot be edited.");
  }

  const { data: row, error } = await supabase
    .from("admission_cycles")
    .update({
      code: data.code,
      name: data.name,
      academic_year_label: data.academicYearLabel,
      starts_on: data.startsOn,
      ends_on: data.endsOn,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "A cycle with this code already exists.");
  }
  await audit(
    ctx.session,
    "ADMISSION_CYCLE_UPDATED",
    "ADMISSION_CYCLE",
    row!.id,
    admissionCycleAuditSnapshot(before as AdmissionCycle),
    admissionCycleAuditSnapshot(row as AdmissionCycle),
  );
  return row as AdmissionCycle;
}

export async function setAdmissionCycleStatus(input: unknown, clientInstitutionId: string) {
  const ctx = await requireManager();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionCycleStatusSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_cycles")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Admission cycle was not found.");
  assertTransition(
    before.status as AdmissionCycleStatus,
    data.status,
    ADMISSION_CYCLE_TRANSITIONS,
    "Admission cycle",
  );

  const { data: row, error } = await supabase
    .from("admission_cycles")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update cycle status.");
  await audit(
    ctx.session,
    "ADMISSION_CYCLE_STATUS_CHANGED",
    "ADMISSION_CYCLE",
    row!.id,
    admissionCycleAuditSnapshot(before as AdmissionCycle),
    admissionCycleAuditSnapshot(row as AdmissionCycle),
  );
  return row as AdmissionCycle;
}

export async function listAdmissionIntakes(input: unknown) {
  const ctx = await requireManager();
  const query = parseOrThrow(admissionsMastersListQuerySchema, input);
  if (!query.cycleId) {
    return { rows: [] as AdmissionIntake[], total: 0, page: query.page, pageSize: query.pageSize };
  }
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);
  let request = supabase
    .from("admission_intakes")
    .select("*", { count: "exact" })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("admission_cycle_id", query.cycleId)
    .order("starts_on", { ascending: true })
    .range(from, from + query.pageSize - 1);
  if (query.status !== "ALL") request = request.eq("status", query.status);
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(["code", "name"], term);
    if (filters) request = request.or(filters);
  }
  const { data, error, count } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");
  return {
    rows: (data ?? []) as AdmissionIntake[],
    total: count ?? 0,
    page: query.page,
    pageSize: query.pageSize,
  };
}

export async function createAdmissionIntake(input: unknown, clientInstitutionId: string) {
  const ctx = await requireManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionIntakeInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: cycle, error: cycleError } = await supabase
    .from("admission_cycles")
    .select("id, institution_id, status, starts_on, ends_on")
    .eq("id", data.admissionCycleId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (cycleError) throw new AppError("INTERNAL_ERROR");
  assertSameInstitution(institutionId, cycle, "Admission cycle");
  if (cycle!.status === "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Archived cycles cannot receive new intakes.");
  }
  if (
    (data.startsOn && cycle?.starts_on && data.startsOn < cycle.starts_on) ||
    (data.endsOn && cycle?.ends_on && data.endsOn > cycle.ends_on)
  ) {
    throw new AppError("VALIDATION_ERROR", "Intake dates must fall within the parent cycle.");
  }

  const { data: row, error } = await supabase
    .from("admission_intakes")
    .insert({
      institution_id: institutionId,
      admission_cycle_id: data.admissionCycleId,
      code: data.code,
      name: data.name,
      starts_on: data.startsOn,
      ends_on: data.endsOn,
      status: "DRAFT",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "An intake with this code already exists in the cycle.");
  await audit(
    ctx.session,
    "ADMISSION_INTAKE_CREATED",
    "ADMISSION_INTAKE",
    row!.id,
    null,
    admissionIntakeAuditSnapshot(row as AdmissionIntake),
  );
  return row as AdmissionIntake;
}

export async function updateAdmissionIntake(input: unknown, clientInstitutionId: string) {
  const ctx = await requireManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionIntakeUpdateSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_intakes")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Admission intake was not found.");
  if (before.status === "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Archived intakes cannot be edited.");
  }

  const { data: cycle, error: cycleError } = await supabase
    .from("admission_cycles")
    .select("id, institution_id, status, starts_on, ends_on")
    .eq("id", data.admissionCycleId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (cycleError) throw new AppError("INTERNAL_ERROR");
  assertSameInstitution(institutionId, cycle, "Admission cycle");
  if (
    (data.startsOn && cycle?.starts_on && data.startsOn < cycle.starts_on) ||
    (data.endsOn && cycle?.ends_on && data.endsOn > cycle.ends_on)
  ) {
    throw new AppError("VALIDATION_ERROR", "Intake dates must fall within the parent cycle.");
  }

  const { data: row, error } = await supabase
    .from("admission_intakes")
    .update({
      admission_cycle_id: data.admissionCycleId,
      code: data.code,
      name: data.name,
      starts_on: data.startsOn,
      ends_on: data.endsOn,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error) mapWriteError(error, "An intake with this code already exists in the cycle.");
  await audit(
    ctx.session,
    "ADMISSION_INTAKE_UPDATED",
    "ADMISSION_INTAKE",
    row!.id,
    admissionIntakeAuditSnapshot(before as AdmissionIntake),
    admissionIntakeAuditSnapshot(row as AdmissionIntake),
  );
  return row as AdmissionIntake;
}

export async function setAdmissionIntakeStatus(input: unknown, clientInstitutionId: string) {
  const ctx = await requireManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionIntakeStatusSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_intakes")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Admission intake was not found.");
  assertTransition(
    before.status as AdmissionIntakeStatus,
    data.status,
    ADMISSION_INTAKE_TRANSITIONS,
    "Admission intake",
  );

  if (data.status === "ACTIVE") {
    const { data: cycle, error: cycleError } = await supabase
      .from("admission_cycles")
      .select("id, institution_id, status")
      .eq("id", before.admission_cycle_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (cycleError) throw new AppError("INTERNAL_ERROR");
    assertSameInstitution(institutionId, cycle, "Admission cycle");
    if (cycle!.status !== "ACTIVE") {
      throw new AppError("VALIDATION_ERROR", "Activate the parent cycle before activating an intake.");
    }
  }

  const { data: row, error } = await supabase
    .from("admission_intakes")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update intake status.");
  await audit(
    ctx.session,
    "ADMISSION_INTAKE_STATUS_CHANGED",
    "ADMISSION_INTAKE",
    row!.id,
    admissionIntakeAuditSnapshot(before as AdmissionIntake),
    admissionIntakeAuditSnapshot(row as AdmissionIntake),
  );
  return row as AdmissionIntake;
}

export async function listCanonicalProgrammeOptions() {
  const ctx = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("programmes")
    .select("id, code, name, status")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "ACTIVE")
    .order("name")
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []) as CanonicalProgrammeOption[];
}

export async function listAdmissionProgramOfferings(input: unknown) {
  const ctx = await requireManager();
  const query = parseOrThrow(admissionsMastersListQuerySchema, input);
  if (!query.intakeId) {
    return {
      rows: [] as AdmissionProgramOfferingListItem[],
      total: 0,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
  const supabase = await createAuthenticatedServerClient();
  const from = admissionsListOffset(query);
  let request = supabase
    .from("admission_program_offerings")
    .select(
      "*, programmes!inner(code, name)",
      { count: "exact" },
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("admission_intake_id", query.intakeId)
    .order("updated_at", { ascending: false })
    .range(from, from + query.pageSize - 1);
  if (query.status !== "ALL") request = request.eq("status", query.status);
  const { data, error, count } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows = (data ?? []).map((row) => {
    const programme = Array.isArray(row.programmes) ? row.programmes[0] : row.programmes;
    const { programmes: _programmes, ...rest } = row as Record<string, unknown>;
    return {
      ...(rest as AdmissionProgramOffering),
      programme_code: programme?.code ?? "",
      programme_name: programme?.name ?? "",
    };
  });
  return { rows, total: count ?? 0, page: query.page, pageSize: query.pageSize };
}

export async function createAdmissionProgramOffering(input: unknown, clientInstitutionId: string) {
  const ctx = await requireManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionProgramOfferingInputSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const [{ data: intake }, { data: programme }] = await Promise.all([
    supabase
      .from("admission_intakes")
      .select("id, institution_id, status, admission_cycle_id")
      .eq("id", data.admissionIntakeId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("programmes")
      .select("id, institution_id, status")
      .eq("id", data.programmeId)
      .maybeSingle(),
  ]);
  assertSameInstitution(institutionId, intake, "Admission intake");
  assertSameInstitution(institutionId, programme, "Programme");
  assertActiveForNewUse(programme, "Programme");
  if (intake!.status === "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Archived intakes cannot receive new programme offerings.");
  }

  const opensAt = toIsoDateTime(data.applicationOpensAt);
  const closesAt = toIsoDateTime(data.applicationClosesAt);
  const { data: row, error } = await supabase
    .from("admission_program_offerings")
    .insert({
      institution_id: institutionId,
      admission_intake_id: data.admissionIntakeId,
      programme_id: data.programmeId,
      application_opens_at: opensAt,
      application_closes_at: closesAt,
      seat_capacity: data.seatCapacity,
      waitlist_capacity: data.waitlistCapacity,
      status: "DRAFT",
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "This programme is already mapped to the selected intake.");
  }
  await audit(
    ctx.session,
    "ADMISSION_PROGRAM_OFFERING_CREATED",
    "ADMISSION_PROGRAM_OFFERING",
    row!.id,
    null,
    admissionProgramOfferingAuditSnapshot(row as AdmissionProgramOffering),
  );
  return row as AdmissionProgramOffering;
}

export async function updateAdmissionProgramOffering(
  input: unknown,
  clientInstitutionId: string,
) {
  const ctx = await requireManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionProgramOfferingUpdateSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_program_offerings")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Programme offering was not found.");
  if (before.status === "ARCHIVED") {
    throw new AppError("VALIDATION_ERROR", "Archived programme offerings cannot be edited.");
  }

  const [{ data: intake }, { data: programme }] = await Promise.all([
    supabase
      .from("admission_intakes")
      .select("id, institution_id, status")
      .eq("id", data.admissionIntakeId)
      .eq("institution_id", institutionId)
      .maybeSingle(),
    supabase
      .from("programmes")
      .select("id, institution_id, status")
      .eq("id", data.programmeId)
      .maybeSingle(),
  ]);
  assertSameInstitution(institutionId, intake, "Admission intake");
  assertSameInstitution(institutionId, programme, "Programme");
  assertActiveForNewUse(programme, "Programme");

  const opensAt = toIsoDateTime(data.applicationOpensAt);
  const closesAt = toIsoDateTime(data.applicationClosesAt);
  const { data: row, error } = await supabase
    .from("admission_program_offerings")
    .update({
      admission_intake_id: data.admissionIntakeId,
      programme_id: data.programmeId,
      application_opens_at: opensAt,
      application_closes_at: closesAt,
      seat_capacity: data.seatCapacity,
      waitlist_capacity: data.waitlistCapacity,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error) {
    mapWriteError(error, "This programme is already mapped to the selected intake.");
  }
  await audit(
    ctx.session,
    "ADMISSION_PROGRAM_OFFERING_UPDATED",
    "ADMISSION_PROGRAM_OFFERING",
    row!.id,
    admissionProgramOfferingAuditSnapshot(before as AdmissionProgramOffering),
    admissionProgramOfferingAuditSnapshot(row as AdmissionProgramOffering),
  );
  return row as AdmissionProgramOffering;
}

export async function setAdmissionProgramOfferingStatus(
  input: unknown,
  clientInstitutionId: string,
) {
  const ctx = await requireManager();
  const institutionId = resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionProgramOfferingStatusSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_program_offerings")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Programme offering was not found.");
  assertTransition(
    before.status as AdmissionProgramOfferingStatus,
    data.status,
    ADMISSION_PROGRAM_OFFERING_TRANSITIONS,
    "Programme offering",
  );

  if (data.status === "OPEN") {
    const { data: intake, error: intakeError } = await supabase
      .from("admission_intakes")
      .select("id, institution_id, status, admission_cycle_id")
      .eq("id", before.admission_intake_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (intakeError) throw new AppError("INTERNAL_ERROR");
    assertSameInstitution(institutionId, intake, "Admission intake");
    if (intake!.status !== "ACTIVE") {
      throw new AppError("VALIDATION_ERROR", "Open programme offerings only when the intake is ACTIVE.");
    }
    const [{ data: cycle }, { data: programme }] = await Promise.all([
      supabase
        .from("admission_cycles")
        .select("id, institution_id, status")
        .eq("id", intake!.admission_cycle_id)
        .eq("institution_id", institutionId)
        .maybeSingle(),
      supabase
        .from("programmes")
        .select("id, institution_id, status")
        .eq("id", before.programme_id)
        .maybeSingle(),
    ]);
    assertSameInstitution(institutionId, cycle, "Admission cycle");
    assertSameInstitution(institutionId, programme, "Programme");
    if (cycle!.status !== "ACTIVE") {
      throw new AppError("VALIDATION_ERROR", "Open programme offerings only when the cycle is ACTIVE.");
    }
    assertActiveForNewUse(programme, "Programme");
  }

  const { data: row, error } = await supabase
    .from("admission_program_offerings")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", institutionId)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update programme offering status.");
  await audit(
    ctx.session,
    "ADMISSION_PROGRAM_OFFERING_STATUS_CHANGED",
    "ADMISSION_PROGRAM_OFFERING",
    row!.id,
    admissionProgramOfferingAuditSnapshot(before as AdmissionProgramOffering),
    admissionProgramOfferingAuditSnapshot(row as AdmissionProgramOffering),
  );
  return row as AdmissionProgramOffering;
}
