import "server-only";

import {
  buildCompanyReportRows,
  buildDashboardSummary,
  buildDriveReportRows,
  buildStudentJourneyRows,
  paginateRows,
  summarizePlacementDriveReport,
  type PlacementReportFacts,
  type ReportAssessmentResultFact,
  type ReportAttendanceFact,
  type ReportCompanyFact,
  type ReportDriveFact,
  type ReportEligibilityGenerationFact,
  type ReportEligibilitySnapshotFact,
  type ReportFinalSelectionHeaderFact,
  type ReportFinalSelectionResultFact,
  type ReportJoiningFact,
  type ReportOfferFact,
  type ReportRegistrationFact,
  type ReportSelectionDecisionFact,
  type ReportStudentProfileFact,
} from "@/lib/placement/reports-aggregate";
import {
  civilDateRangeToInstants,
  isCivilDate,
  isReportDateRangeInverted,
  parsePlacementReportQuery,
  placementReportOffset,
} from "@/lib/placement/reports-query";
import {
  civilDateTimeToUtcIso,
  isValidIanaTimeZone,
} from "@/lib/placement/institution-datetime";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementReportDashboardSummary,
  PlacementReportFilterOptions,
  PlacementReportFilters,
  PlacementReportPaginated,
  PlacementReportPeriodSummary,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import type { PlacementReportType } from "@/lib/placement/reports-page-query";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { assertCanViewPlacementReports } from "@/server/authz/placement";
import { requirePlacementOperator } from "@/server/authz/modules";
import type { SessionUser } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  loadCampusScopedIdentityIds,
  resolvePlacementSelectedCampusContext,
} from "@/server/services/placement/campus-scope";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type {
  PlacementAssessmentOutcome,
  PlacementCompanyStatus,
  PlacementDriveStatus,
  PlacementJoiningStatus,
  PlacementOfferStatus,
} from "@/types/placement";

type Authed = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

const FILTER_OPTION_LIMIT = 500;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function requireReporter() {
  requireConfigured();
  const session = await requirePlacementOperator();
  assertCanViewPlacementReports(session.roles, session.moduleRoles);
  return session;
}

function parseFilters(input: unknown): PlacementReportFilters {
  try {
    return parsePlacementReportQuery(
      input && typeof input === "object" ? (input as Record<string, unknown>) : {},
    );
  } catch (error) {
    if (error instanceof Error && error.message === "PLACEMENT_REPORT_INSTITUTION_CLIENT_FORBIDDEN") {
      throw new AppError(
        "FORBIDDEN",
        "Institution scope is derived from your session and cannot be supplied by the client.",
      );
    }
    throw new AppError("VALIDATION_ERROR", "Invalid report filters.");
  }
}

async function resolveReportDateBounds(
  filters: PlacementReportFilters,
  institutionId: string,
): Promise<PlacementReportFilters> {
  if (!filters.dateFrom && !filters.dateTo) return filters;
  if (isReportDateRangeInverted(filters.dateFrom, filters.dateTo)) {
    throw new AppError("VALIDATION_ERROR", "Drive date from must be on or before drive date to.");
  }
  const needsZone = isCivilDate(filters.dateFrom) || isCivilDate(filters.dateTo);
  const timeZone = needsZone ? await getInstitutionTimezone(institutionId) : null;
  const toUtcIso =
    timeZone && isValidIanaTimeZone(timeZone)
      ? (civil: string) => civilDateTimeToUtcIso(civil, timeZone)
      : null;
  return { ...filters, ...civilDateRangeToInstants(filters, toUtcIso) };
}

async function loadCompanies(
  supabase: Authed,
  institutionId: string,
): Promise<ReportCompanyFact[]> {
  const { data, error } = await supabase
    .from("placement_companies")
    .select("id, company_name, status, institution_id")
    .eq("institution_id", institutionId);
  if (error) {
    logger.error("Placement report companies load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    company_name: String(row.company_name),
    status: row.status as PlacementCompanyStatus,
    institution_id: String(row.institution_id),
  }));
}

