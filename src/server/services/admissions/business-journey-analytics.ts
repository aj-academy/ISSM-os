import "server-only";

import {
  buildBusinessFunnelStages,
  countBusinessFunnelFromSnapshots,
  countBusinessOverviewFromSnapshots,
  countBusinessQueueFromSnapshots,
  applicationsHrefForBusinessRound,
  BUSINESS_QUEUE_STAGE_ORDER,
  type BusinessFunnelStage,
  type BusinessQueueStageKey,
} from "@/lib/admissions/business-journey";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireAdmissionsReportsViewer } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import type { AdmissionApplicationStatus } from "@/types/admissions";

export type BusinessJourneyDashboardAnalytics = {
  overview: {
    totalLeads: number;
    applications: number;
    inAdmissionRounds: number;
    readyToConfirm: number;
    confirmed: number;
  };
  funnel: BusinessFunnelStage[];
  processQueue: Array<{
    key: BusinessQueueStageKey;
    label: string;
    value: number;
    href: string;
  }>;
};

/**
 * Loads every institution application snapshot once and derives college-facing
 * funnel (reached-stage) + process queue (current workload) from the shared
 * business-journey helper — same semantics as Applications list filters.
 */
export async function getBusinessJourneyDashboardAnalytics(input?: {
  totalLeads?: number;
}): Promise<BusinessJourneyDashboardAnalytics> {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
  const ctx = await requireAdmissionsReportsViewer();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data, error } = await supabase
    .from("admission_applications")
    .select("id, status")
    .eq("institution_id", institutionId)
    .order("created_at", { ascending: false });
  if (error) throw new AppError("INTERNAL_ERROR");

  const applications = (data ?? []).map((row) => ({
    id: row.id as string,
    status: row.status as AdmissionApplicationStatus,
  }));

  const snapshotsMap = await loadBusinessJourneySnapshots({
    institutionId,
    applications,
  });
  const snapshots = [...snapshotsMap.values()];

  const funnelCounts = countBusinessFunnelFromSnapshots(snapshots);
  const queueCounts = countBusinessQueueFromSnapshots(snapshots);
  const overviewCounts = countBusinessOverviewFromSnapshots(snapshots);

  return {
    overview: {
      totalLeads: input?.totalLeads ?? 0,
      applications: overviewCounts.applications,
      inAdmissionRounds: overviewCounts.inAdmissionRounds,
      readyToConfirm: overviewCounts.readyToConfirm,
      confirmed: overviewCounts.confirmed,
    },
    funnel: buildBusinessFunnelStages(funnelCounts),
    processQueue: BUSINESS_QUEUE_STAGE_ORDER.map((stage) => ({
      key: stage.key,
      label: stage.label,
      value: queueCounts[stage.key] ?? 0,
      href: applicationsHrefForBusinessRound(stage.roundId),
    })),
  };
}
