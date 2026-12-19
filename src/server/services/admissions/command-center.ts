import "server-only";

import type { AdmissionsPopulationScope } from "@/lib/admissions/business-journey";
import {
  getDashboardAnalytics,
  getDashboardAttentionCounts,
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
  // Reporting presets use PREVIOUS_MONTH; Command Center historically used LAST_MONTH.
  const rawPreset = dateFilters?.datePreset ?? "LAST_7_DAYS";
  const datePreset = rawPreset === "LAST_MONTH" ? "PREVIOUS_MONTH" : rawPreset;
  return {
    datePreset,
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

export async function getAdmissionsCommandCenterAttentionCounts(
  dateFilters?: {
    datePreset?: string;
    from?: string | null;
    to?: string | null;
  },
) {
  return getDashboardAttentionCounts(dateFilterPayload(dateFilters));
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
