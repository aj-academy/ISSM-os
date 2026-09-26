import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { toCsv } from "@/lib/imports/csv";
import { logger } from "@/lib/logger/logger";
import {
  parseReportingFilters,
  resolveReportingDateRange,
  type AdmissionsReportFilters,
  type AdmissionsResolvedDateRange,
} from "@/lib/admissions/reporting-filters";
import {
  requireAdmissionsReportsViewer,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  buildFunnelStages,
  toConversionPercent,
  type FunnelCounts,
  type FunnelStage,
} from "@/server/services/admissions/reporting/metrics";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

type SupabaseClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

/** Row-level report tables cap out at this many rows to bound query cost. */
const MAX_REPORT_ROWS = 2000;

// ---------------------------------------------------------------------------
// Shared result shape
// ---------------------------------------------------------------------------

export const ADMISSIONS_REPORT_IDS = [
  "FUNNEL",
  "COUNSELLOR",
  "SOURCE",
  "PROGRAMME",
  "LEAD",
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
): Promise<{ filters: AdmissionsReportFilters; dateRange: AdmissionsResolvedDateRange }> {
  const filters = parseReportingFilters(toRawFilterRecord(rawFilters));
  const dateRange = resolveReportingDateRange(filters);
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
 * Resolves application ids matching a programme filter (leads/applications
 * have no direct FK chain to programmes other than through the offering).
 * Returns null when no programme filter is requested (no `.in()` needed).
 */
async function resolveApplicationIdsForProgramme(
  supabase: SupabaseClient,
  institutionId: string,
  programmeId: string | null,
): Promise<string[] | null> {
  if (!programmeId) return null;
  const { data, error } = await supabase
    .from("admission_applications")
    .select("id, admission_program_offerings!inner ( programme_id )")
    .eq("institution_id", institutionId)
    .eq("admission_program_offerings.programme_id", programmeId);
  if (error) {
    logger.error("Admissions reporting programme->application resolve failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []).map((row) => row.id as string);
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
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const applicationIds = await resolveApplicationIdsForProgramme(
    supabase,
    institutionId,
    filters.programmeId,
  );
  const noApplicationsForProgramme = filters.programmeId !== null && applicationIds?.length === 0;

  let leadsQuery = supabase
    .from("admission_leads")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso);
  if (filters.programmeId) leadsQuery = leadsQuery.eq("programme_id", filters.programmeId);
  if (filters.source) leadsQuery = leadsQuery.eq("source", filters.source);
  if (filters.leadStatus) leadsQuery = leadsQuery.eq("status", filters.leadStatus);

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
  if (applicationIds) applicationsQuery = applicationsQuery.in("id", applicationIds);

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

  const [leads, applications, eligible, interviewed, selected, offers, confirmed] =
    noApplicationsForProgramme
      ? [
          await leadsQuery,
          { count: 0 } as { count: number },
          { count: 0 } as { count: number },
          { count: 0 } as { count: number },
          { count: 0 } as { count: number },
          { count: 0 } as { count: number },
          { count: 0 } as { count: number },
        ]
      : await Promise.all([
          leadsQuery,
          applicationsQuery,
          eligibleQuery,
          interviewedQuery,
          selectedQuery,
          offersQuery,
          confirmedQuery,
        ]);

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
}

// ---------------------------------------------------------------------------
// 2. Counsellor Performance Report
// ---------------------------------------------------------------------------

export async function getCounsellorPerformanceReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const { data: staff, error: staffError } = await supabase
    .from("admissions_staff_memberships")
    .select("user_id, role_code, status, users!inner ( id, full_name, email, status )")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("role_code", ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "COUNSELLOR"]);
  if (staffError) throw new AppError("INTERNAL_ERROR");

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
    .filter(
      (row): row is { id: string; name: string } =>
        row !== null && (!scopedCounsellorId || row.id === scopedCounsellorId),
    );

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

  let leadsQuery = supabase
    .from("admission_leads")
    .select("id, assigned_to_user_id, status")
    .eq("institution_id", institutionId)
    .in("assigned_to_user_id", counsellorIds)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso);
  if (filters.programmeId) leadsQuery = leadsQuery.eq("programme_id", filters.programmeId);

  const followupsQuery = supabase
    .from("admission_lead_followups")
    .select("id, created_by, status")
    .eq("institution_id", institutionId)
    .in("created_by", counsellorIds)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso);

  const callsQuery = supabase
    .from("admission_lead_calls")
    .select("id, staff_user_id, outcome")
    .eq("institution_id", institutionId)
    .in("staff_user_id", counsellorIds)
    .gte("called_at", dateRange.fromIso)
    .lte("called_at", dateRange.toIso);

  const [{ data: leadRows, error: leadsError }, { data: followupRows, error: followupError }, { data: callRows, error: callError }] =
    await Promise.all([leadsQuery, followupsQuery, callsQuery]);
  if (leadsError || followupError || callError) throw new AppError("INTERNAL_ERROR");

  const rows: AdmissionsReportRow[] = counsellors.map((counsellor) => {
    const myLeads = (leadRows ?? []).filter((l) => l.assigned_to_user_id === counsellor.id);
    const myConverted = myLeads.filter((l) => l.status === "CONVERTED");
    const myFollowups = (followupRows ?? []).filter((f) => f.created_by === counsellor.id);
    const myCalls = (callRows ?? []).filter((c) => c.staff_user_id === counsellor.id);
    const connectedCalls = myCalls.filter((c) => c.outcome === "CONNECTED");
    return {
      counsellor: counsellor.name,
      assignedLeads: myLeads.length,
      convertedLeads: myConverted.length,
      conversionRate: toConversionPercent(myConverted.length, myLeads.length) ?? "—",
      followUpsLogged: myFollowups.length,
      callsLogged: myCalls.length,
      connectedCalls: connectedCalls.length,
    };
  });

  return {
    reportId: "COUNSELLOR",
    title: ADMISSIONS_REPORT_LABELS.COUNSELLOR,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "counsellor", label: "Counsellor" },
      { key: "assignedLeads", label: "Assigned Leads" },
      { key: "convertedLeads", label: "Converted" },
      { key: "conversionRate", label: "Conversion %" },
      { key: "followUpsLogged", label: "Follow-ups Logged" },
      { key: "callsLogged", label: "Calls Logged" },
      { key: "connectedCalls", label: "Connected Calls" },
    ],
    rows,
    summary: [
      { label: "Counsellors", value: rows.length },
      {
        label: "Total assigned leads",
        value: rows.reduce((sum, r) => sum + (r.assignedLeads as number), 0),
      },
    ],
    appliedFilters: filters,
    truncated: false,
  };
}

