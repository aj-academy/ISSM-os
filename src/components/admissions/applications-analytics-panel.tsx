"use client";

import { useEffect, useState, useEffectEvent } from "react";
import {
  ApplicationsOpsAnalyticsFallback,
  ApplicationsOpsAnalyticsView,
  type ApplicationsOperationsAnalyticsViewModel,
} from "@/components/admissions/applications-ops-analytics-view";
import type { AdmissionsPopulationScope } from "@/lib/admissions/business-journey";
import { loadApplicationsOperationsAnalyticsAction } from "@/server/actions/admissions-applications-analytics";

/**
 * Loads journey analytics after the Applications list has painted.
 * Prefers `preloaded` when Command Center drill-down already computed the journey.
 */
export function ApplicationsAnalyticsPanel({
  scope,
  preloaded = null,
  awardingUniversityId = "",
}: {
  scope: AdmissionsPopulationScope;
  preloaded?: ApplicationsOperationsAnalyticsViewModel | null;
  awardingUniversityId?: string;
}) {
  const [analytics, setAnalytics] = useState<ApplicationsOperationsAnalyticsViewModel | null>(
    preloaded,
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(!preloaded);

  const load = useEffectEvent(async () => {
    if (preloaded) {
      setAnalytics(preloaded);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    const result = await loadApplicationsOperationsAnalyticsAction(scope);
    if (!result.ok) {
      setAnalytics(null);
      setError(result.message);
      setLoading(false);
      return;
    }
    setAnalytics(result.analytics);
    setLoading(false);
  });

  useEffect(() => {
    void load();
  }, [
    preloaded,
    scope.cycleId,
    scope.programmeId,
    scope.offeringId,
    scope.intakeId,
    scope.awardingUniversityId,
  ]);

  if (loading) return <ApplicationsOpsAnalyticsFallback />;
  if (error) {
    return (
      <div className="rounded-[10px] border border-[var(--issm-line)] px-4 py-6 text-[13px] text-[var(--issm-muted)]">
        {error}
      </div>
    );
  }
  if (!analytics) return <ApplicationsOpsAnalyticsFallback />;
  return (
    <ApplicationsOpsAnalyticsView
      analytics={analytics}
      awardingUniversityId={awardingUniversityId}
    />
  );
}
