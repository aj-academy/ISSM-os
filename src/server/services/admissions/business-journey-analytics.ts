import "server-only";

import {
  appendScopeToHref,
  applicationsHrefForBusinessRound,
  buildBusinessFunnelStages,
  computeSeatCapacityHealth,
  countBusinessFunnelFromSnapshots,
  countBusinessOverviewFromSnapshots,
  countBusinessQueueFromSnapshots,
  BUSINESS_QUEUE_STAGE_ORDER,
  type AdmissionsPopulationScope,
  type BusinessFunnelStage,
  type BusinessQueueStageKey,
  type SeatCapacityHealth,
} from "@/lib/admissions/business-journey";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsReportsViewer, requireAdmissionsUser } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import type { AdmissionApplicationStatus } from "@/types/admissions";

export type BusinessJourneyDashboardAnalytics = {
  overview: {
    totalLeads: number;
    applications: number;
    inAdmissionRounds: number;
    activeInJourney: number;
    readyToConfirm: number;
    confirmed: number;
    conversionPercent: number | null;
  };
  seatHealth: SeatCapacityHealth;
  scope: AdmissionsPopulationScope;
  funnel: BusinessFunnelStage[];
  processQueue: Array<{
    key: BusinessQueueStageKey;
    label: string;
    value: number;
    href: string;
  }>;
};

/**
 * Placeholder used when Business Journey analytics are streamed after primary KPIs.
 * Head-count leads/applications/confirmed only — never invent journey-derived fields.
 */
export function emptyDeferredBusinessJourney(input: {
  totalLeads: number;
  applications: number;
  confirmed: number;
  /** Optional stock KPIs so the Command Center funnel still renders without a full journey scan. */
  selected?: number;
  offers?: number;
  scope?: AdmissionsPopulationScope | null;
}): BusinessJourneyDashboardAnalytics {
  const applications = Math.max(0, input.applications);
  const confirmed = Math.max(0, input.confirmed);
  const selected = Math.max(0, input.selected ?? 0);
  const offers = Math.max(0, input.offers ?? 0);
  const scope = normalizeScope(input.scope);

  // Light KPI ladder (monotonic) — keeps the funnel card usable without Business Journey scans.
  const round4 = Math.max(offers, confirmed);
  const round3 = Math.max(selected, round4);
  const round2 = Math.max(round3, Math.min(applications, round3 || applications));
  const round1 = Math.max(applications, round2);
  const funnelCounts = {
    applications,
    ROUND_1_MET: round1,
    ROUND_2_INTERVIEW: round2,
    ROUND_3_COUNSELLING: round3,
    ROUND_4_FEES: round4,
    ROUND_5_CONFIRMATION: Math.max(confirmed, Math.min(round4, confirmed || round4)),
    CONFIRMED: confirmed,
  };

  return {
    overview: {
      totalLeads: Math.max(0, input.totalLeads),
      applications,
      inAdmissionRounds: Math.max(0, applications - confirmed),
      activeInJourney: Math.max(0, applications - confirmed),
      readyToConfirm: Math.max(0, round4 - confirmed),
      confirmed,
      conversionPercent:
        applications > 0 ? Math.round((confirmed / applications) * 1000) / 10 : null,
    },
    seatHealth: computeSeatCapacityHealth({ capacities: [], confirmed }),
    scope,
    funnel: buildBusinessFunnelStages(funnelCounts, scope),
    processQueue: [],
  };
}

const ANALYTICS_APPLICATION_BATCH_SIZE = 500;
const APPLICATION_UNIVERSITY_UNSET = "NONE";

function normalizeScope(input?: AdmissionsPopulationScope | null): AdmissionsPopulationScope {
  const university = input?.awardingUniversityId?.trim() ?? "";
  return {
    cycleId: input?.cycleId || undefined,
    programmeId: input?.programmeId || undefined,
    intakeId: input?.intakeId || undefined,
    offeringId: input?.offeringId || undefined,
    awardingUniversityId:
      university === APPLICATION_UNIVERSITY_UNSET || university ? university : undefined,
  };
}

