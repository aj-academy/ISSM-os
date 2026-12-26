import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertDraftEditable } from "@/lib/placement/drive-lifecycle";
import { normalizeIdList, type EligibilityCriteria } from "@/lib/placement/eligibility";
import {
  eligibilityResultOffset,
  type EligibilityResultQuery,
} from "@/lib/placement/eligibility-query";
import { sanitizeSearchTerm } from "@/lib/search";
import {
  eligibilityGenerateSchema,
  eligibilityRuleInputSchema,
  zodFieldErrors,
} from "@/lib/validation/placement";
import { assertCanManagePlacementEligibility } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  journeyIdentityIdsMatchingSearch,
  loadPlacementJourneyStudentDisplays,
} from "@/server/services/placement/journey-student-display";
import {
  loadCampusScopedIdentityIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import {
  type PlacementDrive,
  type PlacementEligibilityGeneration,
  type PlacementEligibilityRule,
} from "@/types/placement";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function requireManager() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanManagePlacementEligibility(session.roles);
  return session;
}

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

function asStringArray(value: unknown) {
  return Array.isArray(value) ? value.map((item) => String(item)) : [];
}

function mapRule(row: Record<string, unknown>): PlacementEligibilityRule {
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    drive_id: String(row.drive_id),
    rule_version: Number(row.rule_version),
    programme_ids: asStringArray(row.programme_ids),
    batch_ids: asStringArray(row.batch_ids),
    semester_ids: asStringArray(row.semester_ids),
    section_ids: asStringArray(row.section_ids),
    specialization_ids: asStringArray(row.specialization_ids),
    created_at: String(row.created_at),
    created_by: row.created_by ? String(row.created_by) : null,
  };
}

function mapRpcError(
  error: { message?: string; code?: string } | null,
  validationMessage = "Please check the submitted information.",
): never {
  const message = error?.message ?? "";
  if (message.includes("PLACEMENT_ELIGIBILITY_CONFLICT")) {
    throw new AppError("CONFLICT", "Eligibility was already generated for this rule version.");
  }
  if (error?.code === "23505") {
    throw new AppError("CONFLICT", "This eligibility record was changed by another action. Refresh and try again.");
  }
  if (message.includes("PLACEMENT_ELIGIBILITY_FORBIDDEN")) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can manage placement eligibility.");
  }
  if (message.includes("PLACEMENT_ELIGIBILITY_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  if (message.includes("PLACEMENT_ELIGIBILITY_VALIDATION")) {
    throw new AppError("VALIDATION_ERROR", validationMessage);
  }
  throw new AppError("INTERNAL_ERROR");
}

async function loadDrive(supabase: Authed, institutionId: string, driveId: string) {
  const { data, error } = await supabase
    .from("placement_drives")
    .select(
      "*, placement_companies!placement_drives_company_id_fkey(company_code, company_name)",
    )
    .eq("id", driveId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    logger.error("Placement eligibility drive lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
  return data as PlacementDrive & Record<string, unknown>;
}

async function loadCurrentRule(supabase: Authed, institutionId: string, driveId: string) {
  const { data, error } = await supabase
    .from("placement_eligibility_rules")
    .select("*")
    .eq("drive_id", driveId)
    .eq("institution_id", institutionId)
    .order("rule_version", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("Placement eligibility rule lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return data ? mapRule(data as Record<string, unknown>) : null;
}

async function loadGeneration(
  supabase: Authed,
  institutionId: string,
  driveId: string,
  ruleVersion: number,
) {
  const { data, error } = await supabase
    .from("placement_eligibility_generations")
    .select("*")
    .eq("drive_id", driveId)
    .eq("institution_id", institutionId)
    .eq("rule_version", ruleVersion)
    .maybeSingle();
  if (error) {
    logger.error("Placement eligibility generation lookup failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? null) as PlacementEligibilityGeneration | null;
}

export type EligibilityMasterOption = {
  id: string;
  label: string;
  programmeId?: string;
};

export async function listEligibilityMasterOptions() {
  const session = await requireManager();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = session.user.institution_id;
  const { campusId } = await resolvePlacementSelectedCampusContext(session, { supabase });
  let batchesReq = supabase
    .from("batches")
    .select("id, name, programme_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .order("name")
    .limit(500);
  let sectionsReq = supabase
    .from("sections")
    .select("id, name, batch_id, semester_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .order("name")
    .limit(500);
  if (campusId) {
    batchesReq = batchesReq.eq("campus_id", campusId);
    sectionsReq = sectionsReq.eq("campus_id", campusId);
  }
  const [programmes, batches, semesters, sections, specializations] = await Promise.all([
    supabase
      .from("programmes")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(500),
    batchesReq,
    supabase
      .from("semesters")
      .select("id, name, programme_id, sequence_no")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("sequence_no")
      .limit(500),
    sectionsReq,
    supabase
      .from("specializations")
      .select("id, name, code, programme_id")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("name")
      .limit(500),
  ]);

  if (
    programmes.error ||
    batches.error ||
    semesters.error ||
    sections.error ||
    specializations.error
  ) {
    logger.error("Placement eligibility master options failed");
    throw new AppError("INTERNAL_ERROR");
  }

  return {
    programmes: (programmes.data ?? []).map((row) => ({
      id: row.id,
      label: `${row.code} · ${row.name}`,
    })),
    batches: (batches.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      programmeId: row.programme_id,
    })),
    semesters: (semesters.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      programmeId: row.programme_id,
    })),
    sections: (sections.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
    })),
    specializations: (specializations.data ?? []).map((row) => ({
      id: row.id,
      label: row.code ? `${row.code} · ${row.name}` : row.name,
      programmeId: row.programme_id,
    })),
  } satisfies Record<string, EligibilityMasterOption[]>;
}

function assertDriveId(driveId: string) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(driveId)) {
    throw new AppError("NOT_FOUND", "Drive was not found.");
  }
}