// ---------------------------------------------------------------------------
// 3. Primary Lead Source Performance
// ---------------------------------------------------------------------------

export async function getSourcePerformanceReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_leads")
    .select("id, source, status")
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .limit(MAX_REPORT_ROWS);
  if (filters.programmeId) query = query.eq("programme_id", filters.programmeId);
  if (filters.source) query = query.eq("source", filters.source);

  const { data, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const bySource = new Map<string, { leads: number; converted: number }>();
  for (const row of data ?? []) {
    const bucket = bySource.get(row.source) ?? { leads: 0, converted: 0 };
    bucket.leads += 1;
    if (row.status === "CONVERTED") bucket.converted += 1;
    bySource.set(row.source, bucket);
  }

  const rows: AdmissionsReportRow[] = [...bySource.entries()]
    .sort((a, b) => b[1].leads - a[1].leads)
    .map(([source, stats]) => ({
      source,
      leads: stats.leads,
      converted: stats.converted,
      conversionRate: toConversionPercent(stats.converted, stats.leads) ?? "—",
    }));

  return {
    reportId: "SOURCE",
    title: ADMISSIONS_REPORT_LABELS.SOURCE,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "source", label: "Source" },
      { key: "leads", label: "Leads" },
      { key: "converted", label: "Converted" },
      { key: "conversionRate", label: "Conversion %" },
    ],
    rows,
    summary: [
      { label: "Sources", value: rows.length },
      { label: "Total leads", value: rows.reduce((sum, r) => sum + (r.leads as number), 0) },
    ],
    appliedFilters: filters,
    truncated: (data ?? []).length >= MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 4. Programme Performance
