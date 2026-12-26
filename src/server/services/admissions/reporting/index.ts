import "server-only";

import { cache } from "react";
import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { toCsv } from "@/lib/imports/csv";
import { logger } from "@/lib/logger/logger";
import { isStatementTimeoutError } from "@/lib/network/statement-timeout";
import {
  parseReportingFilters,
  resolveCounsellorFilterIds,
  resolveProgrammeFilterIds,
  resolveReportingDateRange,
  resolveSourceFilterCodes,
  type AdmissionsReportFilters,
  type AdmissionsResolvedDateRange,
} from "@/lib/admissions/reporting-filters";
import {
  requireAdmissionsReportsViewer,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  createServiceRoleClient,
  isServiceRoleConfigured,
} from "@/server/db/service-role-client";
import {
  buildFunnelStages,
  toConversionPercent,
  type FunnelCounts,
  type FunnelStage,
} from "@/server/services/admissions/reporting/metrics";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import { businessRoundPresentation } from "@/lib/admissions/business-journey";
import { isSuccessfulCallOutcome } from "@/lib/admissions/first-contact-sla";
import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_CALL_OUTCOMES,
  type AdmissionApplicationStatus,
} from "@/types/admissions";
import {
  emptyDeferredBusinessJourney,
  type BusinessJourneyDashboardAnalytics,
} from "@/server/services/admissions/business-journey-analytics";
import {
  applyApplicationOwnerFilter,
  resolveApplicationListOwnerFilter,
} from "@/server/services/admissions/application-access";
import { isCounsellorLeadScoped } from "@/server/services/admissions/lead-access";
import {
  applyLeadReadAccess,
  loadServiceLeadReadAccess,
} from "@/server/services/admissions/lead-read-access";
import {
  loadDashboardPrimaryIntelligence,
  unavailableDashboardIntelligence,
  type DashboardIntelligence,
} from "@/server/services/admissions/dashboard-intelligence";
import { countLeadQueues } from "@/server/services/admissions/leads";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

type SupabaseClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

/** Row-level detail table preview cap (KPI counts always use full-dataset exact counts). */
const MAX_REPORT_ROWS = 2000;
const REPORT_PAGE_CHUNK = 1000;
const REPORT_IN_CHUNK = 200;
const REPORT_CACHE_TTL_MS = 45_000;
const reportResultCache = new Map<string, { at: number; result: AdmissionsReportResult }>();
const inFlightReportLoads = new Map<string, Promise<AdmissionsReportResult>>();

function reportCacheKey(
  reportId: AdmissionsReportId,
  ctx: AdmissionsAccessContext,
  filters: AdmissionsReportFilters,
): string {
  return JSON.stringify({
    reportId,
    inst: ctx.session.user.institution_id,
    actor: ctx.session.user.id,
    role: ctx.admissionsRole ?? "",
    dataClass: ctx.session.dataClass ?? "",
    team: ctx.canViewTeamReports,
    unassigned: ctx.canViewUnassignedLeads,
    filters,
  });
}

function readCachedReport(key: string): AdmissionsReportResult | null {
  const hit = reportResultCache.get(key);
  if (!hit || Date.now() - hit.at > REPORT_CACHE_TTL_MS) return null;
  return hit.result;
}

function writeCachedReport(key: string, result: AdmissionsReportResult): AdmissionsReportResult {
  if (reportResultCache.size > 300) {
    const now = Date.now();
    for (const [k, entry] of reportResultCache.entries()) {
      if (now - entry.at > REPORT_CACHE_TTL_MS) reportResultCache.delete(k);
    }
  }
  reportResultCache.set(key, { at: Date.now(), result });
  return result;
}

async function runCachedReport(
  key: string,
  loader: () => Promise<AdmissionsReportResult>,
): Promise<AdmissionsReportResult> {
  const cached = readCachedReport(key);
  if (cached) return cached;
  const existing = inFlightReportLoads.get(key);
  if (existing) return existing;

  const promise = loader()
    .then((result) => writeCachedReport(key, result))
    .finally(() => {
      inFlightReportLoads.delete(key);
    });
  inFlightReportLoads.set(key, promise);
  return promise;
}

export function invalidateAdmissionsReportsForInstitution(institutionId: string): void {
  if (!institutionId) return;
  const marker = `"inst":"${institutionId}"`;
  for (const key of reportResultCache.keys()) {
    if (key.includes(marker)) reportResultCache.delete(key);
  }
  void import("@/server/services/admissions/reporting/source-lead")
    .then((mod) => mod.invalidateSourceLeadReportCache(institutionId))
    .catch(() => undefined);
}

function throwReportQueryError(
  error: { code?: string; message?: string } | null | undefined,
  reportId: AdmissionsReportId,
  phase: string,
): never {
  const code = error?.code ?? "UNKNOWN";
  logger.error("Admissions report query failed", { reportId, phase, code });
  if (code === "57014" || /canceling statement due to statement timeout/i.test(error?.message ?? "")) {
    throw new AppError(
      "INTERNAL_ERROR",
      "This report is taking too long under current load. Please narrow the date range and retry.",
    );
  }
  throw new AppError("INTERNAL_ERROR");
}

async function paginateAllRows<T>(
  reportId: AdmissionsReportId,
  phase: string,
  fetchPage: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>,
  pageSize = REPORT_PAGE_CHUNK,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) throwReportQueryError(error, reportId, phase);
    const page = (data ?? []) as T[];
    all.push(...page);
    if (page.length < pageSize) break;
  }
  return all;
}

async function chunkInQuery<T>(
  ids: string[],
  reportId: AdmissionsReportId,
  phase: string,
  fetchChunk: (chunk: string[]) => PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>,
  chunkSize = REPORT_IN_CHUNK,
): Promise<T[]> {
  const uniqueIds = [...new Set(ids.filter(Boolean))];
  if (uniqueIds.length === 0) return [];
  const results: T[] = [];
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const { data, error } = await fetchChunk(chunk);
    if (error) throwReportQueryError(error, reportId, phase);
    if (Array.isArray(data)) results.push(...(data as T[]));
  }
  return results;
}

function logSlowReport(reportId: AdmissionsReportId, startedAt: number, rowCount: number): void {
  const durationMs = Date.now() - startedAt;
  if (durationMs >= 2_000) {
    logger.warn("Admissions report slow", { reportId, durationMs, rowCount });
  }
}

// ---------------------------------------------------------------------------
// Shared result shape
// ---------------------------------------------------------------------------

export const ADMISSIONS_REPORT_IDS = [
  "FUNNEL",
  "COUNSELLOR",
  "SOURCE",
  "PROGRAMME",
  "LEAD",
  "SOURCE_LEAD",
  "APPLICATION",
  "INTERVIEW",
  "SELECTION",
  "OFFER",
  "CONFIRMED",
  "FOLLOWUP",
  "CALL",
  "TASK",
  "IMPORT",
] as const;
export type AdmissionsReportId = (typeof ADMISSIONS_REPORT_IDS)[number];

export const ADMISSIONS_REPORT_LABELS: Record<AdmissionsReportId, string> = {
  FUNNEL: "Admissions Funnel",
  COUNSELLOR: "Counsellor Performance",
  SOURCE: "Primary Lead Source Performance",
  PROGRAMME: "Programme Performance",
  LEAD: "Lead Report",
  SOURCE_LEAD: "Source-wise Lead Report",
  APPLICATION: "Application Pipeline",
  INTERVIEW: "Interview Report",
  SELECTION: "Selection Report",
  OFFER: "Offer Report",
  CONFIRMED: "Confirmed Admissions",
  FOLLOWUP: "Follow-up Report",
  CALL: "Call Activity",
  TASK: "Task Report",
  IMPORT: "Import Performance",
};

export type AdmissionsReportColumn = { key: string; label: string };
export type AdmissionsReportSummaryStat = { label: string; value: string | number };
export type AdmissionsReportRow = Record<string, string | number | null>;

export type AdmissionsReportResult = {
  reportId: AdmissionsReportId;
  title: string;
  dateRangeLabel: string;
  columns: AdmissionsReportColumn[];
  rows: AdmissionsReportRow[];
  summary: AdmissionsReportSummaryStat[];
  appliedFilters: AdmissionsReportFilters;
  truncated: boolean;
  pagination?: { page: number; pageSize: number; totalRows: number };
  callHistoryByRow?: Array<
    Array<{
      id: string;
      calledAt: string;
      status: string;
      remarks: string;
      counsellor: string;
    }>
  >;
};

function toRawFilterRecord(input: unknown): Record<string, string | string[] | undefined> {
  if (input instanceof URLSearchParams) {
    const record: Record<string, string> = {};
    input.forEach((value, key) => {
      record[key] = value;
    });
    return record;
  }
  if (input && typeof input === "object") {
    return input as Record<string, string | string[] | undefined>;
  }
  return {};
}

