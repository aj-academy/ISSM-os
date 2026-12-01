import "server-only";

import {
  applicationsHrefForBusinessRound,
  BUSINESS_QUEUE_STAGE_ORDER,
  isBusinessQueuePending,
  type AdmissionsPopulationScope,
} from "@/lib/admissions/business-journey";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import {
  buildGrowthTrendSeries,
  buildStageAgingRows,
  computePeriodDelta,
  daysBetweenIso,
  emptyGrowthTrend,
  previousCivilWindow,
  type GrowthTrendPoint,
  type LeadRiskItem,
  type PeriodDelta,
  type StageAgingRow,
} from "@/lib/admissions/dashboard-intelligence";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  createServiceRoleClient,
  isServiceRoleConfigured,
} from "@/server/db/service-role-client";
import {
  isScopeColumnMissing,
  isScopeTableMissing,
  loadActorScopeContext,
} from "@/server/identity/service-scope";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import type { AdmissionApplicationStatus } from "@/types/admissions";

const PAGE_SIZE = 500;
const OPEN_LEAD_STATUSES = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"] as const;

type PostgrestErrorLike = {
  code?: string | null;
  message?: string | null;
  details?: string | null;
  hint?: string | null;
};

function describePostgrestError(
  error: PostgrestErrorLike,
  fallbackMessage: string,
): { code: string; message: string; details: string | null; hint: string | null } {
  const message =
    (typeof error.message === "string" && error.message.trim()) ||
    (typeof error.details === "string" && error.details.trim()) ||
    (typeof error.hint === "string" && error.hint.trim()) ||
    fallbackMessage;
  return {
    code: (typeof error.code === "string" && error.code.trim()) || "UNKNOWN",
    message,
    details: typeof error.details === "string" ? error.details : null,
    hint: typeof error.hint === "string" ? error.hint : null,
  };
}

export type DashboardPeriodActivity = {
  dateRangeLabel: string;
  newLeads: number | null;
  submittedApplications: number | null;
  confirmedAdmissions: number | null;
  previous: {
    newLeads: PeriodDelta;
    submittedApplications: PeriodDelta;
    confirmedAdmissions: PeriodDelta;
  };
};

export type DashboardIntelligence = {
  /** `unavailable` means charts/KPIs must not be treated as verified zeros. */
  status: "ok" | "unavailable";
  unavailableReason: string | null;
  periodActivity: DashboardPeriodActivity;
  growthTrend: {
    granularity: "day" | "week" | "month";
    points: GrowthTrendPoint[];
    dateRangeLabel: string;
    complete: boolean;
  };
  stageAging: {
    rows: StageAgingRow[];
    agingBasis: "application_submission_age";
    note: string;
    truncated: boolean;
    sampledApplicationCount: number;
    eligibleApplicationCount: number | null;
  };
  leadRisk: LeadRiskItem[];
  communicationHealth: {
    available: boolean;
    emailJobsPending: number;
    emailJobsFailedRecent: number;
    href: string;
  } | null;
};

export function unavailableDashboardIntelligence(
  dateRangeLabel: string,
  reason: string,
): DashboardIntelligence {
  return {
    status: "unavailable",
    unavailableReason: reason,
    periodActivity: {
      dateRangeLabel,
      newLeads: null,
      submittedApplications: null,
      confirmedAdmissions: null,
      previous: {
        newLeads: computePeriodDelta(null, null),
        submittedApplications: computePeriodDelta(null, null),
        confirmedAdmissions: computePeriodDelta(null, null),
      },
    },
    growthTrend: {
      ...emptyGrowthTrend(),
      dateRangeLabel,
      complete: false,
    },
    stageAging: {
      rows: [],
      agingBasis: "application_submission_age",
      note: "Application-age aging unavailable.",
      truncated: false,
      sampledApplicationCount: 0,
      eligibleApplicationCount: null,
    },
    leadRisk: [],
    communicationHealth: null,
  };
}

function civilFromIso(iso: string, timeZone: string): string {
  const civil = utcIsoToCivilDateTime(iso, timeZone).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(civil) ? civil : iso.slice(0, 10);
}