// ---------------------------------------------------------------------------

export async function getProgrammePerformanceReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_leads")
    .select("id, status, programme_id, programmes ( code, name )")
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .not("programme_id", "is", null)
    .limit(MAX_REPORT_ROWS);
  if (filters.programmeId) query = query.eq("programme_id", filters.programmeId);
  if (filters.source) query = query.eq("source", filters.source);

  const { data, error } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const byProgramme = new Map<
    string,
    { label: string; leads: number; converted: number }
  >();
  for (const row of data ?? []) {
    const programme = one(
      row.programmes as { code: string; name: string } | { code: string; name: string }[] | null,
    );
    const key = row.programme_id as string;
    const bucket =
      byProgramme.get(key) ??
      { label: programme ? `${programme.code} — ${programme.name}` : "Unknown", leads: 0, converted: 0 };
    bucket.leads += 1;
    if (row.status === "CONVERTED") bucket.converted += 1;
    byProgramme.set(key, bucket);
  }

  const rows: AdmissionsReportRow[] = [...byProgramme.values()]
    .sort((a, b) => b.leads - a.leads)
    .map((stats) => ({
      programme: stats.label,
      leads: stats.leads,
      converted: stats.converted,
      conversionRate: toConversionPercent(stats.converted, stats.leads) ?? "—",
    }));

  return {
    reportId: "PROGRAMME",
    title: ADMISSIONS_REPORT_LABELS.PROGRAMME,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "programme", label: "Programme" },
      { key: "leads", label: "Leads" },
      { key: "converted", label: "Converted" },
      { key: "conversionRate", label: "Conversion %" },
    ],
    rows,
    summary: [
      { label: "Programmes", value: rows.length },
      { label: "Total leads", value: rows.reduce((sum, r) => sum + (r.leads as number), 0) },
    ],
    appliedFilters: filters,
    truncated: (data ?? []).length >= MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 5. Lead Report
// ---------------------------------------------------------------------------

const LEAD_REPORT_SELECT = `
  id, lead_number, first_name, middle_name, last_name, mobile, email, source, status,
  created_at, next_follow_up_at,
  programmes ( code, name ),
  users!admission_leads_assigned_to_user_id_fkey ( full_name )
`;

export async function getLeadReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_leads")
    .select(LEAD_REPORT_SELECT, { count: "exact" })
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (scopedCounsellorId) query = query.eq("assigned_to_user_id", scopedCounsellorId);
  if (filters.programmeId) query = query.eq("programme_id", filters.programmeId);
  if (filters.source) query = query.eq("source", filters.source);
  if (filters.leadStatus) query = query.eq("status", filters.leadStatus);

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const programme = one(
      row.programmes as { code: string; name: string } | { code: string; name: string }[] | null,
    );
    const assignee = one(row.users as { full_name: string } | { full_name: string }[] | null);
    return {
      leadNumber: row.lead_number as string,
      name: displayName(row as { first_name: string; middle_name: string | null; last_name: string }),
      mobile: row.mobile as string,
      source: row.source as string,
      status: row.status as string,
      programme: programme ? `${programme.code} — ${programme.name}` : "—",
      assignedTo: assignee?.full_name ?? "Unassigned",
      createdAt: row.created_at as string,
      nextFollowUpAt: (row.next_follow_up_at as string | null) ?? "—",
    };
  });

  return {
    reportId: "LEAD",
    title: ADMISSIONS_REPORT_LABELS.LEAD,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "leadNumber", label: "Lead ID" },
      { key: "name", label: "Name" },
      { key: "mobile", label: "Mobile" },
      { key: "source", label: "Source" },
      { key: "status", label: "Status" },
      { key: "programme", label: "Programme" },
      { key: "assignedTo", label: "Assigned To" },
      { key: "createdAt", label: "Created" },
      { key: "nextFollowUpAt", label: "Next Follow-up" },
    ],
    rows,
    summary: [{ label: "Total leads", value: count ?? rows.length }],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 6. Application Pipeline