export async function getPlacementEligibilityWorkspace(driveId: string) {
  const session = await requireManager();
  assertDriveId(driveId);
  const supabase = await createAuthenticatedServerClient();
  const drive = await loadDrive(supabase, session.user.institution_id, driveId);
  const rule = await loadCurrentRule(supabase, session.user.institution_id, driveId);
  const generation = rule
    ? await loadGeneration(supabase, session.user.institution_id, driveId, rule.rule_version)
    : null;
  return { drive, rule, generation };
}

export async function savePlacementEligibilityRule(input: unknown) {
  const session = await requireManager();
  const parsed = eligibilityRuleInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const criteria: EligibilityCriteria = {
    programmeIds: normalizeIdList(parsed.data.programmeIds),
    batchIds: normalizeIdList(parsed.data.batchIds),
    semesterIds: normalizeIdList(parsed.data.semesterIds),
    sectionIds: normalizeIdList(parsed.data.sectionIds),
    specializationIds: normalizeIdList(parsed.data.specializationIds),
  };
  const supabase = await createAuthenticatedServerClient();
  const drive = await loadDrive(supabase, session.user.institution_id, parsed.data.driveId);
  assertDraftEditable(drive.status);
  const { data, error } = await supabase.rpc("create_placement_eligibility_rule_version", {
    p_drive_id: drive.id,
    p_programme_ids: criteria.programmeIds,
    p_batch_ids: criteria.batchIds,
    p_semester_ids: criteria.semesterIds,
    p_section_ids: criteria.sectionIds,
    p_specialization_ids: criteria.specializationIds,
  });
  if (error) {
    mapRpcError(error, "The selected academic criteria do not belong to this institution, or the drive is not a draft.");
  }
  return mapRule((data ?? {}) as Record<string, unknown>);
}

export async function generatePlacementEligibilitySnapshot(input: unknown) {
  const session = await requireManager();
  const parsed = eligibilityGenerateSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const supabase = await createAuthenticatedServerClient();
  const drive = await loadDrive(supabase, session.user.institution_id, parsed.data.driveId);
  assertDraftEditable(drive.status);
  const { data, error } = await supabase.rpc("generate_placement_eligibility_snapshot", {
    p_drive_id: drive.id,
  });
  if (error) {
    mapRpcError(error, "Save eligibility rules on a draft drive before generating a snapshot.");
  }
  return data as {
    drive_id: string;
    rule_version: number;
    evaluated_at: string;
    total_evaluated: number;
    eligible_count: number;
    not_eligible_count: number;
  };
}

export type EligibilityResultRow = {
  id: string;
  student_id: string;
  register_number: string;
  full_name: string;
  eligible: boolean;
  reason_codes: string[];
  programme_id: string | null;
  batch_id: string | null;
  semester_id: string | null;
  section_id: string | null;
  specialization_id: string | null;
};

function snapshotAcademicId(snapshot: Record<string, unknown>, key: string) {
  const value = snapshot[key];
  return typeof value === "string" && value.length > 0 ? value : null;
}