async function resolveFilters(
  rawFilters: unknown,
  institutionId?: string,
): Promise<{ filters: AdmissionsReportFilters; dateRange: AdmissionsResolvedDateRange }> {
  const filters = parseReportingFilters(toRawFilterRecord(rawFilters));
  let timeZone: string | null = null;
  if (institutionId) {
    const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
    timeZone = await getInstitutionTimezone(institutionId);
  }
  const dateRange = resolveReportingDateRange(filters, new Date(), timeZone);
  return { filters, dateRange };
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function displayName(row: {
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
} | null): string {
  if (!row) return "—";
  return [row.first_name, row.middle_name, row.last_name].filter(Boolean).join(" ") || "—";
}

/**
 * Team-wide reports (institution-wide process visibility, not a personal
 * portfolio) require the same lead-ops manager capability as bulk import and
 * assignment settings.
 */
function assertTeamScope(ctx: AdmissionsAccessContext) {
  if (!ctx.canViewTeamReports) {
    throw new AppError(
      "FORBIDDEN",
      "Only a lead-ops manager or module admin can view this report.",
    );
  }
}

/**
 * Resolves the effective "mine vs everyone" scope for personal-portfolio
 * reports (Counsellor Performance, Lead, Follow-up, Call, Task). Managers
 * may request any counsellor (or omit the filter for everyone); a
 * non-manager may only ever see their own data — requesting another
 * counsellor's id is a FORBIDDEN request, not a silent override.
 */
function resolvePersonalScope(
  ctx: AdmissionsAccessContext,
  requestedCounsellorUserId: string | null,
): string | null {
  if (ctx.canViewTeamReports) return requestedCounsellorUserId;
  if (requestedCounsellorUserId && requestedCounsellorUserId !== ctx.session.user.id) {
    throw new AppError("FORBIDDEN", "You can only view your own report.");
  }
  return ctx.session.user.id;
}

/**
 * Resolves offering ids for an admission cycle so cycleId can be applied on
 * lead/application paths that join through admission_program_offerings.
 * Returns null when no cycle filter is requested.
 * Returns [] when the cycle has no offerings (caller should short-circuit).
 */
async function resolveOfferingIdsForCycle(
  supabase: SupabaseClient,
  institutionId: string,
  cycleId: string | null,
): Promise<string[] | null> {
  if (!cycleId) return null;
  const { data: intakes, error: intakeError } = await supabase
    .from("admission_intakes")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_cycle_id", cycleId);
  if (intakeError) {
    logger.error("Admissions reporting cycle->intake resolve failed", {
      code: intakeError.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const intakeIds = (intakes ?? []).map((row) => row.id as string);
  if (intakeIds.length === 0) return [];
  const { data: offerings, error: offeringError } = await supabase
    .from("admission_program_offerings")
    .select("id")
    .eq("institution_id", institutionId)
    .in("admission_intake_id", intakeIds);
  if (offeringError) {
    logger.error("Admissions reporting cycle->offering resolve failed", {
      code: offeringError.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return (offerings ?? []).map((row) => row.id as string);
}

/**
 * Resolves application ids matching a programme filter (leads/applications
 * have no direct FK chain to programmes other than through the offering).
 * Returns null when no programme filter is requested (no `.in()` needed).
 */
async function resolveApplicationIdsForProgramme(
  supabase: SupabaseClient,
  institutionId: string,
  programmeId: string | string[] | null,
): Promise<string[] | null> {
  const ids = Array.isArray(programmeId)
    ? programmeId
    : programmeId
      ? [programmeId]
      : [];
  if (ids.length === 0) return null;
  let query = supabase
    .from("admission_applications")
    .select("id, admission_program_offerings!inner ( programme_id )")
    .eq("institution_id", institutionId);
  query =
    ids.length === 1
      ? query.eq("admission_program_offerings.programme_id", ids[0])
      : query.in("admission_program_offerings.programme_id", ids);
  const { data, error } = await query;
  if (error) {
    logger.error("Admissions reporting programme->application resolve failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => row.id as string);
}

/** Apply single `.eq` or multi `.in` for UUID dimension filters. */
function applyIdFilter<T extends { eq: (column: string, value: string) => T; in: (column: string, values: string[]) => T }>(
  query: T,
  column: string,
  ids: string[],
): T {
  if (ids.length === 0) return query;
  return ids.length === 1 ? query.eq(column, ids[0]) : query.in(column, ids);
}

/**
 * Applies a "primary date if not null, else fallback date, within range"
 * filter using a PostgREST OR-group. Used for stages where the canonical
 * timestamp can be null (e.g. application.submitted_at before submission).
 */
function applyCoalescedDateFilter<T extends { or: (filter: string) => T }>(
  query: T,
  primaryColumn: string,
  fallbackColumn: string,
  range: AdmissionsResolvedDateRange,
): T {
  const primaryInRange = `and(${primaryColumn}.gte.${range.fromIso},${primaryColumn}.lte.${range.toIso})`;
  const fallbackInRange = `and(${primaryColumn}.is.null,${fallbackColumn}.gte.${range.fromIso},${fallbackColumn}.lte.${range.toIso})`;
  return query.or(`${primaryInRange},${fallbackInRange}`);
}

// ---------------------------------------------------------------------------
// 1. Funnel Report
// ---------------------------------------------------------------------------

export async function getFunnelReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const cacheKey = reportCacheKey("FUNNEL", ctx, filters);

  return runCachedReport(cacheKey, async () => {
    const startedAt = Date.now();
    const supabase = await createAuthenticatedServerClient();
    const institutionId = ctx.session.user.institution_id;
    const programmeFilterIds = resolveProgrammeFilterIds(filters);
    const sourceFilterCodes = resolveSourceFilterCodes(filters);
    const selectedCounsellorIds = ctx.canViewTeamReports ? resolveCounsellorFilterIds(filters) : [];

    const [leadAccess, applicationIds, cycleOfferingIds] = await Promise.all([
      isServiceRoleConfigured()
        ? loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
        : Promise.resolve(null),
      resolveApplicationIdsForProgramme(supabase, institutionId, programmeFilterIds),
      resolveOfferingIdsForCycle(supabase, institutionId, filters.cycleId),
    ]);
    const leadClient = leadAccess?.supabase ?? supabase;
    const noApplicationsForProgramme =
      programmeFilterIds.length > 0 && applicationIds?.length === 0;
    const noOfferingsForCycle = filters.cycleId !== null && cycleOfferingIds?.length === 0;

    let leadsPromise: PromiseLike<{
      count: number | null;
      error: { code?: string; message?: string } | null;
    }>;
    if (leadAccess?.empty || noOfferingsForCycle) {
      leadsPromise = Promise.resolve({ count: 0, error: null });
    } else {
      let leadsQuery = leadClient
        .from("admission_leads")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .is("deleted_at", null)
        .gte("created_at", dateRange.fromIso)
        .lte("created_at", dateRange.toIso);
      if (leadAccess) leadsQuery = applyLeadReadAccess(leadsQuery, leadAccess);
      leadsQuery = applyIdFilter(leadsQuery, "programme_id", programmeFilterIds);
      if (selectedCounsellorIds.length > 0) {
        leadsQuery = applyIdFilter(leadsQuery, "assigned_to_user_id", selectedCounsellorIds);
      }
      if (sourceFilterCodes.length === 1) {
        leadsQuery = leadsQuery.eq("source", sourceFilterCodes[0]);
      } else if (sourceFilterCodes.length > 1) {
        leadsQuery = leadsQuery.in("source", sourceFilterCodes);
      }
      if (filters.leadStatus) leadsQuery = leadsQuery.eq("status", filters.leadStatus);
      if (cycleOfferingIds && cycleOfferingIds.length > 0) {
        leadsQuery = leadsQuery.in("admission_program_offering_id", cycleOfferingIds);
      }
      leadsPromise = leadsQuery;
    }

    let applicationsQuery = supabase
      .from("admission_applications")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId);
    applicationsQuery = applyCoalescedDateFilter(
      applicationsQuery,
      "submitted_at",
      "created_at",
      dateRange,
    );
    if (filters.applicationStatus) {
      applicationsQuery = applicationsQuery.eq("status", filters.applicationStatus);
    }
    if (filters.awardingUniversityId) {
      applicationsQuery = applicationsQuery.eq(
        "awarding_university_id",
        filters.awardingUniversityId,
      );
    }
    if (applicationIds) applicationsQuery = applicationsQuery.in("id", applicationIds);
    if (noOfferingsForCycle) {
      applicationsQuery = applicationsQuery.eq("id", "00000000-0000-0000-0000-000000000000");
    } else if (cycleOfferingIds && cycleOfferingIds.length > 0) {
      applicationsQuery = applicationsQuery.in(
        "admission_program_offering_id",
        cycleOfferingIds,
      );
    }

    let eligibleQuery = supabase
      .from("admission_eligibility_reviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["ELIGIBLE", "CONDITIONALLY_ELIGIBLE"])
      .gte("updated_at", dateRange.fromIso)
      .lte("updated_at", dateRange.toIso);
    if (applicationIds) eligibleQuery = eligibleQuery.in("application_id", applicationIds);

    let interviewedQuery = supabase
      .from("admission_interviews")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "COMPLETED");
    interviewedQuery = applyCoalescedDateFilter(
      interviewedQuery,
      "completed_at",
      "scheduled_at",
      dateRange,
    );
    if (applicationIds) interviewedQuery = interviewedQuery.in("application_id", applicationIds);

    let selectedQuery = supabase
      .from("admission_selection_decisions")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("decision", "SELECTED")
      .gte("created_at", dateRange.fromIso)
      .lte("created_at", dateRange.toIso);
    if (applicationIds) selectedQuery = selectedQuery.in("application_id", applicationIds);

    let offersQuery = supabase
      .from("admission_offers")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["ISSUED", "ACCEPTED", "DECLINED", "EXPIRED", "WITHDRAWN"])
      .not("issued_at", "is", null)
      .gte("issued_at", dateRange.fromIso)
      .lte("issued_at", dateRange.toIso);
    if (applicationIds) offersQuery = offersQuery.in("application_id", applicationIds);

    let confirmedQuery = supabase
      .from("admission_confirmations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "CONFIRMED")
      .gte("confirmed_at", dateRange.fromIso)
      .lte("confirmed_at", dateRange.toIso);
    if (applicationIds) confirmedQuery = confirmedQuery.in("application_id", applicationIds);

    const zeroOk = { count: 0, error: null } as {
      count: number | null;
      error: { code?: string; message?: string } | null;
    };
    const [leads, applications, eligible, interviewed, selected, offers, confirmed] =
      noApplicationsForProgramme
        ? [await leadsPromise, zeroOk, zeroOk, zeroOk, zeroOk, zeroOk, zeroOk]
        : await Promise.all([
            leadsPromise,
            applicationsQuery,
            eligibleQuery,
            interviewedQuery,
            selectedQuery,
            offersQuery,
            confirmedQuery,
          ]);

    // Never silently convert a database error or statement timeout into a zero count.
    const stageChecks: Array<[string, { count: number | null; error?: { code?: string; message?: string } | null }]> = [
      ["leads", leads],
      ["applications", applications],
      ["eligible", eligible],
      ["interviewed", interviewed],
      ["selected", selected],
      ["offers", offers],
      ["confirmed", confirmed],
    ];
    for (const [phase, res] of stageChecks) {
      if (res.error) {
        throwReportQueryError(res.error, "FUNNEL", phase);
      }
      if (typeof res.count !== "number") {
        throwReportQueryError(
          { code: "MISSING_COUNT", message: `Stage count unavailable for ${phase}` },
          "FUNNEL",
          phase,
        );
      }
    }

    const counts: FunnelCounts = {
      leads: leads.count ?? 0,
      applications: applications.count ?? 0,
      eligible: eligible.count ?? 0,
      interviewed: interviewed.count ?? 0,
      selected: selected.count ?? 0,
      offers: offers.count ?? 0,
      confirmed: confirmed.count ?? 0,
    };
    const stages = buildFunnelStages(counts);

    logSlowReport("FUNNEL", startedAt, stages.length);
    return {
      reportId: "FUNNEL",
      title: ADMISSIONS_REPORT_LABELS.FUNNEL,
      dateRangeLabel: dateRange.label,
      columns: [
        { key: "label", label: "Stage" },
        { key: "count", label: "Count" },
        { key: "conversionFromPrevious", label: "% from prior stage" },
        { key: "conversionFromFirst", label: "% of leads" },
      ],
      rows: stages.map((stage: FunnelStage) => ({
        label: stage.label,
        count: stage.count,
        conversionFromPrevious: stage.conversionFromPrevious ?? "—",
        conversionFromFirst: stage.conversionFromFirst ?? "—",
      })),
      summary: [
        { label: "Leads", value: counts.leads },
        { label: "Confirmed", value: counts.confirmed },
        {
          label: "Overall conversion",
          value: toConversionPercent(counts.confirmed, counts.leads) ?? "—",
        },
      ],
      appliedFilters: filters,
      truncated: false,
    };
  });
}

// ---------------------------------------------------------------------------
// 2. Counsellor Performance Report
// ---------------------------------------------------------------------------

/* multi-counsellor filter uses resolveCounsellorFilterIds */
export async function getCounsellorPerformanceReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const selectedCounsellorIds = resolveCounsellorFilterIds(filters);
  // Personal viewers are always forced to self; managers may multi-select.
  const personalScopedId = resolvePersonalScope(
    ctx,
    ctx.canViewTeamReports ? null : (selectedCounsellorIds[0] ?? filters.counsellorUserId),
  );
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const nowIso = new Date().toISOString();
  const cacheKey = reportCacheKey("COUNSELLOR", ctx, filters);
  const cached = readCachedReport(cacheKey);
  if (cached) return cached;

  const startedAt = Date.now();
  const [staffRes, leadAccess, cycleOfferingIds] = await Promise.all([
    supabase
      .from("admissions_staff_memberships")
      .select(
        "user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner ( id, full_name, email, status )",
      )
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("role_code", ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "COUNSELLOR"]),
    isServiceRoleConfigured()
      ? loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
      : Promise.resolve(null),
    resolveOfferingIdsForCycle(supabase, institutionId, filters.cycleId),
  ]);
  const { data: staff, error: staffError } = staffRes;
  if (staffError) {
    logger.error("Admissions counsellor performance staff resolve failed", {
      code: staffError.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const counsellors = (staff ?? [])
    .map((row) => {
      const user = one(
        row.users as
          | { id: string; full_name: string; email: string; status: string }
          | { id: string; full_name: string; email: string; status: string }[]
          | null,
      );
      if (!user || user.status !== "ACTIVE") return null;
      return { id: user.id, name: user.full_name };
    })
    .filter((row): row is { id: string; name: string } => {
      if (!row) return false;
      if (personalScopedId) return row.id === personalScopedId;
      if (selectedCounsellorIds.length > 0) {
        return selectedCounsellorIds.includes(row.id);
      }
      return true;
    });

  if (counsellors.length === 0) {
    return {
      reportId: "COUNSELLOR",
      title: ADMISSIONS_REPORT_LABELS.COUNSELLOR,
      dateRangeLabel: dateRange.label,
      columns: [],
      rows: [],
      summary: [],
      appliedFilters: filters,
      truncated: false,
    };
  }
  const counsellorIds = counsellors.map((c) => c.id);
  const readClient = leadAccess?.supabase ?? supabase;
  const programmeFilterIds = resolveProgrammeFilterIds(filters);

  // Prefer single-pass PostgreSQL GROUP BY RPC when deployed (zero truncation, <100ms).
  if (leadAccess && !leadAccess.empty && typeof leadAccess.supabase.rpc === "function") {
    const { data: rpcRows, error: rpcError } = await leadAccess.supabase.rpc(
      "admissions_report_counsellor_agg",
      {
        p_institution_id: institutionId,
        p_counsellor_ids: counsellorIds,
        p_assigned_to_user_id: leadAccess.assignedToUserId ?? null,
        p_scope_ids: leadAccess.scopeIds,
        p_include_unscoped: leadAccess.includeUnscoped,
        p_from: dateRange.fromIso,
        p_to: dateRange.toIso,
        p_programme_ids: programmeFilterIds.length > 0 ? programmeFilterIds : null,
        p_source: filters.source ?? null,
        p_offering_ids: cycleOfferingIds !== null ? cycleOfferingIds : null,
      },
    );
    if (!rpcError && Array.isArray(rpcRows)) {
      const nameById = new Map(counsellors.map((c) => [c.id, c.name]));
      const rows: AdmissionsReportRow[] = (rpcRows as Array<Record<string, unknown>>).map((r) => {
        const cid = String(r.counsellorUserId ?? "");
        const assignedLeads = Number(r.assignedLeads ?? 0);
        const confirmed = Number(r.confirmedAdmissions ?? 0);
        return {
          counsellorUserId: cid,
          counsellor: nameById.get(cid) ?? "Unknown",
          assignedLeads,
          callsLogged: Number(r.callsLogged ?? 0),
          connectedCalls: Number(r.connectedCalls ?? 0),
          followUpsCompleted: Number(r.followUpsCompleted ?? 0),
          overdueFollowUps: Number(r.overdueFollowUps ?? 0),
          applications: Number(r.applications ?? 0),
          selected: Number(r.selected ?? 0),
          confirmedAdmissions: confirmed,
          conversionRate: toConversionPercent(confirmed, assignedLeads) ?? "—",
        };
      });
      const result: AdmissionsReportResult = {
        reportId: "COUNSELLOR",
        title: ADMISSIONS_REPORT_LABELS.COUNSELLOR,
        dateRangeLabel: dateRange.label,
        columns: [
          { key: "counsellor", label: "Counsellor" },
          { key: "assignedLeads", label: "Assigned Leads" },
          { key: "callsLogged", label: "Calls Logged" },
          { key: "connectedCalls", label: "Connected Calls" },
          { key: "followUpsCompleted", label: "Follow-ups Completed" },
          { key: "overdueFollowUps", label: "Overdue Follow-ups" },
          { key: "applications", label: "Applications" },
          { key: "selected", label: "Selected" },
          { key: "confirmedAdmissions", label: "Confirmed Admissions" },
          { key: "conversionRate", label: "Lead → Admission %" },
        ],
        rows,
        summary: [
          { label: "Counsellors", value: rows.length },
          {
            label: "Total assigned leads",
            value: rows.reduce((sum, r) => sum + (r.assignedLeads as number), 0),
          },
          {
            label: "Confirmed admissions",
            value: rows.reduce((sum, r) => sum + (r.confirmedAdmissions as number), 0),
          },
        ],
        appliedFilters: filters,
        truncated: false,
      };
      logSlowReport("COUNSELLOR", startedAt, rows.length);
      return writeCachedReport(cacheKey, result);
    }
    if (isStatementTimeoutError(rpcError)) {
      throwReportQueryError(rpcError, "COUNSELLOR", "agg_rpc");
    }
  }

  // Paginate through ALL matching rows — never silently truncate at 2,000 records.
  const [assignmentRows, currentOwnerLeads, followupRows, callRows] = await Promise.all([
    paginateAllRows<{ lead_id: string | null; new_owner_user_id: string | null }>(
      "COUNSELLOR",
      "assignments",
      (from, to) =>
        readClient
          .from("admission_lead_assignment_events")
          .select("lead_id, new_owner_user_id")
          .eq("institution_id", institutionId)
          .in("new_owner_user_id", counsellorIds)
          .in("event_type", ["LEAD_ASSIGNED", "LEAD_REASSIGNED", "ASSIGNMENT_ENGINE_APPLIED"])
          .gte("performed_at", dateRange.fromIso)
          .lte("performed_at", dateRange.toIso)
          .order("performed_at", { ascending: true })
          .range(from, to),
    ),
    leadAccess?.empty
      ? Promise.resolve([])
      : paginateAllRows<{
          id: string;
          assigned_to_user_id: string | null;
          converted_application_id: string | null;
          programme_id: string | null;
          source: string;
        }>("COUNSELLOR", "current_owner_leads", (from, to) => {
          let q = readClient
            .from("admission_leads")
            .select("id, assigned_to_user_id, converted_application_id, programme_id, source")
            .eq("institution_id", institutionId)
            .is("deleted_at", null)
            .in("assigned_to_user_id", counsellorIds)
            .gte("created_at", dateRange.fromIso)
            .lte("created_at", dateRange.toIso)
            .order("created_at", { ascending: true })
            .range(from, to);
          if (leadAccess) q = applyLeadReadAccess(q, leadAccess);
          q = applyIdFilter(q, "programme_id", programmeFilterIds);
          if (filters.source) q = q.eq("source", filters.source);
          if (cycleOfferingIds) {
            q =
              cycleOfferingIds.length === 0
                ? q.eq("id", "00000000-0000-0000-0000-000000000000")
                : q.in("admission_program_offering_id", cycleOfferingIds);
          }
          return q;
        }),
    paginateAllRows<{
      id: string;
      created_by: string | null;
      status: string;
      due_at: string | null;
    }>("COUNSELLOR", "followups", (from, to) =>
      readClient
        .from("admission_lead_followups")
        .select("id, created_by, status, due_at")
        .eq("institution_id", institutionId)
        .in("created_by", counsellorIds)
        .gte("created_at", dateRange.fromIso)
        .lte("created_at", dateRange.toIso)
        .order("created_at", { ascending: true })
        .range(from, to),
    ),
    paginateAllRows<{ id: string; staff_user_id: string | null; outcome: string }>(
      "COUNSELLOR",
      "calls",
      (from, to) =>
        readClient
          .from("admission_lead_calls")
          .select("id, staff_user_id, outcome")
          .eq("institution_id", institutionId)
          .in("staff_user_id", counsellorIds)
          .gte("called_at", dateRange.fromIso)
          .lte("called_at", dateRange.toIso)
          .order("called_at", { ascending: true })
          .range(from, to),
    ),
  ]);

  // Union assignment-event lead ids with current-owner created-in-range leads.
  const leadIdsByCounsellor = new Map<string, Set<string>>();
  for (const c of counsellorIds) leadIdsByCounsellor.set(c, new Set());
  for (const event of assignmentRows) {
    const owner = event.new_owner_user_id;
    const leadId = event.lead_id;
    if (!owner || !leadId) continue;
    leadIdsByCounsellor.get(owner)?.add(leadId);
  }
  const leadById = new Map<
    string,
    {
      id: string;
      assigned_to_user_id: string | null;
      converted_application_id: string | null;
      programme_id: string | null;
      source: string;
    }
  >();
  for (const lead of currentOwnerLeads) {
    const owner = lead.assigned_to_user_id;
    if (owner) leadIdsByCounsellor.get(owner)?.add(lead.id);
    leadById.set(lead.id, lead);
  }

  // Only fetch lead details for assignment-event leads not already loaded in currentOwnerLeads.
  const missingLeadIds = [
    ...new Set(
      [...leadIdsByCounsellor.values()]
        .flatMap((set) => [...set])
        .filter((id) => !leadById.has(id)),
    ),
  ];
  if (missingLeadIds.length > 0 && !leadAccess?.empty) {
    const extraLeads = await chunkInQuery<{
      id: string;
      assigned_to_user_id: string | null;
      converted_application_id: string | null;
      programme_id: string | null;
      source: string;
    }>(missingLeadIds, "COUNSELLOR", "lead_details", (chunk) => {
      let detailQuery = readClient
        .from("admission_leads")
        .select("id, assigned_to_user_id, converted_application_id, programme_id, source")
        .eq("institution_id", institutionId)
        .is("deleted_at", null)
        .in("id", chunk);
      if (leadAccess) detailQuery = applyLeadReadAccess(detailQuery, leadAccess);
      detailQuery = applyIdFilter(detailQuery, "programme_id", programmeFilterIds);
      if (filters.source) detailQuery = detailQuery.eq("source", filters.source);
      if (cycleOfferingIds) {
        detailQuery =
          cycleOfferingIds.length === 0
            ? detailQuery.eq("id", "00000000-0000-0000-0000-000000000000")
            : detailQuery.in("admission_program_offering_id", cycleOfferingIds);
      }
      return detailQuery;
    });
    for (const row of extraLeads) {
      leadById.set(row.id, row);
    }
  }

  const applicationIds = [...leadById.values()]
    .map((row) => row.converted_application_id)
    .filter((id): id is string => Boolean(id));

  let selectedAppIds = new Set<string>();
  let confirmedAppIds = new Set<string>();
  if (applicationIds.length > 0) {
    const [selections, confirmations] = await Promise.all([
      chunkInQuery<{ application_id: string }>(
        applicationIds,
        "COUNSELLOR",
        "selections",
        (chunk) =>
          readClient
            .from("admission_selection_decisions")
            .select("application_id")
            .eq("institution_id", institutionId)
            .eq("decision", "SELECTED")
            .in("application_id", chunk),
      ),
      chunkInQuery<{ application_id: string }>(
        applicationIds,
        "COUNSELLOR",
        "confirmations",
        (chunk) =>
          readClient
            .from("admission_confirmations")
            .select("application_id")
            .eq("institution_id", institutionId)
            .eq("status", "CONFIRMED")
            .in("application_id", chunk),
      ),
    ]);
    selectedAppIds = new Set(selections.map((r) => r.application_id));
    confirmedAppIds = new Set(confirmations.map((r) => r.application_id));
  }

  const rows: AdmissionsReportRow[] = counsellors.map((counsellor) => {
    const myLeadIds = [...(leadIdsByCounsellor.get(counsellor.id) ?? [])].filter((id) =>
      leadById.has(id),
    );
    const myLeads = myLeadIds.map((id) => leadById.get(id)!);
    const myAppIds = myLeads
      .map((l) => l.converted_application_id)
      .filter((id): id is string => Boolean(id));
    const applications = myAppIds.length;
    const selected = myAppIds.filter((id) => selectedAppIds.has(id)).length;
    const confirmed = myAppIds.filter((id) => confirmedAppIds.has(id)).length;
    const myFollowups = (followupRows ?? []).filter((f) => f.created_by === counsellor.id);
    const followUpsCompleted = myFollowups.filter((f) => f.status === "COMPLETED").length;
    const overdueFollowUps = myFollowups.filter(
      (f) =>
        f.status === "OPEN" &&
        typeof f.due_at === "string" &&
        f.due_at < nowIso,
    ).length;
    const myCalls = (callRows ?? []).filter((c) => c.staff_user_id === counsellor.id);
    const connectedCalls = myCalls.filter((c) => isSuccessfulCallOutcome(c.outcome as string));
    return {
      counsellorUserId: counsellor.id,
      counsellor: counsellor.name,
      assignedLeads: myLeads.length,
      callsLogged: myCalls.length,
      connectedCalls: connectedCalls.length,
      followUpsCompleted,
      overdueFollowUps,
      applications,
      selected,
      confirmedAdmissions: confirmed,
      conversionRate: toConversionPercent(confirmed, myLeads.length) ?? "—",
    };
  });

  const result: AdmissionsReportResult = {
    reportId: "COUNSELLOR",
    title: ADMISSIONS_REPORT_LABELS.COUNSELLOR,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "counsellor", label: "Counsellor" },
      { key: "assignedLeads", label: "Assigned Leads" },
      { key: "callsLogged", label: "Calls Logged" },
      { key: "connectedCalls", label: "Connected Calls" },
      { key: "followUpsCompleted", label: "Follow-ups Completed" },
      { key: "overdueFollowUps", label: "Overdue Follow-ups" },
      { key: "applications", label: "Applications" },
      { key: "selected", label: "Selected" },
      { key: "confirmedAdmissions", label: "Confirmed Admissions" },
      { key: "conversionRate", label: "Lead → Admission %" },
    ],
    rows,
    summary: [
      { label: "Counsellors", value: rows.length },
      {
        label: "Total assigned leads",
        value: rows.reduce((sum, r) => sum + (r.assignedLeads as number), 0),
      },
      {
        label: "Confirmed admissions",
        value: rows.reduce((sum, r) => sum + (r.confirmedAdmissions as number), 0),
      },
    ],
    appliedFilters: filters,
    truncated: false,
  };
  logSlowReport("COUNSELLOR", startedAt, rows.length);
  return writeCachedReport(cacheKey, result);
}

// ---------------------------------------------------------------------------
// 3. Primary Lead Source Performance
// ---------------------------------------------------------------------------

export async function getSourcePerformanceReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const cacheKey = reportCacheKey("SOURCE", ctx, filters);
  const cached = readCachedReport(cacheKey);
  if (cached) return cached;

  const startedAt = Date.now();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const [leadAccess, cycleOfferingIds] = await Promise.all([
    isServiceRoleConfigured()
      ? loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
      : Promise.resolve(null),
    resolveOfferingIdsForCycle(supabase, institutionId, filters.cycleId),
  ]);
  const readClient = leadAccess?.supabase ?? supabase;

  // Primary-source leads: primary_source_id → catalogue code, else legacy source.
  // Page through all matching leads using scoped service read so KPI totals are accurate and fast.
  type LeadAggRow = {
    id: string;
    source: string | null;
    primary_source_id: string | null;
    closing_source_id: string | null;
    status: string;
    converted_application_id: string | null;
  };
  const pageSize = REPORT_PAGE_CHUNK;
  const programmeFilterIds = resolveProgrammeFilterIds(filters);

  // Prefer single-pass PostgreSQL GROUP BY RPC when deployed (zero truncation, <100ms).
  if (leadAccess && !leadAccess.empty && typeof leadAccess.supabase.rpc === "function") {
    const { data: rpcRows, error: rpcError } = await leadAccess.supabase.rpc(
      "admissions_report_source_agg",
      {
        p_institution_id: institutionId,
        p_assigned_to_user_id: leadAccess.assignedToUserId ?? null,
        p_scope_ids: leadAccess.scopeIds,
        p_include_unscoped: leadAccess.includeUnscoped,
        p_from: dateRange.fromIso,
        p_to: dateRange.toIso,
        p_programme_ids: programmeFilterIds.length > 0 ? programmeFilterIds : null,
        p_source: filters.source ?? null,
        p_offering_ids: cycleOfferingIds !== null ? cycleOfferingIds : null,
      },
    );
    if (!rpcError && Array.isArray(rpcRows)) {
      const rows: AdmissionsReportRow[] = (rpcRows as Array<Record<string, unknown>>).map((r) => {
        const leads = Number(r.leads ?? 0);
        const applications = Number(r.applications ?? 0);
        const confirmed = Number(r.confirmedAdmissions ?? 0);
        const category = typeof r.category === "string" ? r.category : null;
        return {
          source: String(r.source ?? "OTHER"),
          label: String(r.label ?? r.source ?? "OTHER"),
          category,
          kind: category === "VENDOR" || category === "PARTNER" ? "VENDOR" : "INTEGRATION",
          leads,
          touchpoints: Number(r.touchpoints ?? 0),
          vendorSubmissions: Number(r.vendorSubmissions ?? 0),
          duplicates: Number(r.duplicates ?? 0),
          closingSourceConversions: Number(r.closingSourceConversions ?? 0),
          applications,
          selected: Number(r.selected ?? 0),
          confirmedAdmissions: confirmed,
          leadToApplication: toConversionPercent(applications, leads) ?? "—",
          leadToAdmission: toConversionPercent(confirmed, leads) ?? "—",
        };
      });
      const result: AdmissionsReportResult = {
        reportId: "SOURCE",
        title: ADMISSIONS_REPORT_LABELS.SOURCE,
        dateRangeLabel: dateRange.label,
        columns: [
          { key: "source", label: "Primary Source" },
          { key: "leads", label: "Primary Source Leads" },
          { key: "touchpoints", label: "Source Touchpoints" },
          { key: "vendorSubmissions", label: "Vendor Submissions" },
          { key: "duplicates", label: "Existing/Duplicate Leads" },
          { key: "closingSourceConversions", label: "Closing Source Conversions" },
          { key: "applications", label: "Applications" },
          { key: "selected", label: "Selected" },
          { key: "confirmedAdmissions", label: "Confirmed Admissions" },
          { key: "leadToApplication", label: "Lead → Application %" },
          { key: "leadToAdmission", label: "Lead → Admission %" },
        ],
        rows,
        summary: [
          { label: "Sources", value: rows.length },
          { label: "Unique new leads", value: rows.reduce((sum, r) => sum + (r.leads as number), 0) },
          {
            label: "Source touchpoints",
            value: rows.reduce((sum, r) => sum + (r.touchpoints as number), 0),
          },
          {
            label: "Confirmed admissions",
            value: rows.reduce((sum, r) => sum + (r.confirmedAdmissions as number), 0),
          },
        ],
        appliedFilters: filters,
        truncated: false,
      };
      logSlowReport("SOURCE", startedAt, rows.length);
      return writeCachedReport(cacheKey, result);
    }
    if (isStatementTimeoutError(rpcError)) {
      throwReportQueryError(rpcError, "SOURCE", "agg_rpc");
    }
  }

  const leadRows: LeadAggRow[] = leadAccess?.empty
    ? []
    : await paginateAllRows<LeadAggRow>("SOURCE", "leads", (from, to) => {
        let query = readClient
          .from("admission_leads")
          .select(
            "id, source, primary_source_id, closing_source_id, status, converted_application_id, programme_id",
          )
          .eq("institution_id", institutionId)
          .is("deleted_at", null)
          .gte("created_at", dateRange.fromIso)
          .lte("created_at", dateRange.toIso)
          .order("created_at", { ascending: true })
          .range(from, to);
        if (leadAccess) query = applyLeadReadAccess(query, leadAccess);
        query = applyIdFilter(query, "programme_id", programmeFilterIds);
        if (filters.source) query = query.eq("source", filters.source);
        if (cycleOfferingIds) {
          query =
            cycleOfferingIds.length === 0
              ? query.eq("id", "00000000-0000-0000-0000-000000000000")
              : query.in("admission_program_offering_id", cycleOfferingIds);
        }
        return query;
      });

  const sourceIds = [
    ...new Set(
      leadRows
        .flatMap((r) => [r.primary_source_id, r.closing_source_id])
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const sourceCodeById = new Map<string, string>();
  const sourceNameByCode = new Map<string, string>();
  const sourceCategoryByCode = new Map<string, string>();
  if (sourceIds.length > 0) {
    const { data: sources } = await supabase
      .from("admission_lead_sources")
      .select("id, code, name, category")
      .eq("institution_id", institutionId)
      .in("id", sourceIds);
    for (const row of sources ?? []) {
      const code = row.code as string;
      sourceCodeById.set(row.id as string, code);
      const name = typeof row.name === "string" ? row.name.trim() : "";
      if (name) sourceNameByCode.set(code, name);
      const category = typeof row.category === "string" ? row.category.trim().toUpperCase() : "";
      if (category) sourceCategoryByCode.set(code, category);
    }
  }

  const primaryKey = (row: LeadAggRow) => {
    if (row.primary_source_id && sourceCodeById.has(row.primary_source_id)) {
      return sourceCodeById.get(row.primary_source_id)!;
    }
    return (row.source as string) || "OTHER";
  };

  const bySource = new Map<
    string,
    {
      leads: number;
      applications: number;
      applicationIds: string[];
      closingConversions: number;
    }
  >();
  for (const row of leadRows) {
    const source = primaryKey(row);
    const bucket =
      bySource.get(source) ?? {
        leads: 0,
        applications: 0,
        applicationIds: [] as string[],
        closingConversions: 0,
      };
    bucket.leads += 1;
    if (row.converted_application_id) {
      bucket.applications += 1;
      bucket.applicationIds.push(row.converted_application_id);
    }
    if (row.status === "CONVERTED" && row.closing_source_id) {
      const closingCode = sourceCodeById.get(row.closing_source_id);
      if (closingCode === source) bucket.closingConversions += 1;
    }
    bySource.set(source, bucket);
  }

  // Touchpoints: attribution events in range (multi-touch), paged without nested RLS join.
  const touchpointsBySource = new Map<string, number>();
  const vendorTouchpointsBySource = new Map<string, number>();
  const { data: allSources } = await readClient
    .from("admission_lead_sources")
    .select("id, code, name, category")
    .eq("institution_id", institutionId);
  for (const row of allSources ?? []) {
    const code = row.code as string;
    sourceCodeById.set(row.id as string, code);
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (name) sourceNameByCode.set(code, name);
    const category = typeof row.category === "string" ? row.category.trim().toUpperCase() : "";
    if (category) sourceCategoryByCode.set(code, category);
  }
  for (let from = 0; ; from += pageSize) {
    const { data: attrs, error: attrError } = await readClient
      .from("admission_lead_source_attributions")
      .select("source_id, origin")
      .eq("institution_id", institutionId)
      .gte("last_seen_at", dateRange.fromIso)
      .lte("last_seen_at", dateRange.toIso)
      .order("last_seen_at", { ascending: true })
      .range(from, from + pageSize - 1);
    if (attrError) break;
    const page = attrs ?? [];
    for (const row of page) {
      const sid = row.source_id as string | null;
      const code = (sid ? sourceCodeById.get(sid) : null) || "OTHER";
      const category = sourceCategoryByCode.get(code) ?? "";
      touchpointsBySource.set(code, (touchpointsBySource.get(code) ?? 0) + 1);
      if (category === "VENDOR" || category === "PARTNER") {
        vendorTouchpointsBySource.set(code, (vendorTouchpointsBySource.get(code) ?? 0) + 1);
      }
    }
    if (page.length < pageSize) break;
  }

  const allAppIds = [...bySource.values()].flatMap((b) => b.applicationIds);
  const selectedAppIds = new Set<string>();
  const confirmedAppIds = new Set<string>();
  for (let i = 0; i < allAppIds.length; i += REPORT_IN_CHUNK) {
    const chunk = allAppIds.slice(i, i + REPORT_IN_CHUNK);
    const [
      { data: selections, error: selectionError },
      { data: confirmations, error: confirmationError },
    ] = await Promise.all([
      readClient
        .from("admission_selection_decisions")
        .select("application_id")
        .eq("institution_id", institutionId)
        .eq("decision", "SELECTED")
        .in("application_id", chunk),
      readClient
        .from("admission_confirmations")
        .select("application_id")
        .eq("institution_id", institutionId)
        .eq("status", "CONFIRMED")
        .in("application_id", chunk),
    ]);
    if (selectionError || confirmationError) {
      throwReportQueryError(selectionError ?? confirmationError, "SOURCE", "downstream");
    }
    for (const r of selections ?? []) selectedAppIds.add(r.application_id as string);
    for (const r of confirmations ?? []) confirmedAppIds.add(r.application_id as string);
  }

  // Durable import duplicates (batch-level), paged for accuracy.
  const duplicatesBySource = new Map<string, number>();
  for (let from = 0; ; from += pageSize) {
    const { data: importBatches } = await supabase
      .from("admission_lead_import_batches")
      .select("duplicate_rows, fixed_source, uploaded_at")
      .eq("institution_id", institutionId)
      .gte("uploaded_at", dateRange.fromIso)
      .lte("uploaded_at", dateRange.toIso)
      .order("uploaded_at", { ascending: true })
      .range(from, from + pageSize - 1);
    const page = importBatches ?? [];
    for (const batch of page) {
      const source = ((batch.fixed_source as string | null) ?? "OTHER") || "OTHER";
      duplicatesBySource.set(
        source,
        (duplicatesBySource.get(source) ?? 0) + ((batch.duplicate_rows as number) ?? 0),
      );
    }
    if (page.length < pageSize) break;
  }

  // Also count Duplicate Inbox rows as existing/duplicate matched leads.
  for (let from = 0; ; from += pageSize) {
    const { data: dupInbox } = await supabase
      .from("admission_lead_duplicate_submissions")
      .select("source_code")
      .eq("institution_id", institutionId)
      .gte("created_at", dateRange.fromIso)
      .lte("created_at", dateRange.toIso)
      .order("created_at", { ascending: true })
      .range(from, from + pageSize - 1);
    const page = dupInbox ?? [];
    for (const row of page) {
      const source = ((row.source_code as string | null) ?? "OTHER") || "OTHER";
      duplicatesBySource.set(source, (duplicatesBySource.get(source) ?? 0) + 1);
    }
    if (page.length < pageSize) break;
  }

  const sourceKeys = new Set([
    ...bySource.keys(),
    ...touchpointsBySource.keys(),
    ...duplicatesBySource.keys(),
  ]);

  const rows: AdmissionsReportRow[] = [...sourceKeys]
    .map((source) => {
      const stats = bySource.get(source) ?? {
        leads: 0,
        applications: 0,
        applicationIds: [] as string[],
        closingConversions: 0,
      };
      const selected = stats.applicationIds.filter((id) => selectedAppIds.has(id)).length;
      const confirmed = stats.applicationIds.filter((id) => confirmedAppIds.has(id)).length;
      const label = sourceNameByCode.get(source) ?? source;
      const category = sourceCategoryByCode.get(source) ?? null;
      return {
        source,
        label,
        category,
        kind:
          category === "VENDOR" || category === "PARTNER" ? "VENDOR" : "INTEGRATION",
        leads: stats.leads,
        touchpoints: touchpointsBySource.get(source) ?? 0,
        vendorSubmissions: vendorTouchpointsBySource.get(source) ?? 0,
        duplicates: duplicatesBySource.get(source) ?? 0,
        closingSourceConversions: stats.closingConversions,
        applications: stats.applications,
        selected,
        confirmedAdmissions: confirmed,
        leadToApplication: toConversionPercent(stats.applications, stats.leads) ?? "—",
        leadToAdmission: toConversionPercent(confirmed, stats.leads) ?? "—",
      };
    })
    .sort((a, b) => (b.leads as number) - (a.leads as number));

  const result: AdmissionsReportResult = {
    reportId: "SOURCE",
    title: ADMISSIONS_REPORT_LABELS.SOURCE,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "source", label: "Primary Source" },
      { key: "leads", label: "Primary Source Leads" },
      { key: "touchpoints", label: "Source Touchpoints" },
      { key: "vendorSubmissions", label: "Vendor Submissions" },
      { key: "duplicates", label: "Existing/Duplicate Leads" },
      { key: "closingSourceConversions", label: "Closing Source Conversions" },
      { key: "applications", label: "Applications" },
      { key: "selected", label: "Selected" },
      { key: "confirmedAdmissions", label: "Confirmed Admissions" },
      { key: "leadToApplication", label: "Lead → Application %" },
      { key: "leadToAdmission", label: "Lead → Admission %" },
    ],
    rows,
    summary: [
      { label: "Sources", value: rows.length },
      { label: "Unique new leads", value: rows.reduce((sum, r) => sum + (r.leads as number), 0) },
      {
        label: "Source touchpoints",
        value: rows.reduce((sum, r) => sum + (r.touchpoints as number), 0),
      },
      {
        label: "Confirmed admissions",
        value: rows.reduce((sum, r) => sum + (r.confirmedAdmissions as number), 0),
      },
    ],
    appliedFilters: filters,
    // Aggregates page through all rows; detail export remains separately capped.
    truncated: false,
  };
  logSlowReport("SOURCE", startedAt, rows.length);
  return writeCachedReport(cacheKey, result);
}

// ---------------------------------------------------------------------------
// 4. Programme Performance
// ---------------------------------------------------------------------------

export async function getProgrammePerformanceReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const cacheKey = reportCacheKey("PROGRAMME", ctx, filters);
  const cached = readCachedReport(cacheKey);
  if (cached) return cached;

  const startedAt = Date.now();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const leadAccess = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
    : null;
  const readClient = leadAccess?.supabase ?? supabase;

  type ProgrammeLeadRow = {
    id: string;
    programme_id: string | null;
    converted_application_id: string | null;
  };
  const [cycleOfferingIds, programmesRes] = await Promise.all([
    resolveOfferingIdsForCycle(supabase, institutionId, filters.cycleId),
    readClient
      .from("programmes")
      .select("id, code, name")
      .eq("institution_id", institutionId),
  ]);
  const programmeLabelById = new Map<string, string>();
  for (const p of (programmesRes.data ?? []) as Array<{ id: string; code: string; name: string }>) {
    programmeLabelById.set(p.id, `${p.code} · ${p.name}`);
  }

  const programmeFilterIds = resolveProgrammeFilterIds(filters);

  // Prefer single-pass PostgreSQL GROUP BY RPC when deployed (zero truncation, <100ms).
  if (leadAccess && !leadAccess.empty && typeof leadAccess.supabase.rpc === "function") {
    const { data: rpcRows, error: rpcError } = await leadAccess.supabase.rpc(
      "admissions_report_programme_agg",
      {
        p_institution_id: institutionId,
        p_assigned_to_user_id: leadAccess.assignedToUserId ?? null,
        p_scope_ids: leadAccess.scopeIds,
        p_include_unscoped: leadAccess.includeUnscoped,
        p_from: dateRange.fromIso,
        p_to: dateRange.toIso,
        p_programme_ids: programmeFilterIds.length > 0 ? programmeFilterIds : null,
        p_source: filters.source ?? null,
        p_offering_id: filters.offeringId ?? null,
        p_offering_ids: cycleOfferingIds !== null && !filters.offeringId ? cycleOfferingIds : null,
      },
    );
    if (!rpcError && Array.isArray(rpcRows)) {
      const rows: AdmissionsReportRow[] = (rpcRows as Array<Record<string, unknown>>).map((r) => {
        const leads = Number(r.leads ?? 0);
        const confirmed = Number(r.confirmed ?? 0);
        return {
          programmeId: String(r.programmeId ?? ""),
          programme: String(r.label ?? "Unknown"),
          leads,
          applications: Number(r.applications ?? 0),
          eligible: Number(r.eligible ?? 0),
          interviewed: Number(r.interviewed ?? 0),
          selected: Number(r.selected ?? 0),
          offers: Number(r.offers ?? 0),
          confirmed,
          conversionRate: toConversionPercent(confirmed, leads) ?? "—",
        };
      });
      const result: AdmissionsReportResult = {
        reportId: "PROGRAMME",
        title: ADMISSIONS_REPORT_LABELS.PROGRAMME,
        dateRangeLabel: dateRange.label,
        columns: [
          { key: "programme", label: "Programme / Offering" },
          { key: "leads", label: "Leads" },
          { key: "applications", label: "Applications" },
          { key: "eligible", label: "Eligible" },
          { key: "interviewed", label: "Interviewed" },
          { key: "selected", label: "Selected" },
          { key: "offers", label: "Offers" },
          { key: "confirmed", label: "Confirmed" },
          { key: "conversionRate", label: "Lead → Admission %" },
        ],
        rows,
        summary: [
          { label: "Programmes", value: rows.length },
          { label: "Total leads", value: rows.reduce((sum, r) => sum + (r.leads as number), 0) },
          { label: "Confirmed", value: rows.reduce((sum, r) => sum + (r.confirmed as number), 0) },
        ],
        appliedFilters: filters,
        truncated: false,
      };
      logSlowReport("PROGRAMME", startedAt, rows.length);
      return writeCachedReport(cacheKey, result);
    }
    if (isStatementTimeoutError(rpcError)) {
      throwReportQueryError(rpcError, "PROGRAMME", "agg_rpc");
    }
  }

  const leadData: ProgrammeLeadRow[] = leadAccess?.empty
    ? []
    : await paginateAllRows<ProgrammeLeadRow>("PROGRAMME", "leads", (from, to) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- avoids TS2589 deep PostgREST builder instantiation
        let leadsQuery: any = readClient
          .from("admission_leads")
          .select("id, programme_id, converted_application_id")
          .eq("institution_id", institutionId)
          .is("deleted_at", null)
          .gte("created_at", dateRange.fromIso)
          .lte("created_at", dateRange.toIso)
          .not("programme_id", "is", null)
          .order("created_at", { ascending: true })
          .range(from, to);
        if (leadAccess) leadsQuery = applyLeadReadAccess(leadsQuery, leadAccess);
        if (programmeFilterIds.length === 1) {
          leadsQuery = leadsQuery.eq("programme_id", programmeFilterIds[0]);
        } else if (programmeFilterIds.length > 1) {
          leadsQuery = leadsQuery.in("programme_id", programmeFilterIds);
        }
        if (filters.source) leadsQuery = leadsQuery.eq("source", filters.source);
        if (filters.offeringId) {
          leadsQuery = leadsQuery.eq("admission_program_offering_id", filters.offeringId);
        }
        if (cycleOfferingIds && !filters.offeringId) {
          leadsQuery =
            cycleOfferingIds.length === 0
              ? leadsQuery.eq("id", "00000000-0000-0000-0000-000000000000")
              : leadsQuery.in("admission_program_offering_id", cycleOfferingIds);
        }
        return leadsQuery;
      });

  type ProgrammeBucket = {
    programmeId: string;
    label: string;
    leads: number;
    applicationIds: string[];
  };
  const byProgramme = new Map<string, ProgrammeBucket>();
  for (const row of leadData) {
    const key = row.programme_id as string;
    const bucket =
      byProgramme.get(key) ??
      {
        programmeId: key,
        label: programmeLabelById.get(key) ?? "Unknown",
        leads: 0,
        applicationIds: [] as string[],
      };
    bucket.leads += 1;
    if (row.converted_application_id) {
      bucket.applicationIds.push(row.converted_application_id as string);
    }
    byProgramme.set(key, bucket);
  }

  const allAppIds = [...byProgramme.values()].flatMap((b) => b.applicationIds);
  let eligibleIds = new Set<string>();
  let interviewedIds = new Set<string>();
  let selectedIds = new Set<string>();
  let offerIds = new Set<string>();
  let confirmedIds = new Set<string>();

  if (allAppIds.length > 0) {
    const [eligible, interviewed, selected, offers, confirmed] = await Promise.all([
      chunkInQuery<{ application_id: string }>(allAppIds, "PROGRAMME", "eligible", (chunk) =>
        readClient
          .from("admission_eligibility_reviews")
          .select("application_id")
          .eq("institution_id", institutionId)
          .in("status", ["ELIGIBLE", "CONDITIONALLY_ELIGIBLE"])
          .in("application_id", chunk),
      ),
      chunkInQuery<{ application_id: string }>(allAppIds, "PROGRAMME", "interviews", (chunk) =>
        readClient
          .from("admission_interviews")
          .select("application_id")
          .eq("institution_id", institutionId)
          .eq("status", "COMPLETED")
          .in("application_id", chunk),
      ),
      chunkInQuery<{ application_id: string }>(allAppIds, "PROGRAMME", "selections", (chunk) =>
        readClient
          .from("admission_selection_decisions")
          .select("application_id")
          .eq("institution_id", institutionId)
          .eq("decision", "SELECTED")
          .in("application_id", chunk),
      ),
      chunkInQuery<{ application_id: string }>(allAppIds, "PROGRAMME", "offers", (chunk) =>
        readClient
          .from("admission_offers")
          .select("application_id")
          .eq("institution_id", institutionId)
          .in("status", ["ISSUED", "ACCEPTED", "DECLINED", "EXPIRED", "WITHDRAWN"])
          .in("application_id", chunk),
      ),
      chunkInQuery<{ application_id: string }>(allAppIds, "PROGRAMME", "confirmations", (chunk) =>
        readClient
          .from("admission_confirmations")
          .select("application_id")
          .eq("institution_id", institutionId)
          .eq("status", "CONFIRMED")
          .in("application_id", chunk),
      ),
    ]);
    eligibleIds = new Set(eligible.map((r) => r.application_id));
    interviewedIds = new Set(interviewed.map((r) => r.application_id));
    selectedIds = new Set(selected.map((r) => r.application_id));
    offerIds = new Set(offers.map((r) => r.application_id));
    confirmedIds = new Set(confirmed.map((r) => r.application_id));
  }

  const rows: AdmissionsReportRow[] = [...byProgramme.values()]
    .sort((a, b) => b.leads - a.leads)
    .map((stats) => {
      const applications = stats.applicationIds.length;
      const eligible = stats.applicationIds.filter((id) => eligibleIds.has(id)).length;
      const interviewed = stats.applicationIds.filter((id) => interviewedIds.has(id)).length;
      const selected = stats.applicationIds.filter((id) => selectedIds.has(id)).length;
      const offers = stats.applicationIds.filter((id) => offerIds.has(id)).length;
      const confirmed = stats.applicationIds.filter((id) => confirmedIds.has(id)).length;
      return {
        programmeId: stats.programmeId,
        programme: stats.label,
        leads: stats.leads,
        applications,
        eligible,
        interviewed,
        selected,
        offers,
        confirmed,
        conversionRate: toConversionPercent(confirmed, stats.leads) ?? "—",
      };
    });

  const result: AdmissionsReportResult = {
    reportId: "PROGRAMME",
    title: ADMISSIONS_REPORT_LABELS.PROGRAMME,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "programme", label: "Programme / Offering" },
      { key: "leads", label: "Leads" },
      { key: "applications", label: "Applications" },
      { key: "eligible", label: "Eligible" },
      { key: "interviewed", label: "Interviewed" },
      { key: "selected", label: "Selected" },
      { key: "offers", label: "Offers" },
      { key: "confirmed", label: "Confirmed" },
      { key: "conversionRate", label: "Lead → Admission %" },
    ],
    rows,
    summary: [
      { label: "Programmes", value: rows.length },
      { label: "Total leads", value: rows.reduce((sum, r) => sum + (r.leads as number), 0) },
      { label: "Confirmed", value: rows.reduce((sum, r) => sum + (r.confirmed as number), 0) },
    ],
    appliedFilters: filters,
    // Aggregates page through all matching leads (deleted excluded).
    truncated: false,
  };
  logSlowReport("PROGRAMME", startedAt, rows.length);
  return writeCachedReport(cacheKey, result);
}

// ---------------------------------------------------------------------------
// 5. Lead Report
// ---------------------------------------------------------------------------

const LEAD_REPORT_FLAT_SELECT = `
  id, lead_number, first_name, middle_name, last_name, mobile, email, source, status,
  created_at, next_follow_up_at, assigned_to_user_id, created_by,
  programme_id, admission_program_offering_id,
  primary_source_id, external_provider, external_form_or_campaign
`;

export async function getLeadReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const cacheKey = reportCacheKey("LEAD", ctx, filters);
  const cached = readCachedReport(cacheKey);
  if (cached) return cached;

  const startedAt = Date.now();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const leadAccess = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
    : null;
  const readClient = leadAccess?.supabase ?? supabase;

  if (leadAccess?.empty) {
    return {
      reportId: "LEAD",
      title: ADMISSIONS_REPORT_LABELS.LEAD,
      dateRangeLabel: dateRange.label,
      columns: [],
      rows: [],
      summary: [{ label: "Total leads", value: 0 }],
      appliedFilters: filters,
      truncated: false,
    };
  }

  // Flat select without nested PostgREST embeds avoids multi-second RLS join 57014 timeouts.
  let query = readClient
    .from("admission_leads")
    .select(LEAD_REPORT_FLAT_SELECT, { count: "exact" })
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (leadAccess) query = applyLeadReadAccess(query, leadAccess);
  if (scopedCounsellorId) query = query.eq("assigned_to_user_id", scopedCounsellorId);
  query = applyIdFilter(query, "programme_id", resolveProgrammeFilterIds(filters));
  if (filters.offeringId) query = query.eq("admission_program_offering_id", filters.offeringId);
  if (filters.source) query = query.eq("source", filters.source);
  if (filters.leadStatus) query = query.eq("status", filters.leadStatus);
  if (filters.assignedState === "ASSIGNED") query = query.not("assigned_to_user_id", "is", null);
  if (filters.assignedState === "UNASSIGNED") {
    if (!ctx.canViewUnassignedLeads) {
      // Managers/counsellors must not export or enumerate unassigned leads.
      query = query.eq("id", "00000000-0000-0000-0000-000000000000");
    } else {
      query = query.is("assigned_to_user_id", null);
    }
  } else if (!ctx.canViewUnassignedLeads && !scopedCounsellorId) {
    query = query.not("assigned_to_user_id", "is", null);
  }
  const cycleOfferingIds = await resolveOfferingIdsForCycle(
    supabase,
    institutionId,
    filters.cycleId,
  );
  if (cycleOfferingIds) {
    query =
      cycleOfferingIds.length === 0
        ? query.eq("id", "00000000-0000-0000-0000-000000000000")
        : query.in("admission_program_offering_id", cycleOfferingIds);
  }

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "LEAD", "rows");

  const leadRows = (data ?? []) as Array<Record<string, unknown>>;
  const { buildLeadContributionAttribution } = await import(
    "@/lib/admissions/lead-contribution-attribution"
  );
  const { admissionLeadSourceLabel } = await import("@/types/admissions");

  const programmeIds = [...new Set(leadRows.map((r) => r.programme_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const offeringIds = [...new Set(leadRows.map((r) => r.admission_program_offering_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const userIds = [...new Set(leadRows.flatMap((r) => [r.assigned_to_user_id, r.created_by]).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const sourceIds = [...new Set(leadRows.map((r) => r.primary_source_id).filter((id): id is string => typeof id === "string" && id.length > 0))];
  const reportLeadIds = leadRows.filter((row) => !(row.created_by as string | null)).map((row) => row.id as string);

  const [programmesRes, offeringsRes, usersRes, sourcesRes, attrs] = await Promise.all([
    programmeIds.length > 0
      ? readClient.from("programmes").select("id, code, name").eq("institution_id", institutionId).in("id", programmeIds)
      : Promise.resolve({ data: [] }),
    offeringIds.length > 0
      ? readClient
          .from("admission_program_offerings")
          .select("id, admission_intakes ( code, name )")
          .eq("institution_id", institutionId)
          .in("id", offeringIds)
      : Promise.resolve({ data: [] }),
    userIds.length > 0
      ? chunkInQuery<{ id: string; full_name: string }>(userIds, "LEAD", "users", (chunk) =>
          readClient.from("users").select("id, full_name").in("id", chunk),
        )
      : Promise.resolve([]),
    sourceIds.length > 0
      ? readClient
          .from("admission_lead_sources")
          .select("id, code, name, category")
          .eq("institution_id", institutionId)
          .in("id", sourceIds)
      : Promise.resolve({ data: [] }),
    reportLeadIds.length > 0
      ? chunkInQuery<{ lead_id: string; import_batch_id: string | null; is_primary: boolean }>(
          reportLeadIds,
          "LEAD",
          "attributions",
          (chunk) =>
            readClient
              .from("admission_lead_source_attributions")
              .select("lead_id, import_batch_id, is_primary")
              .eq("institution_id", institutionId)
              .in("lead_id", chunk)
              .not("import_batch_id", "is", null),
        )
      : Promise.resolve([]),
  ]);

  const programmeById = new Map<string, { code: string; name: string }>();
  for (const p of (programmesRes.data ?? []) as Array<{ id: string; code: string; name: string }>) {
    programmeById.set(p.id, { code: p.code, name: p.name });
  }
  const intakeByOfferingId = new Map<string, { code: string; name: string }>();
  for (const o of (offeringsRes.data ?? []) as Array<{
    id: string;
    admission_intakes: { code: string; name: string } | { code: string; name: string }[] | null;
  }>) {
    const intake = one(o.admission_intakes);
    if (intake) intakeByOfferingId.set(o.id, intake);
  }
  const userNameById = new Map<string, string>();
  for (const u of usersRes) {
    if (u.full_name) userNameById.set(u.id, u.full_name);
  }
  const sourceById = new Map<string, { code: string; name: string; category: string }>();
  for (const s of (sourcesRes.data ?? []) as Array<{ id: string; code: string; name: string; category: string }>) {
    sourceById.set(s.id, { code: s.code, name: s.name, category: s.category });
  }

  const importBatchByLead = new Map<string, string>();
  const uploaderByBatch = new Map<string, string>();
  for (const attr of attrs) {
    if (!attr.import_batch_id) continue;
    if (!importBatchByLead.has(attr.lead_id) || attr.is_primary) {
      importBatchByLead.set(attr.lead_id, attr.import_batch_id);
    }
  }
  const batchIds = [...new Set(importBatchByLead.values())];
  if (batchIds.length > 0) {
    const batches = await chunkInQuery<{
      id: string;
      uploaded_by: string | null;
      users: { full_name: string } | { full_name: string }[] | null;
    }>(batchIds, "LEAD", "import_batches", (chunk) =>
      readClient
        .from("admission_lead_import_batches")
        .select("id, uploaded_by, users!admission_lead_import_batches_uploaded_by_fkey ( full_name )")
        .eq("institution_id", institutionId)
        .in("id", chunk),
    );
    for (const batch of batches) {
      const user = one(batch.users);
      if (user?.full_name) uploaderByBatch.set(batch.id, user.full_name);
    }
  }

  const rows: AdmissionsReportRow[] = leadRows.map((row) => {
    const programme =
      typeof row.programme_id === "string" ? programmeById.get(row.programme_id) ?? null : null;
    const intake =
      typeof row.admission_program_offering_id === "string"
        ? intakeByOfferingId.get(row.admission_program_offering_id) ?? null
        : null;
    const assigneeName =
      typeof row.assigned_to_user_id === "string"
        ? userNameById.get(row.assigned_to_user_id) ?? null
        : null;
    const createdByName =
      typeof row.created_by === "string" ? userNameById.get(row.created_by) ?? null : null;
    const primarySource =
      typeof row.primary_source_id === "string"
        ? sourceById.get(row.primary_source_id) ?? null
        : null;
    const batchId = importBatchByLead.get(row.id as string) ?? null;
    const uploadedByName = batchId ? uploaderByBatch.get(batchId) ?? null : null;
    const attribution = buildLeadContributionAttribution({
      createdBy: (row.created_by as string | null) ?? null,
      createdByName,
      uploadedByName,
      externalProvider: (row.external_provider as string | null) ?? null,
      externalFormOrCampaign: (row.external_form_or_campaign as string | null) ?? null,
      primarySourceName: primarySource?.name ?? null,
      primarySourceCategory: primarySource?.category ?? null,
      primarySourceCode: primarySource?.code ?? null,
      source: row.source as string,
      sourceLabel: admissionLeadSourceLabel(row.source as string),
    });
    return {
      leadNumber: row.lead_number as string,
      name: displayName(row as { first_name: string; middle_name: string | null; last_name: string }),
      mobile: row.mobile as string,
      email: (row.email as string | null) ?? "—",
      programme: programme ? `${programme.code} · ${programme.name}` : "—",
      offering: intake ? `${intake.code} · ${intake.name}` : "—",
      addedBy: attribution.addedByLabel,
      source: attribution.sourceVendorLabel,
      vendorName:
        primarySource?.category === "VENDOR" || primarySource?.category === "PARTNER"
          ? (primarySource.name ?? "—")
          : attribution.sourceVendorLabel,
      creationMethod: attribution.creationMethodLabel,
      importBatchId: batchId ?? "—",
      assignedTo: assigneeName ?? "Unassigned",
      status: row.status as string,
      nextFollowUpAt: (row.next_follow_up_at as string | null) ?? "—",
      createdAt: row.created_at as string,
    };
  });

  const result: AdmissionsReportResult = {
    reportId: "LEAD",
    title: ADMISSIONS_REPORT_LABELS.LEAD,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "leadNumber", label: "Lead ID" },
      { key: "name", label: "Student Name" },
      { key: "addedBy", label: "Added / Uploaded By" },
      { key: "source", label: "Lead Source" },
      { key: "vendorName", label: "Vendor Name" },
      { key: "creationMethod", label: "Creation Method" },
      { key: "createdAt", label: "Created Date" },
      { key: "importBatchId", label: "Import Batch ID" },
      { key: "assignedTo", label: "Assigned Counsellor" },
      { key: "status", label: "Lead Status" },
      { key: "mobile", label: "Mobile" },
      { key: "email", label: "Email" },
      { key: "programme", label: "Programme" },
      { key: "offering", label: "Offering" },
      { key: "nextFollowUpAt", label: "Next Follow-up" },
    ],
    rows,
    summary: [{ label: "Total leads", value: count ?? rows.length }],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
  logSlowReport("LEAD", startedAt, rows.length);
  return writeCachedReport(cacheKey, result);
}

// ---------------------------------------------------------------------------
// 6. Application Pipeline
// ---------------------------------------------------------------------------

const APPLICATION_REPORT_SELECT = `
  id, application_number, status, submitted_at, created_at, admission_program_offering_id,
  admission_applicants!admission_applications_applicant_id_fkey!inner ( first_name, middle_name, last_name ),
  admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
    programmes!admission_program_offerings_programme_id_fkey!inner ( code, name ),
    admission_intakes!admission_program_offerings_admission_intake_id_fkey ( code, name )
  )
`;

export async function getApplicationPipelineReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_applications")
    // Avoid an expensive exact count across the nested applicant/offering
    // embeds. The detail table remains capped and the planned count preserves
    // the existing truncation behaviour without timing out under load.
    .select(APPLICATION_REPORT_SELECT, { count: "planned" })
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  query = applyCoalescedDateFilter(query, "submitted_at", "created_at", dateRange);
  if (filters.applicationStatus) query = query.eq("status", filters.applicationStatus);
  if (filters.awardingUniversityId) {
    query = query.eq("awarding_university_id", filters.awardingUniversityId);
  }
  query = applyIdFilter(
    query,
    "admission_program_offerings.programme_id",
    resolveProgrammeFilterIds(filters),
  );
  if (filters.intakeId) {
    query = query.eq("admission_program_offerings.admission_intake_id", filters.intakeId);
  }
  if (filters.cycleId && !filters.intakeId) {
    const cycleOfferingIds = await resolveOfferingIdsForCycle(
      supabase,
      institutionId,
      filters.cycleId,
    );
    if (cycleOfferingIds) {
      query =
        cycleOfferingIds.length === 0
          ? query.eq("id", "00000000-0000-0000-0000-000000000000")
          : query.in("admission_program_offering_id", cycleOfferingIds);
    }
  }

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "APPLICATION", "rows");

  const appIds = (data ?? []).map((row) => row.id as string);
  const docStatus = new Map<string, string>();
  const eligibilityStatus = new Map<string, string>();
  const assessmentStatus = new Map<string, string>();
  const interviewStatus = new Map<string, string>();
  const selectionStatus = new Map<string, string>();
  const offerStatus = new Map<string, string>();
  const confirmationStatus = new Map<string, string>();
  const handoverStatus = new Map<string, string>();

  if (appIds.length > 0) {
    const [
      { data: docs },
      { data: eligibility },
      { data: assessments },
      { data: interviews },
      { data: selections },
      { data: offers },
      { data: confirmations },
      { data: handovers },
    ] = await Promise.all([
      supabase
        .from("admission_application_documents")
        .select("application_id, document_status")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
      supabase
        .from("admission_eligibility_reviews")
        .select("application_id, status")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
      supabase
        .from("admission_assessment_attempts")
        .select("application_id, attempt_status")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
      supabase
        .from("admission_interviews")
        .select("application_id, status")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
      supabase
        .from("admission_selection_decisions")
        .select("application_id, decision")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
      supabase
        .from("admission_offers")
        .select("application_id, status")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
      supabase
        .from("admission_confirmations")
        .select("application_id, status")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
      supabase
        .from("admission_student_handovers")
        .select("application_id, status")
        .eq("institution_id", institutionId)
        .in("application_id", appIds),
    ]);

    for (const row of docs ?? []) {
      const id = row.application_id as string;
      const status = row.document_status as string;
      if (!docStatus.has(id) || status === "VERIFIED") docStatus.set(id, status);
    }
    for (const row of eligibility ?? []) {
      eligibilityStatus.set(row.application_id as string, row.status as string);
    }
    for (const row of assessments ?? []) {
      assessmentStatus.set(row.application_id as string, row.attempt_status as string);
    }
    for (const row of interviews ?? []) {
      const id = row.application_id as string;
      const status = row.status as string;
      if (!interviewStatus.has(id) || status === "COMPLETED") interviewStatus.set(id, status);
    }
    for (const row of selections ?? []) {
      selectionStatus.set(row.application_id as string, row.decision as string);
    }
    for (const row of offers ?? []) {
      const id = row.application_id as string;
      const status = row.status as string;
      if (!offerStatus.has(id) || status === "ACCEPTED") offerStatus.set(id, status);
    }
    for (const row of confirmations ?? []) {
      confirmationStatus.set(row.application_id as string, row.status as string);
    }
    for (const row of handovers ?? []) {
      handoverStatus.set(row.application_id as string, row.status as string);
    }
  }

  const businessSnapshots = await loadBusinessJourneySnapshots({
    institutionId,
    applications: (data ?? []).map((row) => ({
      id: row.id as string,
      status: row.status as AdmissionApplicationStatus,
      offeringId: (row.admission_program_offering_id as string | null) ?? null,
    })),
  });

  function resolveCurrentStage(applicationId: string, appStatus: string): string {
    const snap = businessSnapshots.get(applicationId);
    if (!snap) return appStatus;
    return businessRoundPresentation(snap).currentStage;
  }

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const applicant = one(
      row.admission_applicants as
        | { first_name: string; middle_name: string | null; last_name: string }
        | { first_name: string; middle_name: string | null; last_name: string }[]
        | null,
    );
    const offering = one(
      row.admission_program_offerings as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    const programme = one(
      offering?.programmes as { code: string; name: string } | { code: string; name: string }[] | null,
    );
    const intake = one(
      offering?.admission_intakes as
        | { code: string; name: string }
        | { code: string; name: string }[]
        | null,
    );
    const id = row.id as string;
    return {
      applicationNumber: row.application_number as string,
      applicant: displayName(applicant),
      programme: programme ? `${programme.code} · ${programme.name}` : "—",
      intake: intake ? `${intake.code} · ${intake.name}` : "—",
      applicationStatus: row.status as string,
      documents: docStatus.get(id) ?? "—",
      eligibility: eligibilityStatus.get(id) ?? "—",
      assessment: assessmentStatus.get(id) ?? "—",
      interview: interviewStatus.get(id) ?? "—",
      selection: selectionStatus.get(id) ?? "—",
      offer: offerStatus.get(id) ?? "—",
      confirmation: confirmationStatus.get(id) ?? "—",
      handover: handoverStatus.get(id) ?? "—",
      currentStage: resolveCurrentStage(id, row.status as string),
    };
  });

  return {
    reportId: "APPLICATION",
    title: ADMISSIONS_REPORT_LABELS.APPLICATION,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "applicationNumber", label: "Application Number" },
      { key: "applicant", label: "Applicant" },
      { key: "programme", label: "Programme" },
      { key: "intake", label: "Intake" },
      { key: "applicationStatus", label: "Application Status" },
      { key: "documents", label: "Documents" },
      { key: "eligibility", label: "Eligibility" },
      { key: "assessment", label: "Assessment" },
      { key: "interview", label: "Interview" },
      { key: "selection", label: "Selection" },
      { key: "offer", label: "Offer" },
      { key: "confirmation", label: "Confirmation" },
      { key: "handover", label: "Handover" },
      { key: "currentStage", label: "Current Stage" },
    ],
    rows,
    summary: [{ label: "Total applications", value: count ?? rows.length }],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 7. Interview Report
// ---------------------------------------------------------------------------

const INTERVIEW_REPORT_SELECT = `
  id, status, scheduled_at, completed_at, final_score, final_recommendation, application_id,
  admission_interview_rounds!admission_interviews_interview_round_id_fkey ( name, round_order, interview_type ),
  admission_applications!admission_interviews_application_id_fkey!inner (
    application_number,
    admission_applicants!admission_applications_applicant_id_fkey!inner ( first_name, middle_name, last_name ),
    admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner ( programmes!admission_program_offerings_programme_id_fkey!inner ( code, name ) )
  )
`;

export async function getInterviewReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_interviews")
    .select(INTERVIEW_REPORT_SELECT, { count: "planned" })
    .eq("institution_id", institutionId)
    .order("scheduled_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  query = applyCoalescedDateFilter(query, "completed_at", "scheduled_at", dateRange);
  query = applyIdFilter(
    query,
    "admission_applications.admission_program_offerings.programme_id",
    resolveProgrammeFilterIds(filters),
  );

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "INTERVIEW", "rows");

  const interviewIds = (data ?? []).map((row) => row.id as string);
  const panelByInterview = new Map<string, string>();
  if (interviewIds.length > 0) {
    const { data: panels } = await supabase
      .from("admission_interview_panel_assignments")
      .select("interview_id, status, users!admission_interview_panel_assignments_user_id_fkey ( full_name )")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .in("interview_id", interviewIds);
    for (const row of panels ?? []) {
      const id = row.interview_id as string;
      const user = one(row.users as { full_name: string } | { full_name: string }[] | null);
      if (!user) continue;
      const existing = panelByInterview.get(id);
      panelByInterview.set(id, existing ? `${existing}; ${user.full_name}` : user.full_name);
    }
  }

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const application = one(
      row.admission_applications as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    const applicant = one(
      application?.admission_applicants as
        | { first_name: string; middle_name: string | null; last_name: string }
        | { first_name: string; middle_name: string | null; last_name: string }[]
        | null,
    );
    const offering = one(
      application?.admission_program_offerings as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    const programme = one(
      offering?.programmes as { code: string; name: string } | { code: string; name: string }[] | null,
    );
    const round = one(
      row.admission_interview_rounds as
        | { name: string; round_order: number; interview_type: string }
        | { name: string; round_order: number; interview_type: string }[]
        | null,
    );
    return {
      applicant: displayName(applicant),
      applicationNumber: (application?.application_number as string) ?? "—",
      programme: programme ? `${programme.code} · ${programme.name}` : "—",
      round: round ? `${round.round_order}. ${round.name}` : "—",
      interviewType: round?.interview_type ?? "—",
      scheduledAt: row.scheduled_at as string,
      panel: panelByInterview.get(row.id as string) ?? "—",
      status: row.status as string,
      aggregateScore: (row.final_score as number | null) ?? "—",
      recommendation: (row.final_recommendation as string | null) ?? "—",
    };
  });

  return {
    reportId: "INTERVIEW",
    title: ADMISSIONS_REPORT_LABELS.INTERVIEW,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "applicant", label: "Applicant" },
      { key: "applicationNumber", label: "Application No." },
      { key: "programme", label: "Programme" },
      { key: "round", label: "Round" },
      { key: "interviewType", label: "Interview Type" },
      { key: "scheduledAt", label: "Scheduled Date" },
      { key: "panel", label: "Panel" },
      { key: "status", label: "Status" },
      { key: "aggregateScore", label: "Aggregate Score" },
      { key: "recommendation", label: "Recommendation" },
    ],
    rows,
    summary: [{ label: "Total interviews", value: count ?? rows.length }],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 8. Selection Report
// ---------------------------------------------------------------------------

const SELECTION_REPORT_SELECT = `
  id, decision, decision_reason, decided_at, created_at, application_id,
  interview_recommendation_at_decision, override_interview, decided_by,
  admission_applications!admission_selection_decisions_application_id_fkey!inner (
    application_number,
    admission_applicants!admission_applications_applicant_id_fkey!inner ( first_name, middle_name, last_name ),
    admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner ( programmes!admission_program_offerings_programme_id_fkey!inner ( code, name ) )
  ),
  users!admission_selection_decisions_decided_by_fkey ( full_name )
`;

export async function getSelectionReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_selection_decisions")
    .select(SELECTION_REPORT_SELECT, { count: "planned" })
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  query = applyIdFilter(
    query,
    "admission_applications.admission_program_offerings.programme_id",
    resolveProgrammeFilterIds(filters),
  );

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "SELECTION", "rows");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const application = one(
      row.admission_applications as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    const applicant = one(
      application?.admission_applicants as
        | { first_name: string; middle_name: string | null; last_name: string }
        | { first_name: string; middle_name: string | null; last_name: string }[]
        | null,
    );
    const offering = one(
      application?.admission_program_offerings as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    const programme = one(
      offering?.programmes as { code: string; name: string } | { code: string; name: string }[] | null,
    );
    const decidedBy = one(row.users as { full_name: string } | { full_name: string }[] | null);
    return {
      applicationNumber: (application?.application_number as string) ?? "—",
      applicant: displayName(applicant),
      programme: programme ? `${programme.code} · ${programme.name}` : "—",
      decision: row.decision as string,
      decisionDate: (row.decided_at as string | null) ?? (row.created_at as string),
      interviewRecommendation: (row.interview_recommendation_at_decision as string | null) ?? "—",
      overrideFlag: row.override_interview ? "Yes" : "No",
      decisionBy: decidedBy?.full_name ?? "—",
    };
  });

  const countBy = (decision: string) => rows.filter((r) => r.decision === decision).length;

  return {
    reportId: "SELECTION",
    title: ADMISSIONS_REPORT_LABELS.SELECTION,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "applicationNumber", label: "Application" },
      { key: "applicant", label: "Applicant" },
      { key: "programme", label: "Programme" },
      { key: "decision", label: "Decision" },
      { key: "decisionDate", label: "Decision Date" },
      { key: "interviewRecommendation", label: "Interview Recommendation" },
      { key: "overrideFlag", label: "Override Flag" },
      { key: "decisionBy", label: "Decision By" },
    ],
    rows,
    summary: [
      { label: "Selected", value: countBy("SELECTED") },
      { label: "Waitlisted", value: countBy("WAITLISTED") },
      { label: "Hold", value: countBy("HOLD") },
      { label: "Rejected", value: countBy("REJECTED") },
      { label: "Pending", value: countBy("PENDING") },
      { label: "Total", value: count ?? rows.length },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 9. Offer Report — admission_offers already snapshots applicant/programme
// ---------------------------------------------------------------------------

export async function getOfferReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const applicationIds = await resolveApplicationIdsForProgramme(
    supabase,
    institutionId,
    resolveProgrammeFilterIds(filters),
  );

  let query = supabase
    .from("admission_offers")
    .select(
      "id, offer_number, status, issued_at, accepted_at, declined_at, valid_until, snapshot_applicant_name, snapshot_application_number, snapshot_programme_name, application_id",
      { count: "planned" },
    )
    .eq("institution_id", institutionId)
    .not("issued_at", "is", null)
    .gte("issued_at", dateRange.fromIso)
    .lte("issued_at", dateRange.toIso)
    .order("issued_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (applicationIds) query = query.in("application_id", applicationIds);

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "OFFER", "rows");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => ({
    offerNumber: row.offer_number as string,
    applicant: (row.snapshot_applicant_name as string | null) ?? "—",
    applicationNumber: (row.snapshot_application_number as string | null) ?? "—",
    programme: (row.snapshot_programme_name as string | null) ?? "—",
    status: row.status as string,
    issuedAt: row.issued_at as string,
    acceptedAt: (row.accepted_at as string | null) ?? "—",
    declinedAt: (row.declined_at as string | null) ?? "—",
    validUntil: (row.valid_until as string | null) ?? "—",
  }));

  return {
    reportId: "OFFER",
    title: ADMISSIONS_REPORT_LABELS.OFFER,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "offerNumber", label: "Offer #" },
      { key: "applicant", label: "Applicant" },
      { key: "applicationNumber", label: "Application #" },
      { key: "programme", label: "Programme" },
      { key: "status", label: "Status" },
      { key: "issuedAt", label: "Issued" },
      { key: "acceptedAt", label: "Accepted" },
      { key: "declinedAt", label: "Declined" },
      { key: "validUntil", label: "Valid Until" },
    ],
    rows,
    summary: [
      { label: "Issued", value: rows.filter((r) => r.status === "ISSUED").length },
      { label: "Accepted", value: rows.filter((r) => r.status === "ACCEPTED").length },
      { label: "Declined", value: rows.filter((r) => r.status === "DECLINED").length },
      { label: "Expired", value: rows.filter((r) => r.status === "EXPIRED").length },
      { label: "Withdrawn", value: rows.filter((r) => r.status === "WITHDRAWN").length },
      {
        label: "Acceptance rate (accepted ÷ issued-ever offers)",
        value:
          toConversionPercent(
            rows.filter((r) => r.status === "ACCEPTED").length,
            rows.length,
          ) ?? "—",
      },
      { label: "Total offers", value: count ?? rows.length },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 10. Confirmed Admissions — admission_confirmations already snapshots names
// ---------------------------------------------------------------------------

export async function getConfirmedAdmissionsReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const applicationIds = await resolveApplicationIdsForProgramme(
    supabase,
    institutionId,
    resolveProgrammeFilterIds(filters),
  );

  let query = supabase
    .from("admission_confirmations")
    .select(
      "id, admission_number, status, confirmed_at, snapshot_applicant_name, snapshot_application_number, snapshot_programme_name, snapshot_intake_name, snapshot_awarding_university_name, application_id, awarding_university_id",
      { count: "planned" },
    )
    .eq("institution_id", institutionId)
    .in("status", ["CONFIRMED", "CANCELLED"])
    .gte("confirmed_at", dateRange.fromIso)
    .lte("confirmed_at", dateRange.toIso)
    .order("confirmed_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (applicationIds) query = query.in("application_id", applicationIds);
  if (filters.awardingUniversityId) {
    query = query.eq("awarding_university_id", filters.awardingUniversityId);
  }

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "CONFIRMED", "rows");

  const confirmationIds = (data ?? []).map((row) => row.id as string);
  const handoverByConfirmation = new Map<string, { status: string; enrollment: string }>();
  if (confirmationIds.length > 0) {
    const { data: handovers } = await supabase
      .from("admission_student_handovers")
      .select("admission_confirmation_id, status, academic_enrollment_id")
      .eq("institution_id", institutionId)
      .in("admission_confirmation_id", confirmationIds);
    for (const row of handovers ?? []) {
      handoverByConfirmation.set(row.admission_confirmation_id as string, {
        status: row.status as string,
        enrollment: row.academic_enrollment_id ? "ENROLLED" : "—",
      });
    }
  }

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const handover = handoverByConfirmation.get(row.id as string);
    return {
      admissionNumber: row.admission_number as string,
      student: (row.snapshot_applicant_name as string | null) ?? "—",
      programme: (row.snapshot_programme_name as string | null) ?? "—",
      intake: (row.snapshot_intake_name as string | null) ?? "—",
      confirmedAt: row.confirmed_at as string,
      admissionStatus: row.status as string,
      handoverStatus: handover?.status ?? "PENDING",
      academicEnrollmentStatus: handover?.enrollment ?? "—",
    };
  });

  return {
    reportId: "CONFIRMED",
    title: ADMISSIONS_REPORT_LABELS.CONFIRMED,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "admissionNumber", label: "Admission Number" },
      { key: "student", label: "Student" },
      { key: "programme", label: "Programme" },
      { key: "intake", label: "Intake" },
      { key: "confirmedAt", label: "Confirmed Date" },
      { key: "admissionStatus", label: "Admission Status" },
      { key: "handoverStatus", label: "Handover Status" },
      { key: "academicEnrollmentStatus", label: "Academic Enrollment Status" },
    ],
    rows,
    summary: [
      { label: "Confirmed", value: rows.filter((r) => r.admissionStatus === "CONFIRMED").length },
      { label: "Cancelled", value: rows.filter((r) => r.admissionStatus === "CANCELLED").length },
      {
        label: "Handover Completed",
        value: rows.filter((r) => r.handoverStatus === "COMPLETED").length,
      },
      {
        label: "Handover Pending",
        value: rows.filter((r) => r.handoverStatus === "PENDING").length,
      },
      { label: "Total", value: count ?? rows.length },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 11. Follow-up Report
// ---------------------------------------------------------------------------

export async function getFollowupReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const cacheKey = reportCacheKey("FOLLOWUP", ctx, filters);

  return runCachedReport(cacheKey, async () => {
    const startedAt = Date.now();
    const supabase = await createAuthenticatedServerClient();
    const institutionId = ctx.session.user.institution_id;

    // Load indexed follow-up rows flat, then hydrate lead/staff labels in bounded parallel
    // batches using scoped service read — avoids a wide RLS join over admission_leads.
    let query = supabase
      .from("admission_lead_followups")
      .select("id, lead_id, follow_up_type, status, due_at, completed_at, outcome, created_by, created_at", {
        count: "planned",
      })
      .eq("institution_id", institutionId)
      .gte("created_at", dateRange.fromIso)
      .lte("created_at", dateRange.toIso)
      .order("created_at", { ascending: false })
      .limit(MAX_REPORT_ROWS);
    if (scopedCounsellorId) query = query.eq("created_by", scopedCounsellorId);

    const [followupRes, leadAccess] = await Promise.all([
      query,
      isServiceRoleConfigured()
        ? loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
        : Promise.resolve(null),
    ]);
    const { data, error, count } = followupRes;
    if (error) throwReportQueryError(error, "FOLLOWUP", "rows");

    const followupRows = (data ?? []) as Array<Record<string, unknown>>;
    const readClient = leadAccess?.supabase ?? supabase;
    const leadIds = [...new Set(followupRows.map((row) => row.lead_id as string).filter(Boolean))];
    const staffIds = [...new Set(followupRows.map((row) => row.created_by as string).filter(Boolean))];

    const [leads, staff] = await Promise.all([
      leadAccess?.empty || leadIds.length === 0
        ? Promise.resolve([])
        : chunkInQuery<Record<string, unknown>>(leadIds, "FOLLOWUP", "leads", (chunk) => {
            let leadQ = readClient
              .from("admission_leads")
              .select("id, lead_number, first_name, middle_name, last_name")
              .eq("institution_id", institutionId)
              .is("deleted_at", null)
              .in("id", chunk);
            if (leadAccess) leadQ = applyLeadReadAccess(leadQ, leadAccess);
            return leadQ;
          }),
      staffIds.length === 0
        ? Promise.resolve([])
        : chunkInQuery<{ id: string; full_name: string }>(staffIds, "FOLLOWUP", "staff", (chunk) =>
            readClient.from("users").select("id, full_name").in("id", chunk),
          ),
    ]);
    const leadById = new Map(leads.map((lead) => [String(lead.id), lead]));
    const staffById = new Map(staff.map((user) => [user.id, user]));

    const visibleFollowups = followupRows.filter((row) => leadById.has(String(row.lead_id)));
    const nowIso = new Date().toISOString();
    const rows: AdmissionsReportRow[] = visibleFollowups.map((row) => {
      const lead = leadById.get(String(row.lead_id)) ?? null;
      const staffUser = staffById.get(String(row.created_by)) ?? null;
      return {
        leadNumber: (lead?.lead_number as string) ?? "—",
        leadName: displayName(
          lead as { first_name: string; middle_name: string | null; last_name: string } | null,
        ),
        type: row.follow_up_type as string,
        status: row.status as string,
        dueAt: (row.due_at as string | null) ?? "—",
        completedAt: (row.completed_at as string | null) ?? "—",
        outcome: (row.outcome as string | null) ?? "—",
        staff: staffUser?.full_name ?? "—",
      };
    });

    logSlowReport("FOLLOWUP", startedAt, rows.length);
    return {
      reportId: "FOLLOWUP",
      title: ADMISSIONS_REPORT_LABELS.FOLLOWUP,
      dateRangeLabel: dateRange.label,
      columns: [
        { key: "leadNumber", label: "Lead ID" },
        { key: "leadName", label: "Lead" },
        { key: "type", label: "Type" },
        { key: "status", label: "Status" },
        { key: "dueAt", label: "Due" },
        { key: "completedAt", label: "Completed" },
        { key: "outcome", label: "Outcome" },
        { key: "staff", label: "Staff" },
      ],
      rows,
      summary: [
        { label: "Open", value: rows.filter((r) => r.status === "OPEN").length },
        { label: "Completed", value: rows.filter((r) => r.status === "COMPLETED").length },
        {
          label: "Overdue",
          value: rows.filter(
            (r) =>
              r.status === "OPEN" &&
              typeof r.dueAt === "string" &&
              r.dueAt !== "—" &&
              r.dueAt < nowIso,
          ).length,
        },
        { label: "Cancelled", value: rows.filter((r) => r.status === "CANCELLED").length },
        { label: "Total follow-ups", value: (count ?? 0) > MAX_REPORT_ROWS ? (count ?? rows.length) : rows.length },
      ],
      appliedFilters: filters,
      truncated: (count ?? 0) > MAX_REPORT_ROWS,
    };
  });
}