// ---------------------------------------------------------------------------

const APPLICATION_REPORT_SELECT = `
  id, application_number, status, submitted_at, created_at,
  admission_applicants!inner ( first_name, middle_name, last_name ),
  admission_program_offerings!inner ( programmes!inner ( code, name ) )
`;

export async function getApplicationPipelineReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_applications")
    .select(APPLICATION_REPORT_SELECT, { count: "exact" })
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  query = applyCoalescedDateFilter(query, "submitted_at", "created_at", dateRange);
  if (filters.applicationStatus) query = query.eq("status", filters.applicationStatus);
  if (filters.programmeId) {
    query = query.eq("admission_program_offerings.programme_id", filters.programmeId);
  }

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const applicant = one(
      row.admission_applicants as
        | { first_name: string; middle_name: string | null; last_name: string }
        | { first_name: string; middle_name: string | null; last_name: string }[]
        | null,
    );
    const offering = one(
      row.admission_program_offerings as
        | { programmes: { code: string; name: string } | { code: string; name: string }[] | null }
        | { programmes: { code: string; name: string } | { code: string; name: string }[] | null }[]
        | null,
    );
    const programme = one(offering?.programmes ?? null);
    return {
      applicationNumber: row.application_number as string,
      applicant: displayName(applicant),
      programme: programme ? `${programme.code} — ${programme.name}` : "—",
      status: row.status as string,
      submittedAt: (row.submitted_at as string | null) ?? "—",
      createdAt: row.created_at as string,
    };
  });

  return {
    reportId: "APPLICATION",
    title: ADMISSIONS_REPORT_LABELS.APPLICATION,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "applicationNumber", label: "Application #" },
      { key: "applicant", label: "Applicant" },
      { key: "programme", label: "Programme" },
      { key: "status", label: "Status" },
      { key: "submittedAt", label: "Submitted" },
      { key: "createdAt", label: "Created" },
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
  admission_applications!inner (
    application_number,
    admission_applicants!inner ( first_name, middle_name, last_name ),
    admission_program_offerings!inner ( programmes!inner ( code, name ) )
  )
`;

export async function getInterviewReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_interviews")
    .select(INTERVIEW_REPORT_SELECT, { count: "exact" })
    .eq("institution_id", institutionId)
    .order("scheduled_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  query = applyCoalescedDateFilter(query, "completed_at", "scheduled_at", dateRange);
  if (filters.programmeId) {
    query = query.eq(
      "admission_applications.admission_program_offerings.programme_id",
      filters.programmeId,
    );
  }

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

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
    return {
      applicationNumber: (application?.application_number as string) ?? "—",
      applicant: displayName(applicant),
      programme: programme ? `${programme.code} — ${programme.name}` : "—",
      status: row.status as string,
      scheduledAt: row.scheduled_at as string,
      completedAt: (row.completed_at as string | null) ?? "—",
      finalScore: (row.final_score as number | null) ?? "—",
      finalRecommendation: (row.final_recommendation as string | null) ?? "—",
    };
  });

  return {
    reportId: "INTERVIEW",
    title: ADMISSIONS_REPORT_LABELS.INTERVIEW,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "applicationNumber", label: "Application #" },
      { key: "applicant", label: "Applicant" },
      { key: "programme", label: "Programme" },
      { key: "status", label: "Status" },
      { key: "scheduledAt", label: "Scheduled" },
      { key: "completedAt", label: "Completed" },
      { key: "finalScore", label: "Score" },
      { key: "finalRecommendation", label: "Recommendation" },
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
  admission_applications!inner (
    application_number,
    admission_applicants!inner ( first_name, middle_name, last_name ),
    admission_program_offerings!inner ( programmes!inner ( code, name ) )
  )
`;

