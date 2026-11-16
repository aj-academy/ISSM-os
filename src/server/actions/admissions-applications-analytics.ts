"use server";

import type { AdmissionsPopulationScope } from "@/lib/admissions/business-journey";
import { isAppError } from "@/lib/errors/app-error";
import { getApplicationsOperationsAnalytics } from "@/server/services/admissions/business-journey-analytics";
import type { ApplicationsOperationsAnalyticsViewModel } from "@/components/admissions/applications-ops-analytics-view";

export type ApplicationsAnalyticsActionResult =
  | { ok: true; analytics: ApplicationsOperationsAnalyticsViewModel }
  | { ok: false; message: string };

/**
 * Deferred Applications ops analytics. Kept off the RSC list critical path so
 * soft navigation can paint the paginated table before journey fan-out finishes.
 */
export async function loadApplicationsOperationsAnalyticsAction(
  scope: AdmissionsPopulationScope,
): Promise<ApplicationsAnalyticsActionResult> {
  try {
    const analytics = await getApplicationsOperationsAnalytics(scope);
    return { ok: true, analytics };
  } catch (error) {
    return {
      ok: false,
      message: isAppError(error)
        ? error.safeMessage
        : "Applications analytics could not be loaded.",
    };
  }
}