// ---------------------------------------------------------------------------
// 12. Call Activity Report
// ---------------------------------------------------------------------------

export async function getCallActivityReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  // Load the indexed call rows first, then hydrate lead/staff labels in bounded
  // batches. Avoids a wide RLS join over the call history.
  let query = supabase
    .from("admission_lead_calls")
    .select("id, lead_id, outcome, remarks, duration_seconds, called_at, staff_user_id", { count: "planned" })
    .eq("institution_id", institutionId)
    .gte("called_at", dateRange.fromIso)
    .lte("called_at", dateRange.toIso)
    .order("called_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (scopedCounsellorId) query = query.eq("staff_user_id", scopedCounsellorId);

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "CALL", "rows");

  const callRows = data ?? [];
  const leadIds = [...new Set(callRows.map((row) => row.lead_id as string).filter(Boolean))];
  const staffIds = [...new Set(callRows.map((row) => row.staff_user_id as string).filter(Boolean))];
  const [leads, staff] = await Promise.all([
    chunkInQuery<Record<string, unknown>>(leadIds, "CALL", "leads", (chunk) =>
      supabase
        .from("admission_leads")
        .select("id, lead_number, first_name, middle_name, last_name")
        .eq("institution_id", institutionId)
        .is("deleted_at", null)
        .in("id", chunk),
    ),
    chunkInQuery<{ id: string; full_name: string }>(staffIds, "CALL", "staff", (chunk) =>
      supabase.from("users").select("id, full_name").in("id", chunk),
    ),
  ]);
  const leadById = new Map(leads.map((lead) => [String(lead.id), lead]));
  const staffById = new Map(staff.map((user) => [user.id, user]));

  const rows: AdmissionsReportRow[] = callRows.map((row) => {
    const lead = leadById.get(String(row.lead_id));
    const user = staffById.get(String(row.staff_user_id));
    return {
      leadNumber: (lead?.lead_number as string) ?? "—",
      leadName: displayName(
        lead as { first_name: string; middle_name: string | null; last_name: string } | null,
      ),
      outcome: row.outcome as string,
      notes: String(row.remarks ?? "").trim() || "—",
      durationSeconds: (row.duration_seconds as number | null) ?? "—",
      calledAt: row.called_at as string,
      staff: user?.full_name ?? "—",
    };
  });

  return {
    reportId: "CALL",
    title: ADMISSIONS_REPORT_LABELS.CALL,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "leadNumber", label: "Lead ID" },
      { key: "leadName", label: "Lead" },
      { key: "outcome", label: "Outcome" },
      { key: "notes", label: "Notes" },
      { key: "durationSeconds", label: "Duration (s)" },
      { key: "calledAt", label: "Called" },
      { key: "staff", label: "Staff" },
    ],
    rows,
    summary: [
      ...ADMISSION_LEAD_CALL_OUTCOMES.map((outcome) => ({
        label: ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome],
        value: rows.filter((r) => r.outcome === outcome).length,
      })),
      { label: "Total calls", value: count ?? rows.length },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// 13. Task Report