function scopeWithoutUniversity(scope: AdmissionsPopulationScope): AdmissionsPopulationScope {
  return {
    cycleId: scope.cycleId,
    programmeId: scope.programmeId,
    intakeId: scope.intakeId,
    offeringId: scope.offeringId,
  };
}

async function loadScopedApplicationRows(
  institutionId: string,
  scope: AdmissionsPopulationScope,
): Promise<
  Array<{
    id: string;
    status: AdmissionApplicationStatus;
    offeringId: string;
  }>
> {
  const supabase = await createAuthenticatedServerClient();
  const select = `
      id,
      status,
      admission_program_offering_id,
      admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
        id,
        programme_id,
        admission_intake_id,
        admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner (
          admission_cycle_id
        )
      )
    `;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  function applyScope(request: any): any {
    let next = request.eq("institution_id", institutionId);
    if (scope.offeringId) {
      next = next.eq("admission_program_offering_id", scope.offeringId);
    }
    if (scope.programmeId) {
      next = next.eq("admission_program_offerings.programme_id", scope.programmeId);
    }
    if (scope.intakeId) {
      next = next.eq("admission_program_offerings.admission_intake_id", scope.intakeId);
    }
    if (scope.cycleId) {
      next = next.eq(
        "admission_program_offerings.admission_intakes.admission_cycle_id",
        scope.cycleId,
      );
    }
    if (scope.awardingUniversityId === APPLICATION_UNIVERSITY_UNSET) {
      next = next.is("awarding_university_id", null);
    } else if (scope.awardingUniversityId) {
      next = next.eq("awarding_university_id", scope.awardingUniversityId);
    }
    return next;
  }

  const { count, error: countError } = await applyScope(
    supabase.from("admission_applications").select(select, { count: "exact", head: true }),
  );
  if (countError) throw new AppError("INTERNAL_ERROR");

  type AnalyticsApplicationRow = {
    id: string;
    status: AdmissionApplicationStatus;
    admission_program_offering_id: string;
  };
  let data: AnalyticsApplicationRow[] = [];
  try {
    data = await collectBoundedPages(
      async (from, to) => {
        const { data: pageRows, error } = await applyScope(
          supabase.from("admission_applications").select(select),
        )
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
        if (error) {
          return {
            rows: [],
            error: {
              code: error.code,
              message: error.message,
              details: error.details,
              hint: error.hint,
            },
          };
        }
        return { rows: (pageRows ?? []) as AnalyticsApplicationRow[] };
      },
      {
        pageSize: ANALYTICS_APPLICATION_BATCH_SIZE,
        expectedTotal: typeof count === "number" ? count : null,
      },
    );
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Admissions analytics application fetch failed", {
        message: error.message,
        code: error.causeError?.code ?? error.code,
      });
      throw new AppError("INTERNAL_ERROR");
    }
    throw error;
  }

  return data.map((row) => ({
    id: row.id as string,
    status: row.status as AdmissionApplicationStatus,
    offeringId: row.admission_program_offering_id as string,
  }));
}

async function loadSeatHealthForScope(
  institutionId: string,
  scope: AdmissionsPopulationScope,
  confirmed: number,
): Promise<SeatCapacityHealth> {
  const supabase = await createAuthenticatedServerClient();
  let request = supabase
    .from("admission_program_offerings")
    .select(
      `
      id,
      seat_capacity,
      admission_intake_id,
      programme_id,
      admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner (
        admission_cycle_id
      )
    `,
    )
    .eq("institution_id", institutionId)
    .neq("status", "ARCHIVED");

  if (scope.offeringId) request = request.eq("id", scope.offeringId);
  if (scope.programmeId) request = request.eq("programme_id", scope.programmeId);
  if (scope.intakeId) request = request.eq("admission_intake_id", scope.intakeId);
  if (scope.cycleId) {
    request = request.eq("admission_intakes.admission_cycle_id", scope.cycleId);
  }

  const { data, error } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");

  const rows = data ?? [];
  if (rows.length === 0) {
    return computeSeatCapacityHealth({ capacities: [], confirmed });
  }

  // Single offering scope → exact capacity. Programme/cycle multi-offering →
  // aggregate only when every offering reports a numeric capacity.
  const capacities = rows.map((row) =>
    row.seat_capacity == null ? null : Number(row.seat_capacity),
  );
  return computeSeatCapacityHealth({ capacities, confirmed });
}