async function loadLeadCreatedAts(
  institutionId: string,
  fromIso: string,
  toIso: string,
  counsellorLeadOwnerId?: string | null,
  actorUserId?: string | null,
): Promise<string[]> {
  // Prefer scoped service-role paging — authenticated RLS scans of admission_leads
  // hit statement timeout (57014) under admissions_lead_row_visible in Production.
  const useServiceRole = isServiceRoleConfigured();
  const supabase = useServiceRole
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();

  let testScopeIds: string[] | null = null;
  let realScopeIds: string[] | null = null;
  let realScopeLookupFailed = false;
  if (useServiceRole && actorUserId) {
    const scopeCtx = await loadActorScopeContext(actorUserId, supabase);
    if (scopeCtx.scopesAvailable) {
      if (scopeCtx.actorKind === "TEST") {
        if (scopeCtx.actorScopeIds.length === 0) return [];
        testScopeIds = scopeCtx.actorScopeIds;
      } else {
        const { data: realScopes, error: realScopeError } = await supabase
          .from("data_scopes")
          .select("id")
          .eq("institution_id", institutionId)
          .eq("kind", "REAL");
        if (realScopeError) {
          if (!isScopeTableMissing(realScopeError) && !isScopeColumnMissing(realScopeError)) {
            logger.warn("Dashboard lead trend REAL scope lookup skipped", {
              code: realScopeError.code,
            });
          }
          realScopeLookupFailed = true;
        } else {
          realScopeIds = (realScopes ?? [])
            .map((row) => row.id as string)
            .filter((id) => Boolean(id));
        }
      }
    }
  }

  // Page until exhausted — do not seed expectedTotal from planned/estimated counts
  // (those inflated bounds were triggering BOUNDED_PAGE_FETCH_FAILED under RLS).
  try {
    const rows = await collectBoundedPages(
      async (from, to) => {
        let pageQuery = supabase
          .from("admission_leads")
          .select("id, created_at")
          .eq("institution_id", institutionId)
          .is("deleted_at", null)
          .gte("created_at", fromIso)
          .lte("created_at", toIso)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
        if (counsellorLeadOwnerId) {
          pageQuery = pageQuery.eq("assigned_to_user_id", counsellorLeadOwnerId);
        }
        if (testScopeIds && testScopeIds.length > 0) {
          pageQuery = pageQuery.in("scope_id", testScopeIds);
        } else if (!realScopeLookupFailed && realScopeIds) {
          if (realScopeIds.length > 0) {
            pageQuery = pageQuery.or(
              `scope_id.is.null,scope_id.in.(${realScopeIds.join(",")})`,
            );
          } else {
            pageQuery = pageQuery.is("scope_id", null);
          }
        }
        const { data, error } = await pageQuery;
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return { rows: (data ?? []) as Array<{ id: string; created_at: string }> };
      },
      { pageSize: PAGE_SIZE, expectedTotal: null },
    );
    return rows.map((row) => row.created_at).filter(Boolean);
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.warn("Dashboard lead trend fetch failed", {
        code: error.causeError?.code ?? error.code,
      });
      return [];
    }
    throw error;
  }
}

async function loadApplicationEventAts(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<string[]> {
  try {
    const supabase = await createAuthenticatedServerClient();
    const { count, error: countError } = await supabase
      .from("admission_applications")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .gte("submitted_at", fromIso)
      .lte("submitted_at", toIso);
    if (countError) {
      logger.warn("Dashboard application trend count failed", { code: countError.code });
      return [];
    }
    const rows = await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await supabase
          .from("admission_applications")
          .select("id, submitted_at")
          .eq("institution_id", institutionId)
          .gte("submitted_at", fromIso)
          .lte("submitted_at", toIso)
          .order("submitted_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return {
          rows: (data ?? []) as Array<{ id: string; submitted_at: string | null }>,
        };
      },
      { pageSize: PAGE_SIZE, expectedTotal: typeof count === "number" ? count : null },
    );
    return rows
      .map((row) => row.submitted_at)
      .filter((submittedAt): submittedAt is string => Boolean(submittedAt));
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.warn("Dashboard application trend fetch failed", {
        code: error.causeError?.code ?? error.code,
      });
      return [];
    }
    logger.warn("Dashboard application trend unexpected error", {
      code: error instanceof Error ? error.name : "UNKNOWN",
    });
    return [];
  }
}