async function loadDrives(
  supabase: Authed,
  institutionId: string,
  filters: PlacementReportFilters,
): Promise<ReportDriveFact[]> {
  let request = supabase
    .from("placement_drives")
    .select(
      "id, institution_id, company_id, drive_code, title, job_role, job_location, status, drive_start_at, created_at, updated_at",
    )
    .eq("institution_id", institutionId);

  if (filters.companyId) request = request.eq("company_id", filters.companyId);
  if (filters.driveId) request = request.eq("id", filters.driveId);
  if (filters.driveStatus !== "ALL") request = request.eq("status", filters.driveStatus);

  const { data, error } = await request;
  if (error) {
    logger.error("Placement report drives load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    institution_id: String(row.institution_id),
    company_id: String(row.company_id),
    drive_code: String(row.drive_code),
    title: String(row.title),
    job_role: String(row.job_role ?? ""),
    job_location: String(row.job_location ?? ""),
    status: row.status as PlacementDriveStatus,
    drive_start_at: row.drive_start_at ? String(row.drive_start_at) : null,
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  }));
}

async function loadEligibility(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
): Promise<{
  generations: ReportEligibilityGenerationFact[];
  snapshots: ReportEligibilitySnapshotFact[];
}> {
  if (driveIds.length === 0) return { generations: [], snapshots: [] };

  const { data: generations, error: genError } = await supabase
    .from("placement_eligibility_generations")
    .select("drive_id, rule_version")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (genError) {
    logger.error("Placement report eligibility generations load failed", { code: genError.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }

  const mappedGens = (generations ?? []).map((row) => ({
    drive_id: String(row.drive_id),
    rule_version: Number(row.rule_version),
  }));

  const latestByDrive = new Map<string, number>();
  for (const row of mappedGens) {
    const prev = latestByDrive.get(row.drive_id);
    if (prev === undefined || row.rule_version > prev) {
      latestByDrive.set(row.drive_id, row.rule_version);
    }
  }

  // Load snapshots for all drives; aggregation keeps latest version only.
  const { data: snapshots, error: snapError } = await supabase
    .from("placement_eligibility_snapshots")
    .select("drive_id, student_id, rule_version, eligible")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (snapError) {
    logger.error("Placement report eligibility snapshots load failed", { code: snapError.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }

  return {
    generations: mappedGens,
    snapshots: (snapshots ?? []).map((row) => ({
      drive_id: String(row.drive_id),
      student_id: String(row.student_id),
      rule_version: Number(row.rule_version),
      eligible: Boolean(row.eligible),
    })),
  };
}

async function loadRegistrations(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
  campusId?: string | null,
): Promise<ReportRegistrationFact[]> {
  if (driveIds.length === 0) return [];
  let request = supabase
    .from("placement_registrations")
    .select("drive_id, student_id, status")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (campusId) {
    request = request.eq("campus_id", campusId);
  }
  const { data, error } = await request;
  if (error) {
    logger.error("Placement report registrations load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  return (data ?? []).map((row) => ({
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    status: row.status as ReportRegistrationFact["status"],
  }));
}

async function loadAttendance(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
): Promise<ReportAttendanceFact[]> {
  if (driveIds.length === 0) return [];
  const { data, error } = await supabase
    .from("placement_drive_attendance")
    .select("drive_id, student_id, status")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (error) {
    logger.error("Placement report attendance load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  return (data ?? []).map((row) => ({
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    status: row.status as ReportAttendanceFact["status"],
  }));
}

async function loadFinalSelection(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
): Promise<{
  headers: ReportFinalSelectionHeaderFact[];
  results: ReportFinalSelectionResultFact[];
}> {
  if (driveIds.length === 0) return { headers: [], results: [] };

  const { data: headers, error: headerError } = await supabase
    .from("placement_final_selections")
    .select("id, drive_id, status")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (headerError) {
    logger.error("Placement report final selection headers load failed", {
      code: headerError.code,
    });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }

  const mappedHeaders = (headers ?? []).map((row) => ({
    id: String(row.id),
    drive_id: String(row.drive_id),
    status: row.status as ReportFinalSelectionHeaderFact["status"],
  }));

  const { data: results, error: resultError } = await supabase
    .from("placement_final_selection_results")
    .select("final_selection_id, drive_id, student_id, status")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (resultError) {
    logger.error("Placement report final selection results load failed", {
      code: resultError.code,
    });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }

  return {
    headers: mappedHeaders,
    results: (results ?? []).map((row) => ({
      final_selection_id: String(row.final_selection_id),
      drive_id: String(row.drive_id),
      student_id: String(row.student_id),
      status: row.status as ReportFinalSelectionResultFact["status"],
    })),
  };
}

async function loadOffers(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
  campusId?: string | null,
): Promise<ReportOfferFact[]> {
  if (driveIds.length === 0) return [];
  let request = supabase
    .from("placement_offers")
    .select(
      "id, drive_id, company_id, student_id, status, published_at, offer_date, expected_joining_date",
    )
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (campusId) {
    request = request.eq("campus_id", campusId);
  }
  const { data, error } = await request;
  if (error) {
    logger.error("Placement report offers load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id),
    student_id: String(row.student_id),
    status: row.status as PlacementOfferStatus,
    published_at: row.published_at ? String(row.published_at) : null,
    offer_date: row.offer_date ? String(row.offer_date) : null,
    expected_joining_date: row.expected_joining_date
      ? String(row.expected_joining_date)
      : null,
  }));
}

async function loadJoinings(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
): Promise<ReportJoiningFact[]> {
  if (driveIds.length === 0) return [];
  const { data, error } = await supabase
    .from("placement_joinings")
    .select(
      "id, offer_id, drive_id, company_id, student_id, status, actual_joining_date, finalized_at",
    )
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (error) {
    logger.error("Placement report joinings load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    offer_id: String(row.offer_id),
    drive_id: String(row.drive_id),
    company_id: String(row.company_id),
    student_id: String(row.student_id),
    status: row.status as PlacementJoiningStatus,
    actual_joining_date: row.actual_joining_date ? String(row.actual_joining_date) : null,
    finalized_at: row.finalized_at ? String(row.finalized_at) : null,
  }));
}

