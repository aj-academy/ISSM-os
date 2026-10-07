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
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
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

function normalizeScope(input?: AdmissionsPopulationScope | null): AdmissionsPopulationScope {
  return {
    cycleId: input?.cycleId || undefined,
    programmeId: input?.programmeId || undefined,
    intakeId: input?.intakeId || undefined,
    offeringId: input?.offeringId || undefined,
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
  let request = supabase
    .from("admission_applications")
    .select(
      `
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
    `,
    )
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false });

  if (scope.offeringId) {
    request = request.eq("admission_program_offering_id", scope.offeringId);
  }
  if (scope.programmeId) {
    request = request.eq("admission_program_offerings.programme_id", scope.programmeId);
  }
  if (scope.intakeId) {
    request = request.eq("admission_program_offerings.admission_intake_id", scope.intakeId);
  }
  if (scope.cycleId) {
    request = request.eq(
      "admission_program_offerings.admission_intakes.admission_cycle_id",
      scope.cycleId,
    );
  }

  const { data, error } = await request;
  if (error) throw new AppError("INTERNAL_ERROR");

  return (data ?? []).map((row) => ({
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
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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
  const seatHealth = await loadSeatHealthForScope(
    institutionId,
    scope,
    overviewCounts.confirmed,
  );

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
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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
