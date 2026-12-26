import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import {
  parseReportingFilters,
  resolveCallActivityDateRange,
  resolveCounsellorFilterIds,
  resolveProgrammeFilterIds,
  resolveReportingDateRange,
  resolveSourceFilterCodes,
  type AdmissionsReportFilters,
  type AdmissionsResolvedDateRange,
} from "@/lib/admissions/reporting-filters";
import {
  SOURCE_LEAD_QUERY_CHUNK,
  SOURCE_LEAD_IN_CHUNK,
  SOURCE_LEAD_SUMMARY_COLUMNS,
  aggregateCallsByLead,
  applicationStatusLabel,
  callFallsInRange,
  callOutcomeLabel,
  compareCallsNewestFirst,
  formatCompleteCallHistory,
  formatLeadFeedback,
  leadStatusLabel,
  sourceDisplayLabel,
  sourceLeadSummaryStats,
  summarizeSourceLeads,
  type SourceLeadCallSnapshot,
  type SourceLeadSummaryCounts,
} from "@/lib/admissions/source-lead-report";
import {
  requireAdmissionsReportsViewer,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isServiceRoleConfigured } from "@/server/db/service-role-client";
import {
  applyLeadReadAccess,
  loadServiceLeadReadAccess,
} from "@/server/services/admissions/lead-read-access";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import {
  ADMISSION_LEAD_CALL_OUTCOMES,
  ADMISSION_LEAD_SOURCES,
  ADMISSION_LEAD_STATUSES,
  admissionLeadSourceLabel,
} from "@/types/admissions";
import type {
  AdmissionsReportCallHistoryItem,
  AdmissionsReportResult,
  AdmissionsReportRow,
} from "@/server/services/admissions/reporting/types";

const PAGE_CONCURRENCY = 6;
const CHUNK_CONCURRENCY = 4;
const CALL_RANGE_SCAN_THRESHOLD = 600;
const FAST_SUMMARY_HYDRATION_LIMIT = 5_000;
const SOURCE_LEAD_CACHE_TTL_MS = 45_000;

const sourceLeadReportCache = new Map<
  string,
  { at: number; result: AdmissionsReportResult<"SOURCE_LEAD"> }
>();

type DbClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;
type LeadReadAccess = Awaited<ReturnType<typeof loadServiceLeadReadAccess>>;

type SlimLead = {
  id: string;
  first_name: string | null;
  middle_name: string | null;
  last_name: string | null;
  mobile: string | null;
  email: string | null;
  source: string | null;
  primary_source_id: string | null;
  status: string;
  created_at: string;
  assigned_to_user_id: string | null;
  programme_id: string | null;
  next_follow_up_at: string | null;
  converted_application_id: string | null;
};

type MinimalSummaryLead = {
  id: string;
  status: string;
  next_follow_up_at: string | null;
  converted_application_id: string | null;
};

type SourceCatalogueRow = {
  id: string;
  code: string;
  name: string;
};

type RawCallRow = {
  id: string;
  lead_id: string;
  outcome: string;
  remarks: string | null;
  called_at: string;
  staff_user_id: string | null;
};

export type SourceLeadFilterOptions = {
  sources: Array<{ code: string; name: string }>;
  callStatuses: Array<{ value: string; label: string }>;
  leadStatuses: Array<{ value: string; label: string }>;
};

export type SourceLeadPreparedRow = {
  lead: SlimLead;
  sourceCode: string;
  sourceLabel: string;
  programme: string;
  assignedTo: string;
  applicationStatus: string | null;
  attemptCount: number;
  latest: SourceLeadCallSnapshot | null;
  calls: SourceLeadCallSnapshot[];
};

export type SourceLeadDataset = {
  filters: AdmissionsReportFilters;
  dateRange: AdmissionsResolvedDateRange;
  callDateRange: AdmissionsResolvedDateRange | null;
  timeZone: string;
  rows: SourceLeadPreparedRow[];
  historyCallsByLead: Map<string, SourceLeadCallSnapshot[]>;
  staffNames: Map<string, string>;
};