export async function listPlacementEligibilityResults(driveId: string, query: EligibilityResultQuery) {
  const session = await requireManager();
  assertDriveId(driveId);
  const supabase = await createAuthenticatedServerClient();
  const drive = await loadDrive(supabase, session.user.institution_id, driveId);
  const rule = await loadCurrentRule(supabase, session.user.institution_id, drive.id);
  if (!rule) {
    return { items: [] as EligibilityResultRow[], total: 0, labels: {} as Record<string, string> };
  }
  const generation = await loadGeneration(
    supabase,
    session.user.institution_id,
    drive.id,
    rule.rule_version,
  );
  if (!generation) {
    return { items: [] as EligibilityResultRow[], total: 0, labels: {} as Record<string, string> };
  }

  const from = eligibilityResultOffset(query);
  const { campusId, campusCode } = await resolvePlacementSelectedCampusContext(session, {
    requireCode: true,
    supabase,
  });
  let request = supabase
    .from("placement_eligibility_snapshots")
    .select("id, student_id, eligible, reason_codes, academic_snapshot", {
      count: "exact",
    })
    .eq("drive_id", drive.id)
    .eq("institution_id", session.user.institution_id)
    .eq("rule_version", rule.rule_version)
    .order(query.orderColumn, { ascending: query.ascending })
    .order("id", { ascending: true })
    .range(from, from + query.pageSize - 1);

  if (campusId && campusCode) {
    const allowedIds = await loadCampusScopedIdentityIds(
      supabase,
      session.user.institution_id,
      { campusId, campusCode },
      drive.id,
    );
    if (allowedIds.size === 0) {
      return { items: [] as EligibilityResultRow[], total: 0, labels: {} as Record<string, string> };
    }
    request = request.in("student_id", [...allowedIds]);
  }

  if (query.filter === "ELIGIBLE") {
    request = request.eq("eligible", true);
  } else if (query.filter === "NOT_ELIGIBLE") {
    request = request.eq("eligible", false);
  }
  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const identityIds = await journeyIdentityIdsMatchingSearch(
      supabase,
      session.user.institution_id,
      term,
    );
    if (identityIds.length === 0) {
      return { items: [] as EligibilityResultRow[], total: 0, labels: {} as Record<string, string> };
    }
    request = request.in("student_id", identityIds);
  }

  const { data, error, count } = await request;
  if (error) {
    logger.error("Placement eligibility result list failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR");
  }
  const displays = await loadPlacementJourneyStudentDisplays(
    supabase,
    session.user.institution_id,
    (data ?? []).map((row) => String(row.student_id)),
  );

  const items: EligibilityResultRow[] = (data ?? []).map((row) => {
    const profile = displays.get(String(row.student_id));
    const academic = (row.academic_snapshot ?? {}) as Record<string, unknown>;
    return {
      id: String(row.id),
      student_id: String(row.student_id),
      register_number: String(profile?.registerNumber ?? ""),
      full_name: String(profile?.name ?? ""),
      eligible: Boolean(row.eligible),
      reason_codes: asStringArray(row.reason_codes),
      programme_id: snapshotAcademicId(academic, "programme_id"),
      batch_id: snapshotAcademicId(academic, "batch_id"),
      semester_id: snapshotAcademicId(academic, "semester_id"),
      section_id: snapshotAcademicId(academic, "section_id"),
      specialization_id: snapshotAcademicId(academic, "specialization_id"),
    };
  });

  const labels = await loadAcademicLabels(
    supabase,
    session.user.institution_id,
    items,
  );
  return { items, total: count ?? 0, labels };
}

async function loadAcademicLabels(
  supabase: Authed,
  institutionId: string,
  items: EligibilityResultRow[],
) {
  const collect = (key: keyof Pick<
    EligibilityResultRow,
    "programme_id" | "batch_id" | "semester_id" | "section_id" | "specialization_id"
  >) => [...new Set(items.map((item) => item[key]).filter((id): id is string => Boolean(id)))];

  const programmeIds = collect("programme_id");
  const batchIds = collect("batch_id");
  const semesterIds = collect("semester_id");
  const sectionIds = collect("section_id");
  const specializationIds = collect("specialization_id");
  const labels: Record<string, string> = {};

  async function load(table: string, ids: string[], format: (row: Record<string, unknown>) => string) {
    if (ids.length === 0) return;
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .eq("institution_id", institutionId)
      .in("id", ids);
    if (error) {
      logger.error("Placement eligibility label lookup failed", { table, code: error.code });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of data ?? []) {
      labels[String(row.id)] = format(row as Record<string, unknown>);
    }
  }

  await Promise.all([
    load("programmes", programmeIds, (row) => `${row.code} · ${row.name}`),
    load("batches", batchIds, (row) => String(row.name ?? "")),
    load("semesters", semesterIds, (row) => String(row.name ?? "")),
    load("sections", sectionIds, (row) => String(row.name ?? "")),
    load("specializations", specializationIds, (row) =>
      row.code ? `${row.code} · ${row.name}` : String(row.name ?? ""),
    ),
  ]);
  return labels;
}