export async function getSelectionReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  assertTeamScope(ctx);
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_selection_decisions")
    .select(SELECTION_REPORT_SELECT, { count: "exact" })
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (filters.programmeId) {
    query = query.eq(
      "admission_applications.admission_program_offerings.programme_id",
      filters.programmeId,
    );
  }

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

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
    return {
      applicationNumber: (application?.application_number as string) ?? "—",
      applicant: displayName(applicant),
      programme: programme ? `${programme.code} — ${programme.name}` : "—",
      decision: row.decision as string,
      decidedAt: (row.decided_at as string | null) ?? "—",
      createdAt: row.created_at as string,
    };
  });

  return {
    reportId: "SELECTION",
    title: ADMISSIONS_REPORT_LABELS.SELECTION,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "applicationNumber", label: "Application #" },
      { key: "applicant", label: "Applicant" },
      { key: "programme", label: "Programme" },
      { key: "decision", label: "Decision" },
      { key: "decidedAt", label: "Decided" },
      { key: "createdAt", label: "Created" },
    ],
    rows,
    summary: [
      { label: "Total decisions", value: count ?? rows.length },
      { label: "Selected", value: rows.filter((r) => r.decision === "SELECTED").length },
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
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const applicationIds = await resolveApplicationIdsForProgramme(
    supabase,
    institutionId,
    filters.programmeId,
  );

  let query = supabase
    .from("admission_offers")
    .select(
      "id, offer_number, status, issued_at, accepted_at, declined_at, valid_until, snapshot_applicant_name, snapshot_application_number, snapshot_programme_name, application_id",
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .not("issued_at", "is", null)
    .gte("issued_at", dateRange.fromIso)
    .lte("issued_at", dateRange.toIso)
    .order("issued_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (applicationIds) query = query.in("application_id", applicationIds);

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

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
      { label: "Total offers", value: count ?? rows.length },
      { label: "Accepted", value: rows.filter((r) => r.status === "ACCEPTED").length },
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
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const applicationIds = await resolveApplicationIdsForProgramme(
    supabase,
    institutionId,
    filters.programmeId,
  );

  let query = supabase
    .from("admission_confirmations")
    .select(
      "id, admission_number, status, confirmed_at, snapshot_applicant_name, snapshot_application_number, snapshot_programme_name, application_id",
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .eq("status", "CONFIRMED")
    .gte("confirmed_at", dateRange.fromIso)
    .lte("confirmed_at", dateRange.toIso)
    .order("confirmed_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (applicationIds) query = query.in("application_id", applicationIds);

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => ({
    admissionNumber: row.admission_number as string,
    applicant: (row.snapshot_applicant_name as string | null) ?? "—",
    applicationNumber: (row.snapshot_application_number as string | null) ?? "—",
    programme: (row.snapshot_programme_name as string | null) ?? "—",
    confirmedAt: row.confirmed_at as string,
  }));

  return {
    reportId: "CONFIRMED",
    title: ADMISSIONS_REPORT_LABELS.CONFIRMED,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "admissionNumber", label: "Admission #" },
      { key: "applicant", label: "Applicant" },
      { key: "applicationNumber", label: "Application #" },
      { key: "programme", label: "Programme" },
      { key: "confirmedAt", label: "Confirmed" },
    ],
    rows,
    summary: [{ label: "Confirmed admissions", value: count ?? rows.length }],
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
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_lead_followups")
    .select(
      `id, follow_up_type, status, due_at, completed_at, outcome, created_by, created_at,
       admission_leads!inner ( lead_number, first_name, middle_name, last_name ),
       users!admission_lead_followups_created_by_fkey ( full_name )`,
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (scopedCounsellorId) query = query.eq("created_by", scopedCounsellorId);

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const lead = one(
      row.admission_leads as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    const staff = one(row.users as { full_name: string } | { full_name: string }[] | null);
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
      staff: staff?.full_name ?? "—",
    };
  });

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
      { label: "Total follow-ups", value: count ?? rows.length },
      { label: "Completed", value: rows.filter((r) => r.status === "COMPLETED").length },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 12. Call Activity Report
// ---------------------------------------------------------------------------

export async function getCallActivityReport(
  rawFilters: unknown = {},
): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_lead_calls")
    .select(
      `id, outcome, duration_seconds, remarks, called_at, staff_user_id,
       admission_leads!inner ( lead_number, first_name, middle_name, last_name ),
       users!admission_lead_calls_staff_user_id_fkey ( full_name )`,
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .gte("called_at", dateRange.fromIso)
    .lte("called_at", dateRange.toIso)
    .order("called_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (scopedCounsellorId) query = query.eq("staff_user_id", scopedCounsellorId);

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => {
    const lead = one(
      row.admission_leads as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    const staff = one(row.users as { full_name: string } | { full_name: string }[] | null);
    return {
      leadNumber: (lead?.lead_number as string) ?? "—",
      leadName: displayName(
        lead as { first_name: string; middle_name: string | null; last_name: string } | null,
      ),
      outcome: row.outcome as string,
      durationSeconds: (row.duration_seconds as number | null) ?? "—",
      calledAt: row.called_at as string,
      staff: staff?.full_name ?? "—",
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
      { key: "durationSeconds", label: "Duration (s)" },
      { key: "calledAt", label: "Called" },
      { key: "staff", label: "Staff" },
    ],
    rows,
    summary: [
      { label: "Total calls", value: count ?? rows.length },
      { label: "Connected", value: rows.filter((r) => r.outcome === "CONNECTED").length },
    ],
    appliedFilters: filters,
    truncated: (count ?? 0) > MAX_REPORT_ROWS,
  };
}

// ---------------------------------------------------------------------------
// 13. Task Report
// ---------------------------------------------------------------------------

export async function getTaskReport(rawFilters: unknown = {}): Promise<AdmissionsReportResult> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const scopedCounsellorId = resolvePersonalScope(ctx, filters.counsellorUserId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  let query = supabase
    .from("admission_crm_tasks")
    .select(
      `id, title, status, due_at, completed_at, created_at, assigned_to_user_id,
       users!admission_crm_tasks_assigned_to_user_id_fkey ( full_name )`,
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .gte("created_at", dateRange.fromIso)
    .lte("created_at", dateRange.toIso)
    .order("created_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (scopedCounsellorId) query = query.eq("assigned_to_user_id", scopedCounsellorId);

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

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
      { label: "Total tasks", value: count ?? rows.length },
      { label: "Completed", value: rows.filter((r) => r.status === "COMPLETED").length },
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
  const { filters, dateRange } = await resolveFilters(rawFilters);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;

  const { data, error, count } = await supabase
    .from("admission_lead_import_batches")
    .select(
      "id, source_filename, status, total_rows, valid_rows, duplicate_rows, invalid_rows, accepted_rows, uploaded_at",
      { count: "exact" },
    )
    .eq("institution_id", institutionId)
    .gte("uploaded_at", dateRange.fromIso)
    .lte("uploaded_at", dateRange.toIso)
    .order("uploaded_at", { ascending: false })
    .limit(MAX_REPORT_ROWS);
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows: AdmissionsReportRow[] = (data ?? []).map((row) => ({
    filename: row.source_filename as string,
    status: row.status as string,
    totalRows: row.total_rows as number,
    validRows: row.valid_rows as number,
    duplicateRows: row.duplicate_rows as number,
    invalidRows: row.invalid_rows as number,
    acceptedRows: row.accepted_rows as number,
    uploadedAt: row.uploaded_at as string,
  }));

  return {
    reportId: "IMPORT",
    title: ADMISSIONS_REPORT_LABELS.IMPORT,
    dateRangeLabel: dateRange.label,
    columns: [
      { key: "filename", label: "File" },
      { key: "status", label: "Status" },
      { key: "totalRows", label: "Total Rows" },
      { key: "validRows", label: "Valid" },
      { key: "duplicateRows", label: "Duplicate" },
      { key: "invalidRows", label: "Invalid" },
      { key: "acceptedRows", label: "Accepted" },
      { key: "uploadedAt", label: "Uploaded" },
    ],
    rows,
    summary: [
      { label: "Batches", value: count ?? rows.length },
      { label: "Accepted rows", value: rows.reduce((sum, r) => sum + (r.acceptedRows as number), 0) },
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
    pendingDocuments: number;
    pendingEligibility: number;
    upcomingInterviews: number;
    pendingHandovers: number;
  };
  queues: {
    followUpsToday: number;
    overdueFollowUps: number;
    unassignedLeads: number;
    upcomingInterviews: number;
    pendingOffers: number;
    recentConfirmations: number;
    openTasks: number;
    tasksDueToday: number;
    callbacksDue: number;
  };
  funnel: FunnelStage[];
  performance: AdmissionsDashboardPerformance;
};

function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function endOfUtcDay(date = new Date()) {
  const start = startOfUtcDay(date);
  return new Date(start.getTime() + 24 * 60 * 60 * 1000 - 1);
}

/**
 * Powers the Admissions Command Center. KPIs and operational queues are
 * all-time / today-scoped (unchanged from the original dashboard), while the
 * Performance section reuses the same report functions as the Reports
 * workspace (last 30 days by default) so both surfaces always agree.
 */
export async function getDashboardAnalytics(
  rawFilters: unknown = { datePreset: "LAST_30_DAYS" },
): Promise<AdmissionsDashboardAnalytics> {
  requireConfigured();
  const ctx = await requireAdmissionsReportsViewer();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const todayStart = startOfUtcDay().toISOString();
  const todayEnd = endOfUtcDay().toISOString();
  const openLeadStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const soon = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

  const [
    { count: totalLeads },
    { count: newLeads },
    { count: applications },
    { count: selected },
    { count: offersIssued },
    { count: confirmedAdmissions },
    { count: pendingEligibility },
    { count: upcomingInterviews },
    { count: pendingHandovers },
    { count: followUpsToday },
    { count: overdueFollowUps },
    { count: unassignedLeads },
    { count: pendingOffers },
    { count: recentConfirmations },
    { count: eligible },
    { count: interviewed },
    { count: offersTotal },
    { count: pendingDocuments },
    { count: openTasks },
    { count: tasksDueToday },
    { count: callbacksDue },
  ] = await Promise.all([
    supabase.from("admission_leads").select("id", { count: "exact", head: true }).eq("institution_id", institutionId),
    supabase.from("admission_leads").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("status", "NEW"),
    supabase.from("admission_applications").select("id", { count: "exact", head: true }).eq("institution_id", institutionId),
    supabase.from("admission_selection_decisions").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("decision", "SELECTED"),
    supabase.from("admission_offers").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("status", "ISSUED"),
    supabase.from("admission_confirmations").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("status", "CONFIRMED"),
    supabase.from("admission_eligibility_reviews").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["PENDING", "IN_REVIEW", "PENDING_INFORMATION"]),
    supabase.from("admission_interviews").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["SCHEDULED", "IN_PROGRESS"]).gte("scheduled_at", todayStart).lte("scheduled_at", soon),
    supabase.from("admission_student_handovers").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["PENDING", "NEEDS_RETRY", "NEEDS_REVIEW", "FAILED"]),
    supabase.from("admission_leads").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", openLeadStatuses).gte("next_follow_up_at", todayStart).lte("next_follow_up_at", todayEnd),
    supabase.from("admission_leads").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", openLeadStatuses).lt("next_follow_up_at", todayStart),
    supabase.from("admission_leads").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", openLeadStatuses).is("assigned_to_user_id", null),
    supabase.from("admission_offers").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["DRAFT", "ISSUED"]),
    supabase.from("admission_confirmations").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("status", "CONFIRMED").gte("confirmed_at", weekAgo),
    supabase.from("admission_eligibility_reviews").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["ELIGIBLE", "CONDITIONALLY_ELIGIBLE"]),
    supabase.from("admission_interviews").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("status", "COMPLETED"),
    supabase.from("admission_offers").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["ISSUED", "ACCEPTED", "DECLINED", "EXPIRED", "WITHDRAWN"]),
    supabase.from("admission_application_documents").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["UPLOADED", "UNDER_REVIEW"]),
    supabase.from("admission_crm_tasks").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["OPEN", "IN_PROGRESS"]),
    supabase.from("admission_crm_tasks").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).in("status", ["OPEN", "IN_PROGRESS"]).gte("due_at", todayStart).lte("due_at", todayEnd),
    supabase.from("admission_lead_followups").select("id", { count: "exact", head: true }).eq("institution_id", institutionId).eq("status", "OPEN").eq("follow_up_type", "CALL").gte("due_at", todayStart).lte("due_at", todayEnd),
  ]);

  const counts: FunnelCounts = {
    leads: totalLeads ?? 0,
    applications: applications ?? 0,
    eligible: eligible ?? 0,
    interviewed: interviewed ?? 0,
    selected: selected ?? 0,
    offers: offersTotal ?? 0,
    confirmed: confirmedAdmissions ?? 0,
  };
  const funnel = buildFunnelStages(counts);

  const [programmeReport, sourceReport, counsellorReport] = await Promise.all([
    getProgrammePerformanceReport(rawFilters),
    getSourcePerformanceReport(rawFilters),
    getCounsellorPerformanceReport(rawFilters),
  ]);

  return {
    kpis: {
      totalLeads: totalLeads ?? 0,
      newLeads: newLeads ?? 0,
      applications: applications ?? 0,
      selected: selected ?? 0,
      offersIssued: offersIssued ?? 0,
      confirmedAdmissions: confirmedAdmissions ?? 0,
      pendingDocuments: pendingDocuments ?? 0,
      pendingEligibility: pendingEligibility ?? 0,
      upcomingInterviews: upcomingInterviews ?? 0,
      pendingHandovers: pendingHandovers ?? 0,
    },
    queues: {
      followUpsToday: followUpsToday ?? 0,
      overdueFollowUps: overdueFollowUps ?? 0,
      unassignedLeads: unassignedLeads ?? 0,
      upcomingInterviews: upcomingInterviews ?? 0,
      pendingOffers: pendingOffers ?? 0,
      recentConfirmations: recentConfirmations ?? 0,
      openTasks: openTasks ?? 0,
      tasksDueToday: tasksDueToday ?? 0,
      callbacksDue: callbacksDue ?? 0,
    },
    funnel,
    performance: {
      dateRangeLabel: programmeReport.dateRangeLabel,
      topProgrammes: programmeReport.rows.slice(0, 5),
      topSources: sourceReport.rows.slice(0, 5),
      topCounsellors: counsellorReport.rows.slice(0, 5),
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
  const rows = report.rows.map((row) =>
    report.columns.map((c) => {
      const value = row[c.key];
      return value === null || value === undefined ? "" : String(value);
    }),
  );
  const csv = toCsv(headers, rows);
  const slug = report.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return { filename: `admissions-${slug}.csv`, csv };
}
