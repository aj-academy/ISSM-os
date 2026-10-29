import "server-only";

import type { AdmissionsPopulationScope } from "@/lib/admissions/business-journey";
import {
  getDashboardAnalytics,
  getDashboardPrimaryAnalytics,
  getDashboardSecondaryAnalytics,
  type AdmissionsDashboardAnalytics,
  type DashboardSecondaryAnalytics,
} from "@/server/services/admissions/reporting";

export type AdmissionsFunnelStage = AdmissionsDashboardAnalytics["funnel"][number];

/**
 * Command Center metrics. This is a thin adapter over the shared reporting
 * service (see src/server/services/admissions/reporting/index.ts) so the
 * dashboard and the Reports workspace always compute funnel/programme/
 * source/counsellor numbers the same way — no metric is defined twice.
 */
export type AdmissionsCommandCenterMetrics = AdmissionsDashboardAnalytics;
export type AdmissionsCommandCenterSecondary = DashboardSecondaryAnalytics;

function dateFilterPayload(dateFilters?: {
  datePreset?: string;
  from?: string | null;
  to?: string | null;
}) {
  return {
    datePreset: dateFilters?.datePreset ?? "LAST_30_DAYS",
    from: dateFilters?.from ?? undefined,
    to: dateFilters?.to ?? undefined,
  };
}

export async function getAdmissionsCommandCenterMetrics(
  scope?: AdmissionsPopulationScope | null,
  dateFilters?: {
    datePreset?: string;
    from?: string | null;
    to?: string | null;
  },
): Promise<AdmissionsCommandCenterMetrics> {
  return getDashboardAnalytics(dateFilterPayload(dateFilters), scope);
}

export async function getAdmissionsCommandCenterPrimaryMetrics(
  scope?: AdmissionsPopulationScope | null,
  dateFilters?: {
    datePreset?: string;
    from?: string | null;
    to?: string | null;
  },
): Promise<AdmissionsCommandCenterMetrics> {
  return getDashboardPrimaryAnalytics(dateFilterPayload(dateFilters), scope);
}

export async function getAdmissionsCommandCenterSecondaryMetrics(
  scope?: AdmissionsPopulationScope | null,
  dateFilters?: {
    datePreset?: string;
    from?: string | null;
    to?: string | null;
  },
): Promise<AdmissionsCommandCenterSecondary> {
  return getDashboardSecondaryAnalytics(dateFilterPayload(dateFilters), scope);
}