async function loadAssessmentResults(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
): Promise<ReportAssessmentResultFact[]> {
  if (driveIds.length === 0) return [];
  const { data: assessments, error: assessmentError } = await supabase
    .from("placement_assessments")
    .select("id, drive_id, status, updated_at")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (assessmentError) {
    logger.error("Placement report assessments load failed", { code: assessmentError.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  const assessmentIds = (assessments ?? []).map((row) => String(row.id));
  if (assessmentIds.length === 0) return [];

  const assessmentMeta = new Map(
    (assessments ?? []).map((row) => [
      String(row.id),
      {
        drive_id: String(row.drive_id),
        status: String(row.status),
        updated_at: String(row.updated_at),
      },
    ]),
  );

  const { data: results, error: resultError } = await supabase
    .from("placement_assessment_results")
    .select("assessment_id, student_id, outcome, updated_at")
    .in("assessment_id", assessmentIds);
  if (resultError) {
    logger.error("Placement report assessment results load failed", { code: resultError.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }

  return (results ?? [])
    .map((row) => {
      const meta = assessmentMeta.get(String(row.assessment_id));
      if (!meta) return null;
      return {
        drive_id: meta.drive_id,
        student_id: String(row.student_id),
        outcome: row.outcome as PlacementAssessmentOutcome,
        assessment_status: meta.status,
        updated_at: row.updated_at ? String(row.updated_at) : meta.updated_at,
      };
    })
    .filter((row): row is ReportAssessmentResultFact => row !== null);
}

async function loadSelectionDecisions(
  supabase: Authed,
  institutionId: string,
  driveIds: string[],
): Promise<ReportSelectionDecisionFact[]> {
  if (driveIds.length === 0) return [];
  const { data: stages, error: stageError } = await supabase
    .from("placement_selection_stages")
    .select("id, drive_id, sequence_no, status")
    .eq("institution_id", institutionId)
    .in("drive_id", driveIds);
  if (stageError) {
    logger.error("Placement report selection stages load failed", { code: stageError.code });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }
  const stageIds = (stages ?? []).map((row) => String(row.id));
  if (stageIds.length === 0) return [];

  const stageMeta = new Map(
    (stages ?? []).map((row) => [
      String(row.id),
      {
        drive_id: String(row.drive_id),
        sequence_no: Number(row.sequence_no),
        status: String(row.status),
      },
    ]),
  );

  const { data: decisions, error: decisionError } = await supabase
    .from("placement_selection_decisions")
    .select("stage_id, student_id, decision")
    .in("stage_id", stageIds);
  if (decisionError) {
    logger.error("Placement report selection decisions load failed", {
      code: decisionError.code,
    });
    throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
  }

  return (decisions ?? [])
    .map((row) => {
      const meta = stageMeta.get(String(row.stage_id));
      if (!meta) return null;
      return {
        drive_id: meta.drive_id,
        student_id: String(row.student_id),
        decision: String(row.decision),
        stage_sequence: meta.sequence_no,
        stage_status: meta.status,
      };
    })
    .filter((row): row is ReportSelectionDecisionFact => row !== null);
}

function identifierRows(data: unknown): Record<string, unknown>[] {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (typeof data === "string") {
    try {
      const parsed = JSON.parse(data) as unknown;
      return Array.isArray(parsed) ? (parsed as Record<string, unknown>[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Placement operators cannot select student_profiles. Names and register
 * numbers come only from existing SECURITY DEFINER identifier RPCs, which
 * already authorize Head/Coordinator and return those two fields for students
 * linked to an offer, joining, final-selection result, or final-selection pool.
 */
async function loadPlacementJourneyIdentifiers(
  supabase: Authed,
  institutionId: string,
  drives: ReportDriveFact[],
  headers: ReportFinalSelectionHeaderFact[],
): Promise<ReportStudentProfileFact[]> {
  const byId = new Map<string, ReportStudentProfileFact>();
  const remember = (row: Record<string, unknown>) => {
    const id = String(row.student_id ?? "");
    const full_name = String(row.full_name ?? "").trim();
    const register_number = String(row.register_number ?? "").trim();
    if (!id || byId.has(id) || (!full_name && !register_number)) return;
    byId.set(id, { id, full_name, register_number, institution_id: institutionId });
  };

  const loads = [
    ...drives.flatMap((drive) => [
      supabase.rpc("list_placement_offer_identifiers", { p_drive_id: drive.id }),
      supabase.rpc("list_placement_joinings_for_drive", { p_drive_id: drive.id }),
    ]),
    ...headers.flatMap((header) => [
      supabase.rpc("list_placement_final_selection_result_identifiers", {
        p_final_selection_id: header.id,
      }),
      supabase.rpc("list_placement_final_selection_pool", { p_final_selection_id: header.id }),
    ]),
  ];
  const results = await Promise.all(loads);
  for (const result of results) {
    if (result.error) {
      logger.error("Placement report student identifier load failed", { code: result.error.code });
      throw new AppError("INTERNAL_ERROR", "Placement report could not be loaded.");
    }
    for (const row of identifierRows(result.data)) remember(row);
  }
  return [...byId.values()];
}

async function loadInstitutionFacts(
  session: SessionUser,
  filters: PlacementReportFilters,
  options: { includeJourneyDetails: boolean },
): Promise<PlacementReportFacts> {
  const institutionId = session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const [{ campusId, campusCode }, companies, drives] = await Promise.all([
    resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }),
    loadCompanies(supabase, institutionId),
    loadDrives(supabase, institutionId, filters),
  ]);
  const driveIds = drives.map((d) => d.id);
  const allowedIdentityIds =
    campusId && campusCode
      ? await loadCampusScopedIdentityIds(supabase, institutionId, { campusId, campusCode })
      : null;

  const [
    eligibility,
    registrations,
    attendance,
    finalSelection,
    offers,
    joinings,
    assessmentResults,
    selectionDecisions,
  ] = await Promise.all([
    loadEligibility(supabase, institutionId, driveIds),
    loadRegistrations(supabase, institutionId, driveIds, campusId),
    loadAttendance(supabase, institutionId, driveIds),
    loadFinalSelection(supabase, institutionId, driveIds),
    loadOffers(supabase, institutionId, driveIds, campusId),
    loadJoinings(supabase, institutionId, driveIds),
    options.includeJourneyDetails
      ? loadAssessmentResults(supabase, institutionId, driveIds)
      : Promise.resolve([] as ReportAssessmentResultFact[]),
    options.includeJourneyDetails
      ? loadSelectionDecisions(supabase, institutionId, driveIds)
      : Promise.resolve([] as ReportSelectionDecisionFact[]),
  ]);

  const students = options.includeJourneyDetails
    ? await loadPlacementJourneyIdentifiers(supabase, institutionId, drives, finalSelection.headers)
    : [];

  const campusOfferIds = campusId ? new Set(offers.map((row) => row.id)) : null;
  const scopedIdentityIds = allowedIdentityIds
    ? new Set<string>([
        ...allowedIdentityIds,
        ...registrations.map((row) => row.student_id),
        ...offers.map((row) => row.student_id),
      ])
    : null;

  return {
    companies,
    drives,
    eligibilityGenerations: eligibility.generations,
    eligibilitySnapshots: scopedIdentityIds
      ? eligibility.snapshots.filter((row) => scopedIdentityIds.has(row.student_id))
      : eligibility.snapshots,
    registrations,
    attendance: scopedIdentityIds
      ? attendance.filter((row) => scopedIdentityIds.has(row.student_id))
      : attendance,
    finalSelectionHeaders: finalSelection.headers,
    finalSelectionResults: scopedIdentityIds
      ? finalSelection.results.filter((row) => scopedIdentityIds.has(row.student_id))
      : finalSelection.results,
    offers,
    joinings: campusOfferIds
      ? joinings.filter(
          (row) => campusOfferIds.has(row.offer_id) || scopedIdentityIds!.has(row.student_id),
        )
      : joinings,
    assessmentResults: scopedIdentityIds
      ? assessmentResults.filter((row) => scopedIdentityIds.has(row.student_id))
      : assessmentResults,
    selectionDecisions: scopedIdentityIds
      ? selectionDecisions.filter((row) => scopedIdentityIds.has(row.student_id))
      : selectionDecisions,
    students: scopedIdentityIds
      ? students.filter((row) => scopedIdentityIds.has(row.id))
      : students,
  };
}

export async function getPlacementReportDashboardSummary(): Promise<PlacementReportDashboardSummary> {
  const session = await requireReporter();
  const facts = await loadInstitutionFacts(session, parseFilters({}), {
    includeJourneyDetails: false,
  });
  return buildDashboardSummary(facts);
}

/** Period funnel from drive rows. Search and status filters are ignored. */
export async function summarizePlacementReportPeriod(
  input: unknown = {},
): Promise<PlacementReportPeriodSummary> {
  const session = await requireReporter();
  const filters = await resolveReportDateBounds(parseFilters(input), session.user.institution_id);
  const periodFilters: PlacementReportFilters = {
    ...filters,
    search: "",
    companyId: null,
    driveId: null,
    companyStatus: "ALL",
    driveStatus: "ALL",
    offerStatus: "ALL",
    joiningStatus: "ALL",
  };
  const facts = await loadInstitutionFacts(session, periodFilters, {
    includeJourneyDetails: false,
  });
  return summarizePlacementDriveReport(buildDriveReportRows(facts, periodFilters));
}

export async function listPlacementCompanyReport(
  input: unknown = {},
): Promise<PlacementReportPaginated<PlacementCompanyReportRow>> {
  const session = await requireReporter();
  const filters = await resolveReportDateBounds(parseFilters(input), session.user.institution_id);
  const facts = await loadInstitutionFacts(session, filters, {
    includeJourneyDetails: false,
  });
  const rows = buildCompanyReportRows(facts, filters);
  return paginateRows(rows, filters.page, filters.pageSize);
}

export async function listPlacementDriveReport(
  input: unknown = {},
): Promise<PlacementReportPaginated<PlacementDriveReportRow>> {
  const session = await requireReporter();
  const filters = await resolveReportDateBounds(parseFilters(input), session.user.institution_id);
  const facts = await loadInstitutionFacts(session, filters, {
    includeJourneyDetails: false,
  });
  const rows = buildDriveReportRows(facts, filters);
  return paginateRows(rows, filters.page, filters.pageSize);
}

export async function listPlacementStudentJourneyReport(
  input: unknown = {},
): Promise<PlacementReportPaginated<PlacementStudentJourneyRow>> {
  const session = await requireReporter();
  const filters = await resolveReportDateBounds(parseFilters(input), session.user.institution_id);
  const facts = await loadInstitutionFacts(session, filters, {
    includeJourneyDetails: true,
  });
  const rows = buildStudentJourneyRows(facts, filters);
  return paginateRows(rows, filters.page, filters.pageSize);
}

/**
 * Full filtered company rows for CSV export (ignores UI page/pageSize).
 * Caller must enforce PLACEMENT_REPORT_CSV_MAX_ROWS.
 */
export async function collectPlacementCompanyReportRows(
  input: unknown = {},
): Promise<PlacementCompanyReportRow[]> {
  const session = await requireReporter();
  const filters = await resolveReportDateBounds(parseFilters(input), session.user.institution_id);
  const facts = await loadInstitutionFacts(session, filters, {
    includeJourneyDetails: false,
  });
  return buildCompanyReportRows(facts, filters);
}

/** Full filtered drive rows for CSV export (ignores UI page/pageSize). */
export async function collectPlacementDriveReportRows(
  input: unknown = {},
): Promise<PlacementDriveReportRow[]> {
  const session = await requireReporter();
  const filters = await resolveReportDateBounds(parseFilters(input), session.user.institution_id);
  const facts = await loadInstitutionFacts(session, filters, {
    includeJourneyDetails: false,
  });
  return buildDriveReportRows(facts, filters);
}

/** Full filtered student journey rows for CSV export (ignores UI page/pageSize). */
export async function collectPlacementStudentJourneyReportRows(
  input: unknown = {},
  options?: { finalSelectionVisibility?: "published" | "operational" },
): Promise<PlacementStudentJourneyRow[]> {
  const session = await requireReporter();
  const filters = await resolveReportDateBounds(parseFilters(input), session.user.institution_id);
  const facts = await loadInstitutionFacts(session, filters, {
    includeJourneyDetails: true,
  });
  return buildStudentJourneyRows(facts, filters, {
    finalSelectionVisibility: options?.finalSelectionVisibility ?? "published",
  });
}

/**
 * Drive SQL filters that change which rows loadInstitutionFacts reads.
 * Search, offer, joining, and dates are applied in memory, so a matching key
 * can build both the table and the period summary from one fact load.
 */
export function placementReportFactsCanBeShared(
  list: Pick<PlacementReportFilters, "companyId" | "driveId" | "driveStatus">,
  period: Pick<PlacementReportFilters, "companyId" | "driveId" | "driveStatus">,
) {
  return (
    (list.companyId ?? null) === (period.companyId ?? null) &&
    (list.driveId ?? null) === (period.driveId ?? null) &&
    list.driveStatus === period.driveStatus
  );
}

const EMPTY_REPORT_FILTER_OPTIONS: PlacementReportFilterOptions = { companies: [], drives: [] };

async function loadFilterOptions(institutionId: string): Promise<PlacementReportFilterOptions> {
  const supabase = await createAuthenticatedServerClient();
  const [companiesResult, drivesResult] = await Promise.all([
    supabase
      .from("placement_companies")
      .select("id, company_name")
      .eq("institution_id", institutionId)
      .order("company_name", { ascending: true })
      .limit(FILTER_OPTION_LIMIT),
    supabase
      .from("placement_drives")
      .select("id, drive_code, title, company_id")
      .eq("institution_id", institutionId)
      .order("drive_start_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(FILTER_OPTION_LIMIT),
  ]);
  if (companiesResult.error || drivesResult.error) {
    logger.error("Placement report filter options load failed", {
      code: companiesResult.error?.code ?? drivesResult.error?.code,
    });
    throw new AppError("INTERNAL_ERROR", "Report filters could not be loaded.");
  }
  return {
    companies: (companiesResult.data ?? []).map((row) => ({
      id: String(row.id),
      name: String(row.company_name),
    })),
    drives: (drivesResult.data ?? []).map((row) => ({
      id: String(row.id),
      code: String(row.drive_code),
      title: String(row.title),
      company_id: String(row.company_id),
    })),
  };
}

/** Company/drive choices for report filters, scoped to the caller's institution. */
export async function listPlacementReportFilterOptions(): Promise<PlacementReportFilterOptions> {
  const session = await requireReporter();
  return loadFilterOptions(session.user.institution_id);
}

export type PlacementReportsScreen = {
  companyRows: PlacementCompanyReportRow[];
  driveRows: PlacementDriveReportRow[];
  studentRows: PlacementStudentJourneyRow[];
  total: number;
  summary: PlacementReportPeriodSummary | null;
  filterOptions: PlacementReportFilterOptions;
  loadError?: string;
};

/**
 * One screen load for /placements/reports.
 * The table and the period summary share a fact read when their drive SQL
 * filters match. Otherwise those reads run together, not one after the other.
 */
export async function loadPlacementReportsScreen(input: {
  report: PlacementReportType;
  listInput: unknown;
  periodInput: unknown;
  needsOptions: boolean;
}): Promise<PlacementReportsScreen> {
  const session = await requireReporter();
  const institutionId = session.user.institution_id;
  const emptyRows = {
    companyRows: [] as PlacementCompanyReportRow[],
    driveRows: [] as PlacementDriveReportRow[],
    studentRows: [] as PlacementStudentJourneyRow[],
    total: 0,
  };

  let listFilters: PlacementReportFilters;
  let periodFilters: PlacementReportFilters;
  try {
    [listFilters, periodFilters] = await Promise.all([
      resolveReportDateBounds(parseFilters(input.listInput), institutionId),
      resolveReportDateBounds(parseFilters(input.periodInput), institutionId),
    ]);
  } catch (error) {
    return {
      ...emptyRows,
      summary: null,
      filterOptions: input.needsOptions
        ? await loadFilterOptions(institutionId).catch(() => EMPTY_REPORT_FILTER_OPTIONS)
        : EMPTY_REPORT_FILTER_OPTIONS,
      loadError: isAppError(error) ? error.safeMessage : "Placement report could not be loaded.",
    };
  }

  const includeJourney = input.report === "students";
  const share = placementReportFactsCanBeShared(listFilters, periodFilters);
  const listFacts = loadInstitutionFacts(session, listFilters, {
    includeJourneyDetails: includeJourney,
  });
  const summaryFacts = share
    ? listFacts
    : loadInstitutionFacts(session, periodFilters, { includeJourneyDetails: false });
  const optionsTask = input.needsOptions
    ? loadFilterOptions(institutionId).catch(() => EMPTY_REPORT_FILTER_OPTIONS)
    : Promise.resolve(EMPTY_REPORT_FILTER_OPTIONS);

  const [listResult, summaryResult, filterOptions] = await Promise.all([
    listFacts.then(
      (facts) => ({ ok: true as const, facts }),
      (error: unknown) => ({ ok: false as const, error }),
    ),
    summaryFacts.then(
      (facts) => ({ ok: true as const, facts }),
      (error: unknown) => ({ ok: false as const, error }),
    ),
    optionsTask,
  ]);

  if (!listResult.ok) {
    return {
      ...emptyRows,
      summary: null,
      filterOptions,
      loadError: isAppError(listResult.error)
        ? listResult.error.safeMessage
        : "Placement report could not be loaded.",
    };
  }

  const summary = summaryResult.ok
    ? summarizePlacementDriveReport(buildDriveReportRows(summaryResult.facts, periodFilters))
    : null;

  if (input.report === "companies") {
    const page = paginateRows(buildCompanyReportRows(listResult.facts, listFilters), listFilters.page, listFilters.pageSize);
    return { ...emptyRows, companyRows: page.items, total: page.total, summary, filterOptions };
  }
  if (input.report === "drives") {
    const page = paginateRows(buildDriveReportRows(listResult.facts, listFilters), listFilters.page, listFilters.pageSize);
    return { ...emptyRows, driveRows: page.items, total: page.total, summary, filterOptions };
  }
  const page = paginateRows(
    buildStudentJourneyRows(listResult.facts, listFilters),
    listFilters.page,
    listFilters.pageSize,
  );
  return { ...emptyRows, studentRows: page.items, total: page.total, summary, filterOptions };
}

/** Exported for Step 5 CSV reuse — same filters, no UI. */
export { parseFilters as parsePlacementReportFiltersForExport, placementReportOffset };