type ResolvedScopeContext = {
  ctx: AdmissionsAccessContext;
  institutionId: string;
  filters: AdmissionsReportFilters;
  timeZone: string;
  dateRange: AdmissionsResolvedDateRange;
  callDateRange: AdmissionsResolvedDateRange | null;
  counsellorIds: string[] | null;
  authenticated: DbClient;
  leadAccess: LeadReadAccess | null;
  readClient: DbClient;
  cycleOfferingIds: string[] | null;
  sourceCodes: string[];
  sourceIds: string[];
  empty: boolean;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function reportCacheKey(
  ctx: AdmissionsAccessContext,
  filters: AdmissionsReportFilters,
  exportAll: boolean,
): string {
  return JSON.stringify({
    inst: ctx.session.user.institution_id,
    actor: ctx.session.user.id,
    role: ctx.admissionsRole ?? "",
    team: ctx.canViewTeamReports,
    unassigned: ctx.canViewUnassignedLeads,
    exportAll,
    filters,
  });
}

function readCachedReport(key: string): AdmissionsReportResult<"SOURCE_LEAD"> | null {
  const hit = sourceLeadReportCache.get(key);
  if (!hit || Date.now() - hit.at > SOURCE_LEAD_CACHE_TTL_MS) return null;
  return hit.result;
}

function writeCachedReport(
  key: string,
  result: AdmissionsReportResult<"SOURCE_LEAD">,
): AdmissionsReportResult<"SOURCE_LEAD"> {
  if (sourceLeadReportCache.size > 200) {
    const now = Date.now();
    for (const [k, entry] of sourceLeadReportCache.entries()) {
      if (now - entry.at > SOURCE_LEAD_CACHE_TTL_MS) sourceLeadReportCache.delete(k);
    }
  }
  sourceLeadReportCache.set(key, { at: Date.now(), result });
  return result;
}

export function invalidateSourceLeadReportCache(institutionId: string): void {
  if (!institutionId) return;
  const marker = `"inst":"${institutionId}"`;
  for (const key of sourceLeadReportCache.keys()) {
    if (key.includes(marker)) sourceLeadReportCache.delete(key);
  }
}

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

function displayName(row: {
  first_name?: string | null;
  middle_name?: string | null;
  last_name?: string | null;
}): string {
  return [row.first_name, row.middle_name, row.last_name].filter(Boolean).join(" ") || "—";
}

function dash(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  return text.length > 0 ? text : "—";
}

function throwQueryError(error: { code?: string; message?: string } | null, phase: string): never {
  logger.error("Source-wise lead report query failed", {
    phase,
    code: error?.code ?? "UNKNOWN",
  });
  if (
    error?.code === "57014" ||
    /canceling statement due to statement timeout/i.test(error?.message ?? "")
  ) {
    throw new AppError(
      "INTERNAL_ERROR",
      "This report is taking too long under current load. Please narrow the date range and retry.",
    );
  }
  throw new AppError("INTERNAL_ERROR");
}

function resolveCounsellorScope(
  ctx: AdmissionsAccessContext,
  filters: AdmissionsReportFilters,
): string[] | null {
  const requested = resolveCounsellorFilterIds(filters);
  if (ctx.canViewTeamReports) return requested.length > 0 ? requested : null;
  if (requested.some((id) => id !== ctx.session.user.id)) {
    throw new AppError("FORBIDDEN", "You can only view your own report.");
  }
  return [ctx.session.user.id];
}

function applyScopeFilter<
  T extends {
    in(column: string, values: string[]): T;
    is(column: string, value: null): T;
    or(filters: string): T;
  },
>(query: T, access: LeadReadAccess | null): T {
  if (!access) return query;
  if (!access.includeUnscoped) return query.in("scope_id", access.scopeIds);
  if (access.scopeIds.length === 0) return query.is("scope_id", null);
  return query.or(`scope_id.is.null,scope_id.in.(${access.scopeIds.join(",")})`);
}

async function paginateAll<T>(
  fetchPage: (
    from: number,
    to: number,
  ) => PromiseLike<{
    data: unknown[] | null;
    error: { code?: string; message?: string } | null;
    count?: number | null;
  }>,
  phase: string,
): Promise<T[]> {
  const first = await fetchPage(0, SOURCE_LEAD_QUERY_CHUNK - 1);
  if (first.error) throwQueryError(first.error, phase);
  const rows = [...((first.data ?? []) as T[])];
  const total = first.count ?? rows.length;
  if (rows.length >= total || rows.length < SOURCE_LEAD_QUERY_CHUNK) return rows;

  const offsets: number[] = [];
  for (let from = SOURCE_LEAD_QUERY_CHUNK; from < total; from += SOURCE_LEAD_QUERY_CHUNK) {
    offsets.push(from);
  }
  for (let i = 0; i < offsets.length; i += PAGE_CONCURRENCY) {
    const batch = offsets.slice(i, i + PAGE_CONCURRENCY);
    const pages = await Promise.all(
      batch.map((from) => fetchPage(from, from + SOURCE_LEAD_QUERY_CHUNK - 1)),
    );
    for (const page of pages) {
      if (page.error) throwQueryError(page.error, phase);
      rows.push(...((page.data ?? []) as T[]));
    }
  }
  return rows;
}

async function chunkIn<T>(
  ids: string[],
  fetchChunk: (
    chunk: string[],
  ) => PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>,
  phase: string,
): Promise<T[]> {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += SOURCE_LEAD_IN_CHUNK) {
    chunks.push(unique.slice(i, i + SOURCE_LEAD_IN_CHUNK));
  }
  const out: T[] = [];
  for (let i = 0; i < chunks.length; i += CHUNK_CONCURRENCY) {
    const wave = chunks.slice(i, i + CHUNK_CONCURRENCY);
    const results = await Promise.all(wave.map((chunk) => fetchChunk(chunk)));
    for (const { data, error } of results) {
      if (error) throwQueryError(error, phase);
      if (Array.isArray(data)) out.push(...(data as T[]));
    }
  }
  return out;
}