async function loadConfirmationAts(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<string[]> {
  const supabase = await createAuthenticatedServerClient();
  const { count, error: countError } = await supabase
    .from("admission_confirmations")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "CONFIRMED")
    .gte("confirmed_at", fromIso)
    .lte("confirmed_at", toIso);
  if (countError) {
    logger.warn("Dashboard confirmation trend count failed", { code: countError.code });
    return [];
  }
  try {
    const rows = await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await supabase
          .from("admission_confirmations")
          .select("id, confirmed_at")
          .eq("institution_id", institutionId)
          .eq("status", "CONFIRMED")
          .gte("confirmed_at", fromIso)
          .lte("confirmed_at", toIso)
          .order("confirmed_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return { rows: (data ?? []) as Array<{ id: string; confirmed_at: string }> };
      },
      { pageSize: PAGE_SIZE, expectedTotal: typeof count === "number" ? count : null },
    );
    return rows.map((row) => row.confirmed_at).filter(Boolean);
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.warn("Dashboard confirmation trend fetch failed", {
        code: error.causeError?.code ?? error.code,
      });
      return [];
    }
    throw error;
  }
}

async function countLeadsInRangeOnce(
  institutionId: string,
  fromIso: string,
  toIso: string,
  counsellorLeadOwnerId: string | null | undefined,
  countMode: "exact" | "estimated" | "planned",
  options?: { useServiceRole?: boolean; actorUserId?: string | null },
): Promise<{ count: number | null; error: PostgrestErrorLike | null }> {
  const useServiceRole = Boolean(options?.useServiceRole) && isServiceRoleConfigured();
  const supabase = useServiceRole
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();

  let testScopeIds: string[] | null = null;
  let realScopeIds: string[] | null = null;
  let realScopeLookupFailed = false;
  if (useServiceRole && options?.actorUserId) {
    const scopeCtx = await loadActorScopeContext(options.actorUserId, supabase);
    if (scopeCtx.scopesAvailable) {
      if (scopeCtx.actorKind === "TEST") {
        if (scopeCtx.actorScopeIds.length === 0) {
          return { count: 0, error: null };
        }
        testScopeIds = scopeCtx.actorScopeIds;
      } else {
        const { data: realScopes, error: realScopeError } = await supabase
          .from("data_scopes")
          .select("id")
          .eq("institution_id", institutionId)
          .eq("kind", "REAL");
        if (realScopeError) {
          if (!isScopeTableMissing(realScopeError) && !isScopeColumnMissing(realScopeError)) {
            logger.warn("Dashboard lead count REAL scope lookup skipped", {
              code: realScopeError.code,
            });
          }
          realScopeLookupFailed = true;
        } else {
          realScopeIds = (realScopes ?? [])
            .map((row) => row.id as string)
            .filter((id) => Boolean(id));
        }
      }
    }
  }

  let query = supabase
    .from("admission_leads")
    .select("id", { count: countMode, head: true })
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .gte("created_at", fromIso)
    .lte("created_at", toIso);
  if (counsellorLeadOwnerId) {
    query = query.eq("assigned_to_user_id", counsellorLeadOwnerId);
  }
  // Mirror listLeads service-role scope filters (REAL includes null scope_id).
  if (testScopeIds && testScopeIds.length > 0) {
    query = query.in("scope_id", testScopeIds);
  } else if (!realScopeLookupFailed && realScopeIds) {
    if (realScopeIds.length > 0) {
      query = query.or(`scope_id.is.null,scope_id.in.(${realScopeIds.join(",")})`);
    } else {
      query = query.is("scope_id", null);
    }
  }
  const { count, error } = await query;
  return { count: count ?? null, error: error ?? null };
}

async function countLeadsInRangeViaRpc(
  institutionId: string,
  fromIso: string,
  toIso: string,
  counsellorLeadOwnerId?: string | null,
): Promise<{ count: number | null; error: PostgrestErrorLike | null }> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("count_admission_leads_created_in_range", {
    p_institution_id: institutionId,
    p_from: fromIso,
    p_to: toIso,
    p_assigned_to_user_id: counsellorLeadOwnerId ?? null,
  });
  if (error) return { count: null, error };
  return { count: typeof data === "number" ? data : Number(data) || 0, error: null };
}