// ---------------------------------------------------------------------------

export async function getTaskReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_crm_tasks")
    .select(
      `id, title, status, due_at, completed_at, created_at, assigned_to_user_id,
       users!admission_crm_tasks_assigned_to_user_id_fkey ( full_name )`,
      { count: "planned" },
    )
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (scopedCounsellorId) query = query.eq("assigned_to_user_id", scopedCounsellorId);

  const { data, error, count } = await query;
  if (error) throwReportQueryError(error, "TASK", "rows");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const assignee = one(row.users as { full_name: string } | { full_name: string }[] | null);
    return {
      title: row.title as string,
      status: row.status as string,
      dueAt: (row.due_at as string | null) ?? "—",
      completedAt: (row.completed_at as string | null) ?? "—",
      createdAt: row.created_at as string,
      assignedTo: assignee?.full_name ?? "—",
    };
  });

  return {
    reportId: "TASK",
    title: ADMISSIONS_REPORT_LABELS.TASK,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "title", label: "Title" },
      { key: "status", label: "Status" },
      { key: "dueAt", label: "Due" },
      { key: "completedAt", label: "Completed" },
      { key: "createdAt", label: "Created" },
      { key: "assignedTo", label: "Assigned To" },
    ],
    rows,
    summary: [
      { label: "Open", value: rows.filter((r) => r.status === "OPEN").length },
      { label: "In Progress", value: rows.filter((r) => r.status === "IN_PROGRESS").length },
      { label: "Completed", value: rows.filter((r) => r.status === "COMPLETED").length },
      {
        label: "Overdue",
        value: rows.filter(
          (r) =>
            (r.status === "OPEN" || r.status === "IN_PROGRESS") &&
            typeof r.dueAt === "string" &&
            r.dueAt !== "—" &&
            r.dueAt < new Date().toISOString(),
        ).length,
      },
      { label: "Cancelled", value: rows.filter((r) => r.status === "CANCELLED").length },
      { label: "Total tasks", value: count ?? rows.length },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 14. Import Performance
// ---------------------------------------------------------------------------

export async function getImportPerformanceReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters, ctx.session.user.institution_id);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const { data, error, count } = await supabase
    .from("admission_lead_import_batches")
    .select(
      "id, source_filename, fixed_source, status, total_rows, valid_rows, duplicate_rows, invalid_rows, accepted_rows, uploaded_at, uploaded_by, users!admission_lead_import_batches_uploaded_by_fkey ( full_name )",
      { count: "planned" },
    )
    .eq("institution_id", institutionId)
    .gte("uploaded_at", dateRange.fromIso)
    .lte("uploaded_at", dateRange.toIso)
    .order("uploaded_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (error) throwReportQueryError(error, "IMPORT", "rows");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const uploader = one(row.users as { full_name: string } | { full_name: string }[] | null);
    return {
      filename: row.source_filename as string,
      source: (row.fixed_source as string | null) ?? "—",
      uploader: uploader?.full_name ?? "—",
      uploadedAt: row.uploaded_at as string,
      totalRows: row.total_rows as number,
      imported: row.accepted_rows as number,
      duplicateRows: row.duplicate_rows as number,
      invalidRows: row.invalid_rows as number,
      status: row.status as string,
      batchDetailPath: `/admissions/imports/${row.id as string}`,
    };
  });

  return {
    reportId: "IMPORT",
    title: ADMISSIONS_REPORT_LABELS.IMPORT,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "filename", label: "File" },
      { key: "source", label: "Source" },
      { key: "uploader", label: "Uploader" },
      { key: "uploadedAt", label: "Date" },
      { key: "totalRows", label: "Total" },
      { key: "imported", label: "Imported" },
      { key: "duplicateRows", label: "Duplicates" },
      { key: "invalidRows", label: "Invalid" },
      { key: "status", label: "Status" },
      { key: "batchDetailPath", label: "Batch Detail" },
    ],
    rows,
    summary: [
      { label: "Batches", value: count ?? rows.length },
      { label: "Imported rows", value: rows.reduce((sum, r) => sum + (r.imported as number), 0) },
      {
        label: "Duplicate rows",
        value: rows.reduce((sum, r) => sum + (r.duplicateRows as number), 0),
      },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// Dashboard analytics — shared by the Command Center
// ---------------------------------------------------------------------------

export type AdmissionsDashboardPerformance = {
  dateRangeLabel: string;
  topProgrammes: AdmissionsReportRow[];
  topSources: AdmissionsReportRow[];
  topCounsellors: AdmissionsReportRow[];
};

export type AdmissionsDashboardAnalytics = {
  kpis: {
    totalLeads: number;
    newLeads: number;
    applications: number;
    selected: number;
    offersIssued: number;
    confirmedAdmissions: number;
    pendingDocuments: number | null;
    pendingEligibility: number | null;
    upcomingInterviews: number | null;
    pendingHandovers: number;
  };
  queues: {
    followUpsToday: number;
    overdueFollowUps: number;
    unassignedLeads: number;
    upcomingInterviews: number | null;
    pendingOffers: number;
    recentConfirmations: number;
    openTasks: number | null;
    tasksDueToday: number | null;
    callbacksDue: number | null;
  };
  funnel: FunnelStage[];
  /** College-facing five-round funnel + process queue (shared business-journey helper). */
  businessJourney: BusinessJourneyDashboardAnalytics;
  performance: AdmissionsDashboardPerformance;
  intelligence: DashboardIntelligence;
};

export type DashboardSecondaryAnalytics = {
  performance: AdmissionsDashboardPerformance;
  growthTrend: DashboardIntelligence["growthTrend"];
  stageAging: DashboardIntelligence["stageAging"];
  leadRisk: DashboardIntelligence["leadRisk"];
  communicationHealth: DashboardIntelligence["communicationHealth"];
  /** Full-population journey analytics — streamed after primary KPIs. */
  businessJourney: BusinessJourneyDashboardAnalytics;
};

async function resolveDashboardContext(
  rawFilters: unknown,
  scope?: import("@/lib/admissions/business-journey").AdmissionsPopulationScope | null,
) {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const institutionId = ctx.session.user.institution_id;
  const parsedFilters = parseReportingFilters(toRawFilterRecord(rawFilters));
  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const { resolveInstitutionDateRange } = await import(
    "@/lib/admissions/institution-date-range"
  );
  const timeZone = (await getInstitutionTimezone(institutionId)) || "UTC";
  const performanceDateRange = resolveReportingDateRange(parsedFilters, new Date(), timeZone);
  const todayRange = resolveInstitutionDateRange({ preset: "TODAY", timeZone });
  return {
    ctx,
    institutionId,
    parsedFilters,
    timeZone,
    performanceDateRange,
    todayStart: todayRange.fromIso!,
    todayEnd: todayRange.toIso!,
    scope: scope ?? null,
    /** Counsellors are forced to their own lead portfolio for dashboard lead KPIs. */
    counsellorLeadOwnerId: ctx.canViewTeamReports && !isCounsellorLeadScoped(ctx)
      ? null
      : ctx.session.user.id,
    /** Canonical application portfolio scope for dashboard application KPIs. */
    applicationOwnerScope: resolveApplicationListOwnerFilter(ctx),
  };
}

export type DashboardAttentionCounts = {
  pendingDocuments: number | null;
  pendingEligibility: number | null;
  upcomingInterviews: number | null;
  openTasks: number | null;
  tasksDueToday: number | null;
  callbacksDue: number | null;
};

/** Reviewer and panel home cards are these queues, so they stay on first paint. */
function attentionCountsBlockFirstPaint(role: string) {
  return role === "APPLICATION_REVIEWER" || role === "PANEL_MEMBER";
}

async function headCountOrNull(
  query: PromiseLike<{ count: number | null; error: { code?: string | null } | null }>,
): Promise<number | null> {
  try {
    const { count, error } = await query;
    if (error || typeof count !== "number") {
      logger.warn("Dashboard attention count unavailable", { code: error?.code ?? "UNKNOWN" });
      return null;
    }
    return count;
  } catch (error) {
    logger.warn("Dashboard attention count unavailable", {
      code: isStatementTimeoutError(error) ? "57014" : "UNKNOWN",
    });
    return null;
  }
}

/**
 * Documents, eligibility, interviews, tasks, and callbacks. A timeout here is
 * an unavailable card, not a second scan and not a failed Command Center.
 */
async function loadDashboardAttentionCounts(
  resolved: Awaited<ReturnType<typeof resolveDashboardContext>>,
): Promise<DashboardAttentionCounts> {
  const { institutionId, todayStart, todayEnd, counsellorLeadOwnerId } = resolved;
  const supabase = isServiceRoleConfigured()
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  const scopedTasks = (): any => {
    let q = supabase
      .from("admission_crm_tasks")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .in("status", ["OPEN", "IN_PROGRESS"]);
    if (counsellorLeadOwnerId) q = q.eq("assigned_to_user_id", counsellorLeadOwnerId);
    return q;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  const scopedFollowups = (): any => {
    let q = supabase
      .from("admission_lead_followups")
      .select(
        "id, admission_leads!admission_lead_followups_lead_id_fkey!inner(assigned_to_user_id)",
        { count: "exact", head: true },
      )
      .eq("institution_id", institutionId)
      .eq("status", "OPEN")
      .eq("follow_up_type", "CALL");
    if (counsellorLeadOwnerId) {
      q = q.eq("admission_leads.assigned_to_user_id", counsellorLeadOwnerId);
    }
    return q;
  };
  const soon = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  const [
    pendingDocuments,
    pendingEligibility,
    upcomingInterviews,
    openTasks,
    tasksDueToday,
    callbacksDue,
  ] = await Promise.all([
    headCountOrNull(
      supabase
        .from("admission_application_documents")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("is_current", true)
        .in("document_status", ["UPLOADED", "UNDER_REVIEW"]),
    ),
    headCountOrNull(
      supabase
        .from("admission_eligibility_reviews")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("status", ["PENDING", "IN_REVIEW", "PENDING_INFORMATION"]),
    ),
    headCountOrNull(
      supabase
        .from("admission_interviews")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("status", ["SCHEDULED", "IN_PROGRESS"])
        .gte("scheduled_at", todayStart)
        .lte("scheduled_at", soon),
    ),
    headCountOrNull(scopedTasks()),
    headCountOrNull(scopedTasks().gte("due_at", todayStart).lte("due_at", todayEnd)),
    headCountOrNull(scopedFollowups().gte("due_at", todayStart).lte("due_at", todayEnd)),
  ]);
  return {
    pendingDocuments,
    pendingEligibility,
    upcomingInterviews,
    openTasks,
    tasksDueToday,
    callbacksDue,
  };
}

const loadDashboardAttentionCountsCached = cache(async (key: string) => {
  const payload = JSON.parse(key) as {
    rawFilters: unknown;
    scope: import("@/lib/admissions/business-journey").AdmissionsPopulationScope | null;
  };
  return loadDashboardAttentionCounts(
    await resolveDashboardContext(payload.rawFilters, payload.scope),
  );
});

/** Streamed after lead, application, and confirmation KPIs. One fetch per request. */
export async function getDashboardAttentionCounts(
  rawFilters: unknown = { datePreset: "LAST_30_DAYS" },
  scope?: import("@/lib/admissions/business-journey").AdmissionsPopulationScope | null,
): Promise<DashboardAttentionCounts> {
  return loadDashboardAttentionCountsCached(
    JSON.stringify({ rawFilters, scope: scope ?? null }),
  );
}

/**
 * Priority-1 Command Center payload: stock KPIs, today's queues, and period
 * Executive KPI counts. Does not wait on Business Journey population scans,
 * growth series, stage aging, the three performance report scans, or the
 * attention-queue counts (documents, tasks, callbacks) unless that role's
 * first paint is those queues.
 */
export async function getDashboardPrimaryAnalytics(
  rawFilters: unknown = { datePreset: "LAST_30_DAYS" },
  scope?: import("@/lib/admissions/business-journey").AdmissionsPopulationScope | null,
): Promise<AdmissionsDashboardAnalytics> {
  const {
    ctx,
    institutionId,
    parsedFilters,
    timeZone,
    performanceDateRange,
    todayStart,
    todayEnd,
    scope: resolvedScope,
    counsellorLeadOwnerId,
    applicationOwnerScope,
  } = await resolveDashboardContext(rawFilters, scope);
  // Auth already enforced above — service-role indexed heads avoid RLS re-eval on stock KPIs.
  const supabase = isServiceRoleConfigured()
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();
  const primaryStartedAt = Date.now();
  const attentionOnFirstPaint = attentionCountsBlockFirstPaint(ctx.admissionsRole);

  // Single first-paint wave: lead queues, applications, confirmations, offers, selection, period intelligence.
  // Document/task/callback counts stream afterwards unless this role's home cards are those queues.
  const [
    leadQueues,
    applicationsResult,
    confirmationsResult,
    offersResult,
    selectionResult,
    attentionResult,
    intelligenceBase,
  ] = await Promise.all([
    countLeadQueues(null, {
      ctx,
      todayStart,
      todayEnd,
      profile: "dashboard",
    }),
    applyApplicationOwnerFilter(
      supabase
        .from("admission_applications")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .not("status", "in", '("DRAFT","CANCELLED")'),
      applicationOwnerScope,
    ),
    supabase
      .from("admission_confirmations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "CONFIRMED"),
    supabase
      .from("admission_offers")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "ISSUED"),
    supabase
      .from("admission_selection_decisions")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("decision", "SELECTED"),
    attentionOnFirstPaint ? loadDashboardAttentionCounts({
      ctx,
      institutionId,
      parsedFilters,
      timeZone,
      performanceDateRange,
      todayStart,
      todayEnd,
      scope: resolvedScope,
      counsellorLeadOwnerId,
      applicationOwnerScope,
    }) : Promise.resolve(null),
    loadDashboardPrimaryIntelligence({
      institutionId,
      timeZone,
      datePreset: parsedFilters.datePreset,
      customFrom: parsedFilters.from ?? null,
      customTo: parsedFilters.to ?? null,
      scope: resolvedScope,
      counsellorLeadOwnerId,
      actorUserId: ctx.session.user.id,
      canViewUnassignedLeads: Boolean(ctx.canViewUnassignedLeads),
      applicationOwnerScope,
      includeCommunicationHealth: false,
      confirmationPending: 0,
    }).catch((error: unknown) => {
      logger.warn("Admissions dashboard primary intelligence load failed", {
        code: error instanceof Error ? error.name : "UNKNOWN",
      });
      return null;
    }),
  ]);

  const [journeyApplications, confirmedAdmissions, offersIssued, selected] = [
    applicationsResult,
    confirmationsResult,
    offersResult,
    selectionResult,
  ].map(({ count, error }) => {
    if (error || typeof count !== "number") {
      throw new AppError("INTERNAL_ERROR", "Admissions Dashboard metrics could not be loaded.");
    }
    return count;
  });
  const attention = attentionResult ?? {
    pendingDocuments: null,
    pendingEligibility: null,
    upcomingInterviews: null,
    openTasks: null,
    tasksDueToday: null,
    callbacksDue: null,
  };

  const primaryMs = Date.now() - primaryStartedAt;
  if (primaryMs >= 1_000) {
    logger.warn("Admissions dashboard primary analytics slow", { ms: primaryMs });
  } else {
    logger.info("Admissions dashboard primary analytics", { ms: primaryMs });
  }

  const totalLeads = leadQueues.ALL ?? 0;
  const newLeads = intelligenceBase?.periodActivity.newLeads ?? 0;
  const applicationsCount = journeyApplications ?? 0;
  const confirmedCount = confirmedAdmissions ?? 0;
  const followUpsToday = leadQueues.NEEDS_FOLLOW_UP ?? 0;
  const overdueFollowUps = leadQueues.OVERDUE ?? 0;
  const unassignedLeads = counsellorLeadOwnerId ? 0 : (leadQueues.UNASSIGNED ?? 0);

  const intelligence = intelligenceBase
    ? {
        ...intelligenceBase,
        status: "ok" as const,
        unavailableReason: null,
        leadRisk: intelligenceBase.leadRisk.filter((item) => item.key !== "pending_confirmation"),
      }
    : unavailableDashboardIntelligence(performanceDateRange.label, "Period metrics unavailable.");

  const businessJourney = emptyDeferredBusinessJourney({
    totalLeads,
    applications: applicationsCount,
    confirmed: confirmedCount,
    selected: selected ?? 0,
    offers: offersIssued ?? 0,
    scope: resolvedScope,
  });

  // Funnel stock fillers deferred to secondary Business Journey (zeros keep shape valid).
  const counts: FunnelCounts = {
    leads: totalLeads,
    applications: applicationsCount,
    eligible: 0,
    interviewed: 0,
    selected: selected ?? 0,
    offers: offersIssued ?? 0,
    confirmed: confirmedCount,
  };

  return {
    kpis: {
      totalLeads,
      newLeads,
      applications: applicationsCount,
      selected: selected ?? 0,
      offersIssued: offersIssued ?? 0,
      confirmedAdmissions: confirmedCount,
      pendingDocuments: attention.pendingDocuments,
      pendingEligibility: attention.pendingEligibility,
      upcomingInterviews: attention.upcomingInterviews,
      pendingHandovers: 0,
    },
    queues: {
      followUpsToday,
      overdueFollowUps,
      unassignedLeads,
      upcomingInterviews: attention.upcomingInterviews,
      pendingOffers: 0,
      recentConfirmations: 0,
      openTasks: attention.openTasks,
      tasksDueToday: attention.tasksDueToday,
      callbacksDue: attention.callbacksDue,
    },
    funnel: buildFunnelStages(counts),
    businessJourney,
    performance: {
      dateRangeLabel: performanceDateRange.label,
      topProgrammes: [],
      topSources: [],
      topCounsellors: [],
    },
    intelligence,
  };
}

const INTEGRATION_PIE_LABELS: Record<string, string> = {
  WEBSITE: "Website",
  WEBSITE_API: "Website / API",
  META_LEAD_ADS: "Meta Lead Ads",
  GOOGLE_ADS: "Google Ads",
  GOOGLE_ADS_LEAD_FORMS: "Google Ads Lead Forms",
  GOOGLE_SHEETS: "Google Sheets",
  SHIKSHA: "Shiksha",
  COLLEGEDUNIA: "Collegedunia",
  CAREERS360: "Careers360",
  COLLEGEDEKHO: "CollegeDekho",
  GETMYUNI: "GetMyUni",
  MANUAL_IMPORT: "Manual Import",
  WHATSAPP: "WhatsApp",
  SOCIAL_MEDIA: "Social Media",
};

function integrationPieLabel(code: string, fallback?: string | null) {
  const key = code.trim().toUpperCase();
  return INTEGRATION_PIE_LABELS[key] || String(fallback ?? "").trim() || key || "Integration";
}

/**
 * Integrations for the Lead Source pie (enabled/connected + known catalogue names).
 * Lead counts are filled later from the source performance report.
 */
async function loadDashboardIntegrationSourceRows(
  institutionId: string,
): Promise<AdmissionsReportRow[]> {
  const supabase = isServiceRoleConfigured()
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_integrations")
    .select("id, provider, display_name, enabled, status, config")
    .eq("institution_id", institutionId)
    .order("display_name", { ascending: true })
    .limit(40);
  if (error) {
    logger.warn("Dashboard integration pie load failed", { code: error.code ?? "UNKNOWN" });
    return [];
  }

  const rows: AdmissionsReportRow[] = [];
  const seen = new Set<string>();

  for (const row of data ?? []) {
    const provider = String(row.provider ?? "").trim().toUpperCase();
    if (!provider || provider === "VENDOR_PORTAL") continue;
    const enabled = Boolean(row.enabled);
    const status = String(row.status ?? "").toUpperCase();
    if (!enabled && status !== "CONNECTED" && status !== "DISCONNECTED") continue;
    const config = (row.config ?? null) as { default_source?: unknown } | null;
    const defaultSource =
      typeof config?.default_source === "string" ? config.default_source.trim().toUpperCase() : "";
    const source = defaultSource || provider;
    if (seen.has(source)) continue;
    seen.add(source);
    rows.push({
      source,
      label: integrationPieLabel(
        source,
        String(row.display_name ?? "").trim() || provider,
      ),
      kind: "INTEGRATION",
      category: "INTEGRATION",
      integrationId: String(row.id),
      leads: 0,
      applications: 0,
      confirmedAdmissions: 0,
    });
  }

  // Always seed common channels so Website / Meta appear even before first connect.
  for (const code of ["WEBSITE", "META_LEAD_ADS", "GOOGLE_ADS", "COLLEGEDUNIA", "SHIKSHA"]) {
    if (seen.has(code)) continue;
    seen.add(code);
    rows.push({
      source: code,
      label: integrationPieLabel(code),
      kind: "INTEGRATION",
      category: "INTEGRATION",
      leads: 0,
      applications: 0,
      confirmedAdmissions: 0,
    });
  }

  return rows;
}

/**
 * ACTIVE vendors with display names + all-time intake lead counts (matches Vendors admin).
 */
async function loadDashboardVendorSourceRows(
  institutionId: string,
  _dateRange: AdmissionsResolvedDateRange,
): Promise<AdmissionsReportRow[]> {
  void _dateRange;
  const supabase = isServiceRoleConfigured()
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();

  const { data: vendors, error } = await supabase
    .from("admission_vendors")
    .select("id, name, code, status")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .order("name", { ascending: true })
    .limit(50);
  if (error) {
    logger.warn("Dashboard vendor pie load failed", { code: error.code ?? "UNKNOWN" });
    return [];
  }
  if (!vendors?.length) return [];

  const vendorIds = vendors.map((row) => String(row.id));
  const counts = new Map<string, number>();
  for (const id of vendorIds) counts.set(id, 0);

  // All-time intake volume (same basis as Vendors admin Leads column).
  const pageSize = 1000;
  for (let from = 0; ; from += pageSize) {
    const { data: events, error: eventsError } = await supabase
      .from("admission_integration_intake_events")
      .select("vendor_id")
      .eq("institution_id", institutionId)
      .in("vendor_id", vendorIds)
      .order("received_at", { ascending: true })
      .range(from, from + pageSize - 1);
    if (eventsError) {
      logger.warn("Dashboard vendor intake count failed", {
        code: eventsError.code ?? "UNKNOWN",
      });
      break;
    }
    const page = events ?? [];
    for (const event of page) {
      const vendorId = String(event.vendor_id ?? "");
      if (!vendorId || !counts.has(vendorId)) continue;
      counts.set(vendorId, (counts.get(vendorId) ?? 0) + 1);
    }
    if (page.length < pageSize) break;
  }

  // Deduplicate near-identical vendor display names; keep the highest lead count.
  const byName = new Map<string, AdmissionsReportRow>();
  for (const row of vendors) {
    const vendorId = String(row.id);
    const name = String(row.name ?? "").trim();
    const code = String(row.code ?? "").trim();
    const label = name || code || "Vendor";
    const leads = counts.get(vendorId) ?? 0;
    const nameKey = label.toLowerCase();
    const existing = byName.get(nameKey);
    if (existing && Number(existing.leads ?? 0) >= leads) continue;
    byName.set(nameKey, {
      source: code || label,
      label,
      vendorId,
      category: "VENDOR",
      kind: "VENDOR",
      leads,
      applications: 0,
      confirmedAdmissions: 0,
    });
  }
  return [...byName.values()];
}

/**
 * Lead Source pie = named integrations (Website, Meta, …) + ACTIVE vendors with counts.
 */
function resolveDashboardTopSources(
  vendorRows: AdmissionsReportRow[],
  sourceRows: AdmissionsReportRow[],
  integrationRows: AdmissionsReportRow[],
): AdmissionsReportRow[] {
  const sourceByCode = new Map<string, AdmissionsReportRow>();
  for (const row of sourceRows) {
    const code = String(row.source ?? "")
      .trim()
      .toUpperCase();
    if (code) sourceByCode.set(code, row);
  }

  const vendorByCode = new Map<string, AdmissionsReportRow>();
  for (const row of vendorRows) {
    const code = String(row.source ?? "")
      .trim()
      .toUpperCase();
    if (code) vendorByCode.set(code, row);
  }

  const integrationsByCode = new Map<string, AdmissionsReportRow>();
  for (const row of integrationRows) {
    const code = String(row.source ?? "")
      .trim()
      .toUpperCase();
    if (!code || vendorByCode.has(code)) continue;
    const matched = sourceByCode.get(code);
    integrationsByCode.set(code, {
      ...row,
      source: code,
      label: integrationPieLabel(code, String(row.label ?? matched?.label ?? code)),
      kind: "INTEGRATION",
      category: "INTEGRATION",
      leads: Number(matched?.leads ?? row.leads ?? 0),
      touchpoints: Number(matched?.touchpoints ?? 0),
      applications: Number(matched?.applications ?? 0),
      confirmedAdmissions: Number(matched?.confirmedAdmissions ?? 0),
    });
  }

  // Non-vendor catalogue sources with activity that are not already an integration row.
  for (const row of sourceRows) {
    const code = String(row.source ?? "")
      .trim()
      .toUpperCase();
    if (!code || integrationsByCode.has(code) || vendorByCode.has(code)) continue;
    const category = String(row.category ?? "")
      .trim()
      .toUpperCase();
    const kind = String(row.kind ?? "").trim().toUpperCase();
    if (category === "VENDOR" || category === "PARTNER" || kind === "VENDOR") continue;
    const leads = Number(row.leads ?? 0);
    const touchpoints = Number(row.touchpoints ?? 0);
    if (leads <= 0 && touchpoints <= 0) continue;
    integrationsByCode.set(code, {
      ...row,
      source: code,
      label: integrationPieLabel(code, String(row.label ?? row.source ?? code)),
      kind: "INTEGRATION",
      category: category || "OTHER",
    });
  }

  const byLeadsThenLabel = (a: AdmissionsReportRow, b: AdmissionsReportRow) =>
    Number(b.leads ?? 0) - Number(a.leads ?? 0) ||
    String(a.label ?? "").localeCompare(String(b.label ?? ""));

  const integrations: AdmissionsReportRow[] = [...integrationsByCode.values()].sort(
    byLeadsThenLabel,
  );
  const vendors: AdmissionsReportRow[] = vendorRows
    .map((row) => {
      const next: AdmissionsReportRow = { ...row };
      next.label = String(row.label ?? row.source ?? "Vendor");
      next.kind = "VENDOR";
      next.category = "VENDOR";
      return next;
    })
    .sort(byLeadsThenLabel);

  // Only show sources/vendors that actually have leads in the selected range.
  const combined: AdmissionsReportRow[] = [...integrations, ...vendors];
  const withLeads = combined.filter((row) => Number(row["leads"] ?? 0) > 0);
  if (withLeads.length === 0) return [];

  const leadIntegrations = withLeads
    .filter((row) => String(row.kind) === "INTEGRATION")
    .slice(0, 5);
  const leadVendors = withLeads.filter((row) => String(row.kind) === "VENDOR").slice(0, 5);
  return [...leadIntegrations, ...leadVendors].sort(byLeadsThenLabel);
}

/**
 * Priority-2 analytics: Business Journey (funnel / process queue / journey KPIs),
 * growth trend, stage aging, and top programme/source/counsellor.
 * Safe to stream after primary KPIs are visible.
 */
export async function getDashboardSecondaryAnalytics(
  rawFilters: unknown = { datePreset: "LAST_30_DAYS" },
  scope?: import("@/lib/admissions/business-journey").AdmissionsPopulationScope | null,
): Promise<DashboardSecondaryAnalytics> {
  const {
    ctx,
    institutionId,
    timeZone,
    performanceDateRange,
    scope: resolvedScope,
    counsellorLeadOwnerId,
  } = await resolveDashboardContext(rawFilters, scope);

  // Source + team rankings only. Programme / Business Journey / aging / automation
  // dashboard cards were removed — skip those population scans for load.
  const [sourceReport, counsellorReport, vendorRows, integrationRows] = await Promise.all([
    getSourcePerformanceReport(rawFilters).catch((error: unknown) => {
      logger.warn("Dashboard source report failed", {
        code: error instanceof Error ? error.name : "UNKNOWN",
      });
      return null;
    }),
    getCounsellorPerformanceReport(rawFilters).catch((error: unknown) => {
      logger.warn("Dashboard counsellor report failed", {
        code: error instanceof Error ? error.name : "UNKNOWN",
      });
      return null;
    }),
    loadDashboardVendorSourceRows(institutionId, performanceDateRange),
    loadDashboardIntegrationSourceRows(institutionId),
  ]);

  void ctx;
  void timeZone;
  void counsellorLeadOwnerId;

  const unavailable = unavailableDashboardIntelligence(
    performanceDateRange.label,
    "Secondary analytics trimmed for dashboard load.",
  );

  const topCounsellors = (counsellorReport?.rows ?? []).slice(0, 5);

  return {
    performance: {
      dateRangeLabel:
        sourceReport?.dateRangeLabel ||
        counsellorReport?.dateRangeLabel ||
        performanceDateRange.label,
      topProgrammes: [],
      topSources: resolveDashboardTopSources(
        vendorRows,
        sourceReport?.rows ?? [],
        integrationRows,
      ),
      topCounsellors,
    },
    growthTrend: unavailable.growthTrend,
    stageAging: unavailable.stageAging,
    leadRisk: [],
    communicationHealth: null,
    businessJourney: emptyDeferredBusinessJourney({
      totalLeads: 0,
      applications: 0,
      confirmed: 0,
      scope: resolvedScope,
    }),
  };
}

/**
 * Full dashboard payload (primary + secondary in parallel). Prefer the split
 * loaders on the Command Center page so secondary charts do not block KPIs.
 */
export async function getDashboardAnalytics(
  rawFilters: unknown = { datePreset: "LAST_30_DAYS" },
  scope?: import("@/lib/admissions/business-journey").AdmissionsPopulationScope | null,
): Promise<AdmissionsDashboardAnalytics> {
  const [primary, secondary, attention] = await Promise.all([
    getDashboardPrimaryAnalytics(rawFilters, scope),
    getDashboardSecondaryAnalytics(rawFilters, scope),
    getDashboardAttentionCounts(rawFilters, scope),
  ]);
  const withAttention: AdmissionsDashboardAnalytics = {
    ...primary,
    kpis: {
      ...primary.kpis,
      pendingDocuments: primary.kpis.pendingDocuments ?? attention.pendingDocuments,
      pendingEligibility: primary.kpis.pendingEligibility ?? attention.pendingEligibility,
      upcomingInterviews: primary.kpis.upcomingInterviews ?? attention.upcomingInterviews,
    },
    queues: {
      ...primary.queues,
      upcomingInterviews: primary.queues.upcomingInterviews ?? attention.upcomingInterviews,
      openTasks: primary.queues.openTasks ?? attention.openTasks,
      tasksDueToday: primary.queues.tasksDueToday ?? attention.tasksDueToday,
      callbacksDue: primary.queues.callbacksDue ?? attention.callbacksDue,
    },
  };
  return {
    ...withAttention,
    businessJourney: {
      ...primary.businessJourney,
      overview: {
        ...primary.businessJourney.overview,
        totalLeads: primary.kpis.totalLeads,
        applications: primary.kpis.applications,
        confirmed: primary.kpis.confirmedAdmissions,
      },
    },
    performance: secondary.performance,
    intelligence: {
      ...primary.intelligence,
      growthTrend: secondary.growthTrend,
      stageAging: secondary.stageAging,
      leadRisk: primary.intelligence.leadRisk,
      communicationHealth: null,
    },
  };
}

// ---------------------------------------------------------------------------
// Report dispatcher + export (CSV) — a single entry point shared by the
// Reports page and its export route so exports always respect the same
// auth/scoping and filters as what is on screen.
// ---------------------------------------------------------------------------

const REPORT_FETCHERS: Record<
  AdmissionsReportId,
  (rawFilters: unknown) => Promise<AdmissionsReportResult>
> = {
  FUNNEL: getFunnelReport,
  COUNSELLOR: getCounsellorPerformanceReport,
  SOURCE: getSourcePerformanceReport,
  PROGRAMME: getProgrammePerformanceReport,
  LEAD: getLeadReport,
  SOURCE_LEAD: getSourceLeadReport,
  APPLICATION: getApplicationPipelineReport,
  INTERVIEW: getInterviewReport,
  SELECTION: getSelectionReport,
  OFFER: getOfferReport,
  CONFIRMED: getConfirmedAdmissionsReport,
  FOLLOWUP: getFollowupReport,
  CALL: getCallActivityReport,
  TASK: getTaskReport,
  IMPORT: getImportPerformanceReport,
};

export function isAdmissionsReportId(value: string): value is AdmissionsReportId {
  return (ADMISSIONS_REPORT_IDS as readonly string[]).includes(value);
}

export async function getSourceLeadReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  const { getSourceLeadReport: load } = await import(
    "@/server/services/admissions/reporting/source-lead"
  );
  return load(rawFilters) as Promise<AdmissionsReportResult>;
}

export async function listSourceLeadFilterOptions() {
  const mod = await import("@/server/services/admissions/reporting/source-lead");
  return mod.listSourceLeadFilterOptions();
}

/** Single entry point used by both the Reports page and the export route. */
export async function getAdmissionsReport(
  reportId: AdmissionsReportId,
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  const fetcher = REPORT_FETCHERS[reportId];
  return fetcher(rawFilters);
}

/**
 * Renders a report to CSV using the exact same query + scoping as the
 * on-screen table — the export route calls this directly rather than
 * re-deriving rows, so exports can never drift from what a user sees.
 */
export async function exportAdmissionsReportCsv(
  reportId: AdmissionsReportId,
  rawFilters: unknown = {},
): Promise<{ filename: string; csv: string }> {
  const report = await getAdmissionsReport(reportId, rawFilters);
  const headers = report.columns.map((c) => c.label);
  const safe = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    const text = String(value);
    // Keep exported CSV safe when opened in spreadsheet applications.
    return /^[=+@-]/.test(text) ? `'${text}` : text;
  };
  const rows = report.rows.map((row) =>
    report.columns.map((c) => safe(row[c.key])),
  );
  // UTF-8 BOM makes Excel detect Unicode column values consistently.
  const csv = "\\uFEFF" + toCsv(headers, rows);
  const slug = report.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { filename: `admissions-${slug}.csv`, csv };
}