async function resolveOfferingIdsForCycle(
  supabase: DbClient,
  institutionId: string,
  cycleId: string | null,
): Promise<string[] | null> {
  if (!cycleId) return null;
  const { data: intakes, error: intakeError } = await supabase
    .from("admission_intakes")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("admission_cycle_id", cycleId);
  if (intakeError) throwQueryError(intakeError, "cycle-intakes");
  const intakeIds = (intakes ?? []).map((row) => row.id as string);
  if (intakeIds.length === 0) return [];
  const { data: offerings, error: offeringError } = await supabase
    .from("admission_program_offerings")
    .select("id")
    .eq("institution_id", institutionId)
    .in("admission_intake_id", intakeIds);
  if (offeringError) throwQueryError(offeringError, "cycle-offerings");
  return (offerings ?? []).map((row) => row.id as string);
}

function applyIdFilter<
  T extends { eq: (c: string, v: string) => T; in: (c: string, v: string[]) => T },
>(query: T, column: string, ids: string[]): T {
  if (ids.length === 0) return query;
  return ids.length === 1 ? query.eq(column, ids[0]) : query.in(column, ids);
}

function sanitizeSourceCodes(codes: string[]): string[] {
  return codes
    .map((code) => code.trim().toUpperCase())
    .filter((code) => /^[A-Z0-9][A-Z0-9_\-]{0,63}$/.test(code));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function applyLeadBaseFilters(query: any, scope: ResolvedScopeContext): any {
  let q = query
    .eq("institution_id", scope.institutionId)
    .is("deleted_at", null)
    .gte("created_at", scope.dateRange.fromIso)
    .lte("created_at", scope.dateRange.toIso);
  if (scope.leadAccess) q = applyLeadReadAccess(q, scope.leadAccess);
  if (scope.counsellorIds) q = applyIdFilter(q, "assigned_to_user_id", scope.counsellorIds);
  q = applyIdFilter(q, "programme_id", resolveProgrammeFilterIds(scope.filters));
  if (scope.filters.offeringId) q = q.eq("admission_program_offering_id", scope.filters.offeringId);
  if (scope.filters.leadStatus) q = q.eq("status", scope.filters.leadStatus);
  if (scope.cycleOfferingIds) q = q.in("admission_program_offering_id", scope.cycleOfferingIds);
  if (!scope.ctx.canViewUnassignedLeads) q = q.not("assigned_to_user_id", "is", null);
  if (scope.sourceCodes.length > 0) {
    const codeList = scope.sourceCodes.join(",");
    if (scope.sourceIds.length > 0) {
      q = q.or(`source.in.(${codeList}),primary_source_id.in.(${scope.sourceIds.join(",")})`);
    } else {
      q = q.in("source", scope.sourceCodes);
    }
  }
  return q;
}

async function resolveScopeContext(rawFilters: unknown): Promise<ResolvedScopeContext> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const institutionId = ctx.session.user.institution_id;
  const filters = parseReportingFilters(
    rawFilters instanceof URLSearchParams ? rawFilters : toRawFilterRecord(rawFilters),
  );
  const timeZone = (await getInstitutionTimezone(institutionId)) || "Asia/Kolkata";
  const dateRange = resolveReportingDateRange(filters, new Date(), timeZone);
  const callDateRange = resolveCallActivityDateRange(filters, new Date(), timeZone);
  const counsellorIds = resolveCounsellorScope(ctx, filters);

  const authenticated = await createAuthenticatedServerClient();
  const leadAccess = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(institutionId, ctx.session.user.id).catch(() => null)
    : null;
  const readClient = (leadAccess?.supabase ?? authenticated) as DbClient;

  if (leadAccess?.empty) {
    return {
      ctx,
      institutionId,
      filters,
      timeZone,
      dateRange,
      callDateRange,
      counsellorIds,
      authenticated,
      leadAccess,
      readClient,
      cycleOfferingIds: null,
      sourceCodes: [],
      sourceIds: [],
      empty: true,
    };
  }

  const sourceCodes = sanitizeSourceCodes(resolveSourceFilterCodes(filters));
  const [cycleOfferingIds, sourceRows] = await Promise.all([
    resolveOfferingIdsForCycle(authenticated, institutionId, filters.cycleId),
    sourceCodes.length > 0
      ? readClient
          .from("admission_lead_sources")
          .select("id, code")
          .eq("institution_id", institutionId)
          .in("code", sourceCodes)
          .then(({ data, error }) => {
            if (error) throwQueryError(error, "source-ids");
            return (data ?? []) as Array<{ id: string; code: string }>;
          })
      : Promise.resolve([] as Array<{ id: string; code: string }>),
  ]);

  if (cycleOfferingIds && cycleOfferingIds.length === 0) {
    return {
      ctx,
      institutionId,
      filters,
      timeZone,
      dateRange,
      callDateRange,
      counsellorIds,
      authenticated,
      leadAccess,
      readClient,
      cycleOfferingIds,
      sourceCodes,
      sourceIds: [],
      empty: true,
    };
  }

  return {
    ctx,
    institutionId,
    filters,
    timeZone,
    dateRange,
    callDateRange,
    counsellorIds,
    authenticated,
    leadAccess,
    readClient,
    cycleOfferingIds,
    sourceCodes,
    sourceIds: sourceRows.map((row) => row.id),
    empty: false,
  };
}

