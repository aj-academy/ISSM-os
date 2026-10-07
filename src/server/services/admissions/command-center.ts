import "server-only";

import type { AdmissionsPopulationScope } from "@/lib/admissions/business-journey";
import { getDashboardAnalytics } from "@/server/services/admissions/reporting";
import type { AdmissionsDashboardAnalytics } from "@/server/services/admissions/reporting";

export type AdmissionsFunnelStage = AdmissionsDashboardAnalytics["funnel"][number];

/**
 * Command Center metrics. This is a thin adapter over the shared reporting
 * service (see src/server/services/admissions/reporting/index.ts) so the
 * dashboard and the Reports workspace always compute funnel/programme/
 * source/counsellor numbers the same way — no metric is defined twice.
 */
export type AdmissionsCommandCenterMetrics = AdmissionsDashboardAnalytics;

export async function getAdmissionsCommandCenterMetrics(
  scope?: AdmissionsPopulationScope | null,
): Promise<AdmissionsCommandCenterMetrics> {
  return getDashboardAnalytics({ datePreset: "LAST_30_DAYS" }, scope);
}