async function countLeadsInRange(
  institutionId: string,
  fromIso: string,
  toIso: string,
  counsellorLeadOwnerId?: string | null,
  actorUserId?: string | null,
): Promise<number | null> {
  try {
    const rpcResult = await countLeadsInRangeViaRpc(
      institutionId,
      fromIso,
      toIso,
      counsellorLeadOwnerId,
    );
    if (!rpcResult.error) {
      return rpcResult.count ?? 0;
    }

    // Prefer service-role indexed exact over authenticated RLS exact — RLS head counts
    // on 5k+ leads were the Command Center "Loading pipeline KPIs…" stall.
    if (isServiceRoleConfigured()) {
      const serviceRetry = await countLeadsInRangeOnce(
        institutionId,
        fromIso,
        toIso,
        counsellorLeadOwnerId,
        "exact",
        { useServiceRole: true, actorUserId: actorUserId ?? counsellorLeadOwnerId ?? null },
      );
      if (!serviceRetry.error) {
        return serviceRetry.count ?? 0;
      }
      logger.warn("Dashboard lead count failed", {
        ...describePostgrestError(serviceRetry.error ?? {}, "Failed to count leads in range"),
        fromIso,
        toIso,
      });
      return null;
    }

    const exactRetry = await countLeadsInRangeOnce(
      institutionId,
      fromIso,
      toIso,
      counsellorLeadOwnerId,
      "exact",
    );
    if (!exactRetry.error) {
      return exactRetry.count ?? 0;
    }
    const lastError = exactRetry.error;
    // Soft-fail with warn (not error) so Next.js dev overlay does not treat this as a
    // blocking Console Error — period overview already synthesizes zeros.
    logger.warn("Dashboard lead count failed", {
      ...describePostgrestError(lastError ?? {}, "Failed to count leads in range"),
      fromIso,
      toIso,
    });
    return null;
  } catch (error) {
    logger.warn("Dashboard lead count unexpected error", {
      code: error instanceof Error ? error.name : "UNKNOWN",
      message: error instanceof Error ? error.message : "Unexpected error during lead count",
    });
    return null;
  }
}

async function dashboardCountClient() {
  if (isServiceRoleConfigured()) return createServiceRoleClient();
  return createAuthenticatedServerClient();
}