/**
 * Loads scoped application snapshots once and derives college-facing
 * funnel (reached-stage) + process queue (current workload) from the shared
 * business-journey helper — same semantics as Applications list filters.
 */
export async function getBusinessJourneyDashboardAnalytics(input?: {
  totalLeads?: number;
  scope?: AdmissionsPopulationScope | null;
}): Promise<BusinessJourneyDashboardAnalytics> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  const ctx = await requireAdmissionsReportsViewer();
  const institutionId = ctx.session.user.institution_id;
  const scope = normalizeScope(input?.scope);

  const applications = await loadScopedApplicationRows(institutionId, scope);
  const snapshotsMap = await loadBusinessJourneySnapshots({
    institutionId,
    applications,
  });
  const snapshots = [...snapshotsMap.values()];

  const funnelCounts = countBusinessFunnelFromSnapshots(snapshots);
  const queueCounts = countBusinessQueueFromSnapshots(snapshots);
  const overviewCounts = countBusinessOverviewFromSnapshots(snapshots);
  // Capacity stays offering-wide. University selection does not change seat_capacity.
  const seatScope = scopeWithoutUniversity(scope);
  const seatApplications = scope.awardingUniversityId
    ? await loadScopedApplicationRows(institutionId, seatScope)
    : applications;
  const seatSnapshots = scope.awardingUniversityId
    ? [
        ...(
          await loadBusinessJourneySnapshots({
            institutionId,
            applications: seatApplications,
          })
        ).values(),
      ]
    : snapshots;
  const seatConfirmed = countBusinessOverviewFromSnapshots(seatSnapshots).confirmed;
  const seatHealth = await loadSeatHealthForScope(institutionId, seatScope, seatConfirmed);

  return {
    overview: {
      totalLeads: input?.totalLeads ?? 0,
      applications: overviewCounts.applications,
      inAdmissionRounds: overviewCounts.inAdmissionRounds,
      activeInJourney: overviewCounts.activeInJourney,
      readyToConfirm: overviewCounts.readyToConfirm,
      confirmed: overviewCounts.confirmed,
      conversionPercent: overviewCounts.conversionPercent,
    },
    seatHealth,
    scope,
    funnel: buildBusinessFunnelStages(funnelCounts, scope),
    processQueue: BUSINESS_QUEUE_STAGE_ORDER.map((stage) => ({
      key: stage.key,
      label: stage.label,
      value: queueCounts[stage.key] ?? 0,
      href: applicationsHrefForBusinessRound(stage.roundId, scope),
    })),
  };
}

/** Applications page operations metrics — same helpers as Dashboard. */
export async function getApplicationsOperationsAnalytics(
  scope?: AdmissionsPopulationScope | null,
): Promise<BusinessJourneyDashboardAnalytics> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
  await requireAdmissionsUser();
  return getBusinessJourneyDashboardAnalytics({ scope });
}

export function applicationsScopeLabel(input: {
  cycleName?: string | null;
  programmeName?: string | null;
  offeringName?: string | null;
  intakeName?: string | null;
}): string {
  const parts: string[] = [];
  if (input.cycleName) parts.push(input.cycleName);
  else parts.push("All cycles");
  if (input.programmeName) parts.push(input.programmeName);
  else parts.push("All programmes");
  if (input.offeringName) parts.push(input.offeringName);
  else if (input.intakeName) parts.push(input.intakeName);
  return parts.join(" · ");
}

export { appendScopeToHref };