/**
 * Fetches calls for a set of lead IDs using the optimal indexed access path:
 * - For <= 600 leads (including single-page loads): parallel `.in("lead_id", ...)`
 *   on the `(lead_id, called_at DESC)` index.
 * - For > 600 leads (large exports / lakh-scale ranges): single indexed range scan
 *   on `(institution_id, called_at DESC)` starting at `max(dateRange.fromIso, callDateRange.fromIso)`
 *   (a lead cannot have calls logged before its own creation timestamp), filtered
 *   in-memory to `visibleLeadIds`.
 */
async function fetchCallsForLeads(
  scope: ResolvedScopeContext,
  leadIds: string[],
  columns: "full" | "summary" = "full",
): Promise<SourceLeadCallSnapshot[]> {
  if (leadIds.length === 0) return [];
  const visibleLeadIds = new Set(leadIds);
  const selectCols =
    columns === "full"
      ? "id, lead_id, outcome, remarks, called_at, staff_user_id"
      : "id, lead_id, outcome, called_at";

  let rawRows: RawCallRow[] = [];
  if (leadIds.length <= CALL_RANGE_SCAN_THRESHOLD) {
    const chunks: string[][] = [];
    for (let i = 0; i < leadIds.length; i += SOURCE_LEAD_IN_CHUNK) {
      chunks.push(leadIds.slice(i, i + SOURCE_LEAD_IN_CHUNK));
    }
    for (let i = 0; i < chunks.length; i += CHUNK_CONCURRENCY) {
      const wave = chunks.slice(i, i + CHUNK_CONCURRENCY);
      const wavePages = await Promise.all(
        wave.map((chunk) =>
          paginateAll<RawCallRow>((from, to) => {
            let query = scope.readClient
              .from("admission_lead_calls")
              .select(selectCols, { count: "exact" })
              .eq("institution_id", scope.institutionId)
              .in("lead_id", chunk)
              .order("called_at", { ascending: false })
              .order("id", { ascending: false })
              .range(from, to);
            query = applyScopeFilter(query, scope.leadAccess);
            if (scope.callDateRange) {
              query = query
                .gte("called_at", scope.callDateRange.fromIso)
                .lte("called_at", scope.callDateRange.toIso);
            }
            return query;
          }, "calls-by-lead"),
        ),
      );
      for (const page of wavePages) rawRows.push(...page);
    }
  } else {
    const effectiveFrom =
      scope.callDateRange && scope.callDateRange.fromIso > scope.dateRange.fromIso
        ? scope.callDateRange.fromIso
        : scope.dateRange.fromIso;
    const effectiveTo = scope.callDateRange?.toIso ?? null;

    rawRows = await paginateAll<RawCallRow>((from, to) => {
      let query = scope.readClient
        .from("admission_lead_calls")
        .select(selectCols, { count: "exact" })
        .eq("institution_id", scope.institutionId)
        .gte("called_at", effectiveFrom)
        .order("called_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
      query = applyScopeFilter(query, scope.leadAccess);
      if (effectiveTo) {
        query = query.lte("called_at", effectiveTo);
      }
      return query;
    }, "calls-by-range");
  }

  const calls: SourceLeadCallSnapshot[] = [];
  for (const row of rawRows) {
    if (!visibleLeadIds.has(row.lead_id)) continue;
    if (!callFallsInRange(row.called_at, scope.callDateRange)) continue;
    calls.push({
      id: row.id,
      leadId: row.lead_id,
      outcome: row.outcome,
      remarks: columns === "full" ? (row.remarks ?? null) : null,
      calledAt: row.called_at,
      staffUserId: columns === "full" ? (row.staff_user_id ?? null) : null,
    });
  }
  return calls;
}

async function hydrateLeads(
  scope: ResolvedScopeContext,
  slimLeads: SlimLead[],
  calls: SourceLeadCallSnapshot[],
  applyPostCallFilters: boolean,
): Promise<{
  rows: SourceLeadPreparedRow[];
  historyCallsByLead: Map<string, SourceLeadCallSnapshot[]>;
  staffNames: Map<string, string>;
}> {
  const callsByLead = new Map<string, SourceLeadCallSnapshot[]>();
  for (const call of calls) {
    const list = callsByLead.get(call.leadId) ?? [];
    list.push(call);
    callsByLead.set(call.leadId, list);
  }
  const aggregates = aggregateCallsByLead(calls);

  const filteredLeads = applyPostCallFilters
    ? slimLeads.filter((lead) => {
        const aggregate = aggregates.get(lead.id) ?? { attemptCount: 0, latest: null };
        if (scope.filters.contactedState === "CONTACTED" && aggregate.attemptCount === 0) {
          return false;
        }
        if (scope.filters.contactedState === "NOT_CONTACTED" && aggregate.attemptCount > 0) {
          return false;
        }
        if (scope.filters.callStatus && (aggregate.latest?.outcome ?? "") !== scope.filters.callStatus) {
          return false;
        }
        return true;
      })
    : slimLeads;

  const applicationIds = filteredLeads
    .map((lead) => lead.converted_application_id)
    .filter((id): id is string => Boolean(id));
  const programmeIds = [
    ...new Set(filteredLeads.map((lead) => lead.programme_id).filter((id): id is string => Boolean(id))),
  ];
  const assigneeIds = [
    ...new Set(
      filteredLeads
        .map((lead) => lead.assigned_to_user_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const visibleIds = new Set(filteredLeads.map((lead) => lead.id));
  const staffIds = [
    ...new Set([
      ...assigneeIds,
      ...calls
        .filter((call) => visibleIds.has(call.leadId))
        .map((call) => call.staffUserId)
        .filter((id): id is string => Boolean(id)),
    ]),
  ];
  const primarySourceIds = [
    ...new Set(
      filteredLeads
        .map((lead) => lead.primary_source_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const [applications, programmes, staff, sources] = await Promise.all([
    chunkIn<{ id: string; status: string }>(
      applicationIds,
      (chunk) =>
        scope.readClient
          .from("admission_applications")
          .select("id, status")
          .eq("institution_id", scope.institutionId)
          .in("id", chunk),
      "applications",
    ),
    chunkIn<{ id: string; code: string; name: string }>(
      programmeIds,
      (chunk) => scope.authenticated.from("programmes").select("id, code, name").in("id", chunk),
      "programmes",
    ),
    chunkIn<{ id: string; full_name: string }>(
      staffIds,
      (chunk) => scope.authenticated.from("users").select("id, full_name").in("id", chunk),
      "staff",
    ),
    chunkIn<SourceCatalogueRow>(
      primarySourceIds,
      (chunk) =>
        scope.readClient
          .from("admission_lead_sources")
          .select("id, code, name")
          .eq("institution_id", scope.institutionId)
          .in("id", chunk),
      "primary-sources",
    ),
  ]);

  const applicationStatusById = new Map(applications.map((row) => [row.id, row.status]));
  const programmeById = new Map(programmes.map((row) => [row.id, row]));
  const staffNames = new Map(staff.map((row) => [row.id, row.full_name]));
  const sourceById = new Map(sources.map((row) => [row.id, row]));

  const prepared: SourceLeadPreparedRow[] = filteredLeads.map((lead) => {
    const aggregate = aggregates.get(lead.id) ?? { attemptCount: 0, latest: null };
    const catalogue = lead.primary_source_id ? sourceById.get(lead.primary_source_id) : undefined;
    const sourceCode = (catalogue?.code || lead.source || "OTHER").toUpperCase();
    const programme = lead.programme_id ? programmeById.get(lead.programme_id) : undefined;
    return {
      lead,
      sourceCode,
      sourceLabel: sourceDisplayLabel(sourceCode, catalogue?.name),
      programme: programme ? `${programme.code} · ${programme.name}` : "—",
      assignedTo: lead.assigned_to_user_id
        ? (staffNames.get(lead.assigned_to_user_id) ?? "Assigned")
        : "Unassigned",
      applicationStatus: lead.converted_application_id
        ? (applicationStatusById.get(lead.converted_application_id) ?? null)
        : null,
      attemptCount: aggregate.attemptCount,
      latest: aggregate.latest,
      calls: (callsByLead.get(lead.id) ?? []).slice().sort(compareCallsNewestFirst),
    };
  });

  return { rows: prepared, historyCallsByLead: callsByLead, staffNames };
}

/**
 * Fast summary calculator for the paginated on-screen path when no post-call
 * filter (`contactedState` / `callStatus`) is active.
 * - For <= 5,000 matching leads: fetches slim 4-column lead metadata + indexed
 *   call-range scan + application statuses for exact counts in < 500ms.
 * - For > 5,000 matching leads (lakh-scale): avoids hydrating 100k+ lead rows
 *   into Node memory by running parallel indexed `head: true` lead counts and a
 *   single indexed `(institution_id, called_at)` call scan.
 */
async function computeFastSummaryCounts(
  scope: ResolvedScopeContext,
  totalLeads: number,
): Promise<SourceLeadSummaryCounts> {
  if (totalLeads === 0) {
    return {
      totalLeads: 0,
      contactedLeads: 0,
      notContactedLeads: 0,
      interestedLeads: 0,
      notInterestedLeads: 0,
      followUpPending: 0,
      applicationsSubmitted: 0,
      totalCallAttempts: 0,
    };
  }

  if (totalLeads <= FAST_SUMMARY_HYDRATION_LIMIT) {
    const slimRows = await paginateAll<MinimalSummaryLead>((from, to) => {
      const q = applyLeadBaseFilters(
        scope.readClient
          .from("admission_leads")
          .select("id, status, next_follow_up_at, converted_application_id", { count: "exact" }),
        scope,
      )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
      return q;
    }, "summary-leads");

    const leadIds = slimRows.map((row) => row.id);
    const applicationIds = slimRows
      .map((row) => row.converted_application_id)
      .filter((id): id is string => Boolean(id));

    const [calls, applications] = await Promise.all([
      fetchCallsForLeads(scope, leadIds, "summary"),
      chunkIn<{ id: string; status: string }>(
        applicationIds,
        (chunk) =>
          scope.readClient
            .from("admission_applications")
            .select("id, status")
            .eq("institution_id", scope.institutionId)
            .in("id", chunk),
        "summary-applications",
      ),
    ]);
    const aggregates = aggregateCallsByLead(calls);
    const appStatusById = new Map(applications.map((row) => [row.id, row.status]));

    return summarizeSourceLeads(
      slimRows.map((row) => {
        const agg = aggregates.get(row.id) ?? { attemptCount: 0, latest: null };
        return {
          leadStatus: row.status,
          nextFollowUpAt: row.next_follow_up_at,
          applicationStatus: row.converted_application_id
            ? (appStatusById.get(row.converted_application_id) ?? null)
            : null,
          attemptCount: agg.attemptCount,
          latestOutcome: agg.latest?.outcome ?? null,
        };
      }),
    );
  }

  // Lakh-scale fast path: parallel indexed head counts + single indexed call-range scan.
  const effectiveCallFrom =
    scope.callDateRange && scope.callDateRange.fromIso > scope.dateRange.fromIso
      ? scope.callDateRange.fromIso
      : scope.dateRange.fromIso;
  const effectiveCallTo = scope.callDateRange?.toIso ?? null;

  const [followUpRes, notInterestedRes, convertedRes, callRows] = await Promise.all([
    applyLeadBaseFilters(
      scope.readClient.from("admission_leads").select("id", { count: "exact", head: true }),
      scope,
    ).not("next_follow_up_at", "is", null),
    applyLeadBaseFilters(
      scope.readClient.from("admission_leads").select("id", { count: "exact", head: true }),
      scope,
    ).eq("status", "NOT_INTERESTED"),
    applyLeadBaseFilters(
      scope.readClient.from("admission_leads").select("id", { count: "exact", head: true }),
      scope,
    ).not("converted_application_id", "is", null),
    paginateAll<{ id: string; lead_id: string; outcome: string; called_at: string }>((from, to) => {
      let query = scope.readClient
        .from("admission_lead_calls")
        .select("id, lead_id, outcome, called_at", { count: "exact" })
        .eq("institution_id", scope.institutionId)
        .gte("called_at", effectiveCallFrom)
        .order("called_at", { ascending: false })
        .order("id", { ascending: false })
        .range(from, to);
      query = applyScopeFilter(query, scope.leadAccess);
      if (effectiveCallTo) query = query.lte("called_at", effectiveCallTo);
      if (scope.counsellorIds && scope.counsellorIds.length > 0) {
        query = applyIdFilter(query, "staff_user_id", scope.counsellorIds);
      }
      return query;
    }, "summary-calls-range"),
  ]);

  if (followUpRes.error) throwQueryError(followUpRes.error, "summary-followup-count");
  if (notInterestedRes.error) throwQueryError(notInterestedRes.error, "summary-not-interested-count");
  if (convertedRes.error) throwQueryError(convertedRes.error, "summary-converted-count");

  const calls: SourceLeadCallSnapshot[] = callRows.map((row) => ({
    id: row.id,
    leadId: row.lead_id,
    outcome: row.outcome,
    remarks: null,
    calledAt: row.called_at,
    staffUserId: null,
  }));
  const aggregates = aggregateCallsByLead(calls);

  let contactedLeads = 0;
  let interestedLeads = 0;
  let notInterestedByCall = 0;
  for (const agg of aggregates.values()) {
    if (agg.attemptCount > 0) contactedLeads += 1;
    if (agg.latest?.outcome === "INTERESTED") interestedLeads += 1;
    if (agg.latest?.outcome === "NOT_INTERESTED") notInterestedByCall += 1;
  }
  const boundedContacted = Math.min(totalLeads, contactedLeads);

  return {
    totalLeads,
    contactedLeads: boundedContacted,
    notContactedLeads: Math.max(0, totalLeads - boundedContacted),
    interestedLeads: Math.min(boundedContacted, interestedLeads),
    notInterestedLeads: Math.max(notInterestedRes.count ?? 0, notInterestedByCall),
    followUpPending: followUpRes.count ?? 0,
    applicationsSubmitted: convertedRes.count ?? 0,
    totalCallAttempts: calls.length,
  };
}

export async function listSourceLeadFilterOptions(): Promise<SourceLeadFilterOptions> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const { data: catalogue, error: sourceError } = await supabase
    .from("admission_lead_sources")
    .select("id, code, name")
    .eq("institution_id", institutionId)
    .order("name");
  if (sourceError) throwQueryError(sourceError, "source-catalogue");

  const sourceMap = new Map<string, string>();
  for (const code of ADMISSION_LEAD_SOURCES) {
    sourceMap.set(code, admissionLeadSourceLabel(code));
  }
  for (const row of (catalogue ?? []) as SourceCatalogueRow[]) {
    if (row.code) {
      const normalized = row.code.trim().toUpperCase();
      if (normalized) sourceMap.set(normalized, row.name?.trim() || admissionLeadSourceLabel(normalized));
    }
  }

  const outcomeSet = new Set<string>(ADMISSION_LEAD_CALL_OUTCOMES);

  return {
    sources: [...sourceMap.entries()]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    callStatuses: [...outcomeSet]
      .sort()
      .map((value) => ({ value, label: callOutcomeLabel(value) })),
    leadStatuses: ADMISSION_LEAD_STATUSES.map((value) => ({
      value,
      label: leadStatusLabel(value),
    })),
  };
}

async function loadDataset(rawFilters: unknown): Promise<SourceLeadDataset> {
  const scope = await resolveScopeContext(rawFilters);
  if (scope.empty) {
    return {
      filters: scope.filters,
      dateRange: scope.dateRange,
      callDateRange: scope.callDateRange,
      timeZone: scope.timeZone,
      rows: [],
      historyCallsByLead: new Map(),
      staffNames: new Map(),
    };
  }

  const slimLeads = await paginateAll<SlimLead>((from, to) => {
    return applyLeadBaseFilters(
      scope.readClient
        .from("admission_leads")
        .select(
          "id, first_name, middle_name, last_name, mobile, email, source, primary_source_id, status, created_at, assigned_to_user_id, programme_id, next_follow_up_at, converted_application_id",
          { count: "exact" },
        ),
      scope,
    )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
  }, "leads");

  const leadIds = slimLeads.map((lead) => lead.id);
  const calls = await fetchCallsForLeads(scope, leadIds, "full");
  const { rows, historyCallsByLead, staffNames } = await hydrateLeads(
    scope,
    slimLeads,
    calls,
    true,
  );

  return {
    filters: scope.filters,
    dateRange: scope.dateRange,
    callDateRange: scope.callDateRange,
    timeZone: scope.timeZone,
    rows,
    historyCallsByLead,
    staffNames,
  };
}

function toDisplayRow(
  row: SourceLeadPreparedRow,
  timeZone: string,
  staffNames?: Map<string, string>,
): AdmissionsReportRow {
  const fmt = (iso: string) => formatDisplayDateTime(iso, { timeZone });
  return {
    name: displayName(row.lead),
    mobile: dash(row.lead.mobile),
    email: dash(row.lead.email),
    source: row.sourceLabel,
    programme: row.programme,
    createdAt: formatDisplayDateTime(row.lead.created_at, { timeZone }),
    assignedTo: row.assignedTo,
    leadStatus: leadStatusLabel(row.lead.status),
    latestCallStatus: row.latest ? callOutcomeLabel(row.latest.outcome) : "Not Contacted",
    latestFeedback: formatLeadFeedback(row.latest),
    completeCallHistory: formatCompleteCallHistory(row.calls, fmt, staffNames),
    lastCallAt: row.latest ? formatDisplayDateTime(row.latest.calledAt, { timeZone }) : "—",
    callAttempts: row.attemptCount,
    nextFollowUpAt: row.lead.next_follow_up_at
      ? formatDisplayDateTime(row.lead.next_follow_up_at, { timeZone })
      : "—",
    applicationStatus: applicationStatusLabel(row.applicationStatus),
  };
}

function toCallHistoryItems(
  row: SourceLeadPreparedRow,
  timeZone: string,
  staffNames: Map<string, string>,
): AdmissionsReportCallHistoryItem[] {
  return row.calls.map((call) => ({
    id: call.id,
    calledAt: formatDisplayDateTime(call.calledAt, { timeZone }),
    status: callOutcomeLabel(call.outcome),
    remarks: (call.remarks ?? "").trim() || "—",
    counsellor: call.staffUserId ? (staffNames.get(call.staffUserId) ?? "—") : "—",
  }));
}

export async function loadSourceLeadDataset(rawFilters: unknown = {}): Promise<SourceLeadDataset> {
  return loadDataset(rawFilters);
}

export async function getSourceLeadReport(
  rawFilters: unknown = {},
  options: { exportAll?: boolean } = {},
): Promise<AdmissionsReportResult<"SOURCE_LEAD">> {
  const startedAt = Date.now();
  const scope = await resolveScopeContext(rawFilters);
  const exportAll = Boolean(options.exportAll);
  const cacheKey = reportCacheKey(scope.ctx, scope.filters, exportAll);
  if (!exportAll) {
    const cached = readCachedReport(cacheKey);
    if (cached) return cached;
  }

  const callLabel = scope.callDateRange
    ? ` · Call activity: ${scope.callDateRange.label}`
    : " · Call activity: All recorded calls";
  const dateRangeLabel = `Lead created: ${scope.dateRange.label}${callLabel}`;

  if (scope.empty) {
    const emptyResult: AdmissionsReportResult<"SOURCE_LEAD"> = {
      reportId: "SOURCE_LEAD",
      title: "Source-wise Lead Report",
      dateRangeLabel,
      columns: [...SOURCE_LEAD_SUMMARY_COLUMNS],
      rows: [],
      summary: sourceLeadSummaryStats(summarizeSourceLeads([])),
      appliedFilters: { ...scope.filters, page: 1 },
      truncated: false,
      pagination: { page: 1, pageSize: scope.filters.pageSize, totalRows: 0 },
      callHistoryByRow: [],
    };
    return exportAll ? emptyResult : writeCachedReport(cacheKey, emptyResult);
  }

  // Fast-path paginated on-screen view when no post-call filter requires scanning all leads.
  const canUseFastPaginatedPath =
    !exportAll && !scope.filters.contactedState && !scope.filters.callStatus;

  if (canUseFastPaginatedPath) {
    const pageSize = scope.filters.pageSize;
    const requestedPage = scope.filters.page;
    const start = (requestedPage - 1) * pageSize;

    const { data: pageLeadData, error: pageError, count: exactCount } = await applyLeadBaseFilters(
      scope.readClient
        .from("admission_leads")
        .select(
          "id, first_name, middle_name, last_name, mobile, email, source, primary_source_id, status, created_at, assigned_to_user_id, programme_id, next_follow_up_at, converted_application_id",
          { count: "exact" },
        ),
      scope,
    )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(start, start + pageSize - 1);

    if (pageError) throwQueryError(pageError, "leads-page");
    let pageLeads = (pageLeadData ?? []) as SlimLead[];
    const totalRows = exactCount ?? pageLeads.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    const page = Math.min(requestedPage, totalPages);

    if (page !== requestedPage && totalRows > 0) {
      const clampedStart = (page - 1) * pageSize;
      const { data: retryData, error: retryError } = await applyLeadBaseFilters(
        scope.readClient
          .from("admission_leads")
          .select(
            "id, first_name, middle_name, last_name, mobile, email, source, primary_source_id, status, created_at, assigned_to_user_id, programme_id, next_follow_up_at, converted_application_id",
          ),
        scope,
      )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(clampedStart, clampedStart + pageSize - 1);
      if (retryError) throwQueryError(retryError, "leads-page-clamped");
      pageLeads = (retryData ?? []) as SlimLead[];
    }

    const pageLeadIds = pageLeads.map((lead) => lead.id);
    const [pageCalls, summaryCounts] = await Promise.all([
      fetchCallsForLeads(scope, pageLeadIds, "full"),
      computeFastSummaryCounts(scope, totalRows),
    ]);

    const { rows: hydratedPage, staffNames } = await hydrateLeads(
      scope,
      pageLeads,
      pageCalls,
      false,
    );

    const result: AdmissionsReportResult<"SOURCE_LEAD"> = {
      reportId: "SOURCE_LEAD",
      title: "Source-wise Lead Report",
      dateRangeLabel,
      columns: [...SOURCE_LEAD_SUMMARY_COLUMNS],
      rows: hydratedPage.map((row) => toDisplayRow(row, scope.timeZone, staffNames)),
      summary: sourceLeadSummaryStats(summaryCounts),
      appliedFilters: { ...scope.filters, page },
      truncated: false,
      pagination: { page, pageSize, totalRows },
      callHistoryByRow: hydratedPage.map((row) =>
        toCallHistoryItems(row, scope.timeZone, staffNames),
      ),
    };
    const durationMs = Date.now() - startedAt;
    if (durationMs >= 2000) {
      logger.warn("Admissions report slow", {
        reportId: "SOURCE_LEAD",
        durationMs,
        rowCount: hydratedPage.length,
        totalRows,
      });
    }
    return writeCachedReport(cacheKey, result);
  }

  // Full dataset path (for exports or when post-call filters contactedState / callStatus are active).
  const dataset = await loadDataset(rawFilters);
  const summary = summarizeSourceLeads(
    dataset.rows.map((row) => ({
      leadStatus: row.lead.status,
      nextFollowUpAt: row.lead.next_follow_up_at,
      applicationStatus: row.applicationStatus,
      attemptCount: row.attemptCount,
      latestOutcome: row.latest?.outcome ?? null,
    })),
  );
  const pageSize = dataset.filters.pageSize;
  const totalRows = dataset.rows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.min(dataset.filters.page, totalPages);
  const start = (page - 1) * pageSize;
  const pageRows = exportAll ? dataset.rows : dataset.rows.slice(start, start + pageSize);

  const result: AdmissionsReportResult<"SOURCE_LEAD"> = {
    reportId: "SOURCE_LEAD",
    title: "Source-wise Lead Report",
    dateRangeLabel,
    columns: [...SOURCE_LEAD_SUMMARY_COLUMNS],
    rows: pageRows.map((row) => toDisplayRow(row, dataset.timeZone, dataset.staffNames)),
    summary: sourceLeadSummaryStats(summary),
    appliedFilters: { ...dataset.filters, page },
    truncated: false,
    pagination: { page, pageSize, totalRows },
    callHistoryByRow: exportAll
      ? undefined
      : pageRows.map((row) => toCallHistoryItems(row, dataset.timeZone, dataset.staffNames)),
  };
  const durationMs = Date.now() - startedAt;
  if (durationMs >= 2000) {
    logger.warn("Admissions report slow", {
      reportId: "SOURCE_LEAD",
      durationMs,
      rowCount: pageRows.length,
      totalRows,
    });
  }
  return exportAll ? result : writeCachedReport(cacheKey, result);
}

export function sourceLeadDisplayRow(
  row: SourceLeadPreparedRow,
  timeZone: string,
  staffNames?: Map<string, string>,
): AdmissionsReportRow {
  return toDisplayRow(row, timeZone, staffNames);
}