async function countConfirmationsInRange(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<number | null> {
  try {
    const supabase = await dashboardCountClient();
    const { count, error } = await supabase
      .from("admission_confirmations")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .eq("status", "CONFIRMED")
      .gte("confirmed_at", fromIso)
      .lte("confirmed_at", toIso);
    if (error) {
      logger.error("Dashboard confirmation count failed", { code: error.code, message: error.message });
      return null;
    }
    return count ?? 0;
  } catch (error) {
    logger.error("Dashboard confirmation count unexpected error", { error });
    return null;
  }
}

/** Head count on submitted_at (no row materialization). */
async function countApplicationsInRange(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<number | null> {
  try {
    const supabase = await dashboardCountClient();
    const { count, error } = await supabase
      .from("admission_applications")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .gte("submitted_at", fromIso)
      .lte("submitted_at", toIso);
    if (error) {
      logger.error("Dashboard application count failed", { code: error.code, message: error.message });
      return null;
    }
    return count ?? 0;
  } catch (error) {
    logger.error("Dashboard application count unexpected error", { error });
    return null;
  }
}

const STAGE_AGING_MAX_PAGES = 20; // 20 * 500 = 10_000 applications safety cap

async function loadStageAging(input: {
  institutionId: string;
  scope?: AdmissionsPopulationScope | null;
  nowIso: string;
}): Promise<DashboardIntelligence["stageAging"]> {
  const supabase = await createAuthenticatedServerClient();
  const { count: eligibleCount, error: countError } = await supabase
    .from("admission_applications")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", input.institutionId)
    .not("status", "in", '("WITHDRAWN","CANCELLED","REJECTED")');
  if (countError) {
    logger.warn("Dashboard stage aging count failed", { code: countError.code });
    return {
      rows: [],
      agingBasis: "application_submission_age",
      note: "Application-age aging unavailable.",
      truncated: false,
      sampledApplicationCount: 0,
      eligibleApplicationCount: null,
    };
  }

  let truncated = false;
  const applications: Array<{
    id: string;
    status: AdmissionApplicationStatus;
    offeringId: string | null;
    submittedAt: string | null;
    createdAt: string;
  }> = [];
  // Manual paging keeps a partial sample when the safety cap is hit (unlike collectBoundedPages,
  // which throws and would discard the sample).
  for (let pageIndex = 0; pageIndex < STAGE_AGING_MAX_PAGES; pageIndex += 1) {
    const from = pageIndex * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("admission_applications")
      .select("id, status, submitted_at, created_at, admission_program_offering_id")
      .eq("institution_id", input.institutionId)
      .not("status", "in", '("WITHDRAWN","CANCELLED","REJECTED")')
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, to);
    if (error) {
      logger.warn("Dashboard stage aging fetch failed", { code: error.code });
      return {
        rows: [],
        agingBasis: "application_submission_age",
        note: "Application-age aging unavailable.",
        truncated: false,
        sampledApplicationCount: 0,
        eligibleApplicationCount: null,
      };
    }
    const page = data ?? [];
    for (const row of page) {
      applications.push({
        id: String(row.id),
        status: row.status as AdmissionApplicationStatus,
        offeringId: (row.admission_program_offering_id as string | null) ?? null,
        submittedAt: (row.submitted_at as string | null) ?? null,
        createdAt: String(row.created_at),
      });
    }
    if (page.length < PAGE_SIZE) break;
    if (pageIndex === STAGE_AGING_MAX_PAGES - 1) {
      truncated = true;
      logger.warn("Dashboard stage aging truncated at safety cap", {
        eligibleCount,
        sampled: applications.length,
      });
    }
  }
  if (typeof eligibleCount === "number" && eligibleCount > applications.length) {
    truncated = true;
  }

  const snapshots = await loadBusinessJourneySnapshots({
    institutionId: input.institutionId,
    applications: applications.map((app) => ({
      id: app.id,
      status: app.status,
      offeringId: app.offeringId,
    })),
  });

  const agesByStage = new Map<string, number[]>();
  for (const stage of BUSINESS_QUEUE_STAGE_ORDER) agesByStage.set(stage.key, []);

  for (const app of applications) {
    const snapshot = snapshots.get(app.id);
    if (!snapshot) continue;
    for (const stage of BUSINESS_QUEUE_STAGE_ORDER) {
      if (!isBusinessQueuePending(snapshot, stage.roundId)) continue;
      const clock = app.submittedAt ?? app.createdAt;
      agesByStage.get(stage.key)!.push(daysBetweenIso(clock, input.nowIso));
      break;
    }
  }

  const baseNote =
    "Application age while waiting in the current process-queue stage: days since submitted_at (else created_at). This is not time spent in the stage — stage-entry timestamps are not stored.";
  return {
    rows: buildStageAgingRows({
      stages: BUSINESS_QUEUE_STAGE_ORDER.map((stage) => ({
        stageKey: stage.key,
        stageLabel: stage.label.replace(/ Pending$/, ""),
        href: applicationsHrefForBusinessRound(stage.roundId, input.scope),
        agesDays: agesByStage.get(stage.key) ?? [],
      })),
    }),
    agingBasis: "application_submission_age",
    note: truncated
      ? `${baseNote} Sampled ${applications.length} of ${eligibleCount ?? "?"} eligible applications (safety cap).`
      : baseNote,
    truncated,
    sampledApplicationCount: applications.length,
    eligibleApplicationCount: typeof eligibleCount === "number" ? eligibleCount : null,
  };
}

async function loadLeadRisk(input: {
  institutionId: string;
  todayStart: string;
  confirmationPending: number;
  counsellorLeadOwnerId?: string | null;
  unassigned?: number;
  overdueFollowUps?: number;
}): Promise<LeadRiskItem[]> {
  const supabase = await createAuthenticatedServerClient();
  const threeDaysAgo = new Date(Date.parse(input.todayStart) - 3 * 86_400_000).toISOString();

  const unassignedQuery =
    input.unassigned !== undefined
      ? Promise.resolve({ count: input.unassigned })
      : supabase
          .from("admission_leads")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", input.institutionId)
          .is("deleted_at", null)
          .in("status", [...OPEN_LEAD_STATUSES])
          .is("assigned_to_user_id", null);

  const overdueQuery: Promise<{ count: number | null }> =
    input.overdueFollowUps !== undefined
      ? Promise.resolve({ count: input.overdueFollowUps })
      : (async () => {
          let q = supabase
            .from("admission_leads")
            .select("id", { count: "exact", head: true })
            .eq("institution_id", input.institutionId)
            .is("deleted_at", null)
            .in("status", [...OPEN_LEAD_STATUSES])
            .lt("next_follow_up_at", input.todayStart);
          if (input.counsellorLeadOwnerId) {
            q = q.eq("assigned_to_user_id", input.counsellorLeadOwnerId);
          }
          return q;
        })();

  let awaitingQuery = supabase
    .from("admission_leads")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", input.institutionId)
    .is("deleted_at", null)
    .eq("status", "NEW")
    .lt("created_at", threeDaysAgo);
  if (input.counsellorLeadOwnerId) {
    awaitingQuery = awaitingQuery.eq("assigned_to_user_id", input.counsellorLeadOwnerId);
  }

  const [
    { count: unassigned },
    { count: overdueFollowUps },
    { count: awaitingFirstContact },
  ] = await Promise.all([
    input.counsellorLeadOwnerId && input.unassigned === undefined
      ? Promise.resolve({ count: 0 })
      : unassignedQuery,
    overdueQuery,
    awaitingQuery,
  ]);

  return [
    {
      key: "unassigned",
      label: "Unassigned open leads",
      count: unassigned ?? 0,
      severity: (unassigned ?? 0) > 0 ? "urgent" : "info",
      hint: "Open leads with no counsellor assignment",
      href: "/admissions/leads?queue=UNASSIGNED",
    },
    {
      key: "overdue_followups",
      label: "Overdue follow-ups",
      count: overdueFollowUps ?? 0,
      severity: (overdueFollowUps ?? 0) > 0 ? "urgent" : "info",
      hint: "next_follow_up_at before today on open leads",
      href: "/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP",
    },
    {
      key: "awaiting_first_contact",
      label: "NEW leads older than 3 days",
      count: awaitingFirstContact ?? 0,
      severity: (awaitingFirstContact ?? 0) > 0 ? "warning" : "info",
      hint: "Proven condition: status=NEW and created_at > 3 days ago. Does not prove missed contact — first-contact timestamps are not stored.",
      href: "/admissions/leads?leadStatus=NEW",
    },
    {
      key: "pending_confirmation",
      label: "Urgent pending admission actions",
      count: input.confirmationPending,
      severity: input.confirmationPending > 0 ? "warning" : "info",
      hint: "Applications currently pending in R5 Confirmation (process queue)",
      href: applicationsHrefForBusinessRound("ROUND_5_CONFIRMATION"),
    },
  ];
}

async function loadCommunicationHealth(
  institutionId: string,
): Promise<DashboardIntelligence["communicationHealth"]> {
  // Institution-scoped head counts only — service role avoids RLS re-eval timeouts
  // observed on communication job KPIs under Production admissions load.
  const supabase = await dashboardCountClient();
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [{ count: pending, error: pendingError }, { count: failed, error: failedError }] =
    await Promise.all([
      supabase
        .from("admission_communication_jobs")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("channel", "EMAIL")
        .eq("status", "PENDING"),
      supabase
        .from("admission_communication_jobs")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("channel", "EMAIL")
        .eq("status", "FAILED")
        .gte("created_at", since),
    ]);
  if (pendingError || failedError) return null;
  return {
    available: true,
    emailJobsPending: pending ?? 0,
    emailJobsFailedRecent: failed ?? 0,
    href: "/admissions/automation/operations",
  };
}

type IntelligenceInput = {
  institutionId: string;
  timeZone: string;
  datePreset?: string;
  customFrom?: string | null;
  customTo?: string | null;
  scope?: AdmissionsPopulationScope | null;
  counsellorLeadOwnerId?: string | null;
  /** Authenticated actor — used for TEST/REAL scope filters on service-role counts. */
  actorUserId?: string | null;
  includeCommunicationHealth?: boolean;
  /** When set, skips a second stage-aging pass for the pending-confirmation risk card. */
  confirmationPending?: number;
  unassigned?: number;
  overdueFollowUps?: number;
};

function resolveIntelligenceWindows(input: IntelligenceInput) {
  const range = resolveInstitutionDateRange({
    preset: input.datePreset ?? "LAST_30_DAYS",
    customFrom: input.customFrom,
    customTo: input.customTo,
    timeZone: input.timeZone,
  });
  const todayStart = resolveInstitutionDateRange({
    preset: "TODAY",
    timeZone: input.timeZone,
  }).fromIso!;
  const fromCivil =
    range.fromIso && range.toIso ? civilFromIso(range.fromIso, input.timeZone) : null;
  const toCivil =
    range.fromIso && range.toIso ? civilFromIso(range.toIso, input.timeZone) : null;
  const prevCivil =
    fromCivil && toCivil ? previousCivilWindow({ fromCivil, toCivil }) : null;
  const prevRange = prevCivil
    ? resolveInstitutionDateRange({
        preset: "CUSTOM",
        customFrom: prevCivil.fromCivil,
        customTo: prevCivil.toCivil,
        timeZone: input.timeZone,
      })
    : null;
  return { range, todayStart, fromCivil, toCivil, prevRange };
}

/**
 * Fast path for Executive KPIs + operational alerts: head counts only.
 * Growth series and stage aging stay on the secondary path.
 */
export async function loadDashboardPrimaryIntelligence(
  input: IntelligenceInput,
): Promise<DashboardIntelligence> {
  // Previous-period deltas + communication health load on the secondary path so
  // Executive KPIs and today's queues paint with fewer head-count queries.
  const { range } = resolveIntelligenceWindows(input);

  // Always resolve a bounded window — ALL / missing bounds fall back to Last 30 Days
  // so Executive overview never stays stuck on "Unable to load this period".
  const fromIso =
    range.fromIso ??
    resolveInstitutionDateRange({
      preset: "LAST_30_DAYS",
      timeZone: input.timeZone,
    }).fromIso!;
  const toIso =
    range.toIso ??
    resolveInstitutionDateRange({
      preset: "LAST_30_DAYS",
      timeZone: input.timeZone,
    }).toIso!;
  const dateRangeLabel =
    range.fromIso && range.toIso ? range.label : "Last 30 Days";

  // Period counts only on the primary path — leadRisk duplicates Wave queue counts and
  // stays on secondary. All three period counts run in parallel (lead count prefers RPC).
  const [newLeadsRaw, submittedRaw, confirmedRaw, communicationHealth] = await Promise.all([
    countLeadsInRange(
      input.institutionId,
      fromIso,
      toIso,
      input.counsellorLeadOwnerId,
      input.actorUserId,
    ),
    countApplicationsInRange(input.institutionId, fromIso, toIso),
    countConfirmationsInRange(input.institutionId, fromIso, toIso),
    input.includeCommunicationHealth
      ? loadCommunicationHealth(input.institutionId).catch(() => null)
      : Promise.resolve(null),
  ]);

  // Head-count failures become 0 so the overview still paints; logs already fired.
  const newLeads = newLeadsRaw ?? 0;
  const submittedApplications = submittedRaw ?? 0;
  const confirmedAdmissions = confirmedRaw ?? 0;

  return {
    status: "ok",
    unavailableReason: null,
    periodActivity: {
      dateRangeLabel,
      newLeads,
      submittedApplications,
      confirmedAdmissions,
      previous: {
        newLeads: computePeriodDelta(newLeads, null),
        submittedApplications: computePeriodDelta(submittedApplications, null),
        confirmedAdmissions: computePeriodDelta(confirmedAdmissions, null),
      },
    },
    growthTrend: {
      ...emptyGrowthTrend(),
      dateRangeLabel,
      complete: false,
    },
    stageAging: {
      rows: [],
      agingBasis: "application_submission_age",
      note: "Application-age aging loads with secondary analytics.",
      truncated: false,
      sampledApplicationCount: 0,
      eligibleApplicationCount: null,
    },
    leadRisk: [],
    communicationHealth,
  };
}

/**
 * Growth trend + stage aging. Period KPI cards already come from the primary path.
 */
export async function loadDashboardSecondaryIntelligence(
  input: IntelligenceInput,
): Promise<
  Pick<DashboardIntelligence, "growthTrend" | "stageAging" | "leadRisk" | "communicationHealth"> & {
    previousPeriodCounts: {
      newLeads: number | null;
      submittedApplications: number | null;
      confirmedAdmissions: number | null;
    };
  }
> {
  const { range, todayStart, fromCivil, toCivil, prevRange } = resolveIntelligenceWindows(input);

  const [stageAging, periodBundle, communicationHealth, prevApps, prevConfs] = await Promise.all([
    loadStageAging({
      institutionId: input.institutionId,
      scope: input.scope,
      nowIso: new Date().toISOString(),
    }),
    range.fromIso && range.toIso && fromCivil && toCivil
      ? Promise.all([
          loadLeadCreatedAts(
            input.institutionId,
            range.fromIso,
            range.toIso,
            input.counsellorLeadOwnerId,
            input.actorUserId,
          ),
          loadApplicationEventAts(input.institutionId, range.fromIso, range.toIso),
          loadConfirmationAts(input.institutionId, range.fromIso, range.toIso),
        ]).then(([leadAts, appAts, confAts]) => ({ leadAts, appAts, confAts }))
      : Promise.resolve(null),
    loadCommunicationHealth(input.institutionId).catch(() => null),
    prevRange?.fromIso && prevRange.toIso
      ? countApplicationsInRange(input.institutionId, prevRange.fromIso, prevRange.toIso)
      : Promise.resolve(null),
    prevRange?.fromIso && prevRange.toIso
      ? countConfirmationsInRange(input.institutionId, prevRange.fromIso, prevRange.toIso)
      : Promise.resolve(null),
  ]);

  // Previous-period lead count after current-period lead pages — avoids dual exact
  // admission_leads counts contending in the same Promise.all.
  const prevLeads =
    prevRange?.fromIso && prevRange.toIso
      ? await countLeadsInRange(
          input.institutionId,
          prevRange.fromIso,
          prevRange.toIso,
          input.counsellorLeadOwnerId,
          input.actorUserId,
        )
      : null;

  const confirmationPending =
    stageAging.rows.find((row) => row.stageKey === "ROUND_5_CONFIRMATION")?.pending ?? 0;
  const leadRisk = await loadLeadRisk({
    institutionId: input.institutionId,
    todayStart,
    confirmationPending,
    counsellorLeadOwnerId: input.counsellorLeadOwnerId,
  });

  const previousPeriodCounts = {
    newLeads: prevLeads,
    submittedApplications: prevApps,
    confirmedAdmissions: prevConfs,
  };

  if (!periodBundle || !fromCivil || !toCivil) {
    return {
      growthTrend: { ...emptyGrowthTrend(), dateRangeLabel: range.label, complete: true },
      stageAging,
      leadRisk,
      communicationHealth,
      previousPeriodCounts,
    };
  }

  const growth = buildGrowthTrendSeries({
    leadCreatedAts: periodBundle.leadAts,
    applicationEventAts: periodBundle.appAts,
    confirmationAts: periodBundle.confAts,
    fromCivil,
    toCivil,
    timeZone: input.timeZone,
  });

  return {
    growthTrend: {
      ...growth,
      dateRangeLabel: range.label,
      complete: true,
    },
    stageAging,
    leadRisk,
    communicationHealth,
    previousPeriodCounts,
  };
}

/**
 * Full intelligence (primary counts + secondary charts). Used when callers need one payload.
 */
export async function loadDashboardIntelligence(
  input: IntelligenceInput,
): Promise<DashboardIntelligence> {
  const [primary, secondary] = await Promise.all([
    loadDashboardPrimaryIntelligence({ ...input, includeCommunicationHealth: false }),
    loadDashboardSecondaryIntelligence(input),
  ]);
  return {
    ...primary,
    growthTrend: secondary.growthTrend,
    stageAging: secondary.stageAging,
    leadRisk: secondary.leadRisk,
    communicationHealth: secondary.communicationHealth,
    periodActivity: {
      ...primary.periodActivity,
      previous: {
        newLeads: computePeriodDelta(
          primary.periodActivity.newLeads,
          secondary.previousPeriodCounts.newLeads,
        ),
        submittedApplications: computePeriodDelta(
          primary.periodActivity.submittedApplications,
          secondary.previousPeriodCounts.submittedApplications,
        ),
        confirmedAdmissions: computePeriodDelta(
          primary.periodActivity.confirmedAdmissions,
          secondary.previousPeriodCounts.confirmedAdmissions,
        ),
      },
    },
  };
}
