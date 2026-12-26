import { Suspense } from "react";
import {
  AdmissionsCommandCenter,
  buildCommandCenterAttention,
  CommandCenterAttentionGrid,
  CommandCenterAttentionSummary,
} from "@/components/admissions/command-center";
import { CommandCenterSecondaryCharts } from "@/components/admissions/command-center-secondary";
import { AdmissionsProgressLoader } from "@/components/admissions/ui";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  hasAdvancedCommandCenterFilters,
  withCommandCenterFilters,
  type CommandCenterFilterOptions,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { isAppError } from "@/lib/errors/app-error";
import type { AdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";
import {
  getCommandCenterAttentionCounts,
  getCommandCenterPrimaryMetrics,
  getCommandCenterSecondaryMetrics,
} from "@/server/services/admissions/command-center-population";

function attentionCountsDefer(roleLabel: string) {
  return !/reviewer/i.test(roleLabel) && !/panel/i.test(roleLabel);
}

function AttentionSummaryFallback() {
  return (
    <div className="flex min-h-[6.25rem] items-center justify-center rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)]">
      <IssmLoader variant="inline" label="Loading attention" />
    </div>
  );
}

async function StreamedAttention({
  filters,
  roleLabel,
  metrics,
  part,
}: {
  filters: CommandCenterFilters;
  roleLabel: string;
  metrics: AdmissionsCommandCenterMetrics;
  part: "summary" | "grid";
}) {
  const attention = await getCommandCenterAttentionCounts(filters);
  const view = buildCommandCenterAttention({
    roleLabel,
    linkTo: (href) => withCommandCenterFilters(href, filters),
    kpis: {
      pendingDocuments: metrics.kpis.pendingDocuments ?? attention.pendingDocuments,
      pendingEligibility: metrics.kpis.pendingEligibility ?? attention.pendingEligibility,
      upcomingInterviews: metrics.kpis.upcomingInterviews ?? attention.upcomingInterviews,
    },
    queues: {
      followUpsToday: metrics.queues.followUpsToday,
      overdueFollowUps: metrics.queues.overdueFollowUps,
      unassignedLeads: metrics.queues.unassignedLeads,
      upcomingInterviews: metrics.queues.upcomingInterviews ?? attention.upcomingInterviews,
      openTasks: metrics.queues.openTasks ?? attention.openTasks,
      callbacksDue: metrics.queues.callbacksDue ?? attention.callbacksDue,
    },
  });
  return part === "summary" ? (
    <CommandCenterAttentionSummary view={view} />
  ) : (
    <CommandCenterAttentionGrid view={view} />
  );
}

function SecondaryChartsFallback() {
  return (
    <AdmissionsProgressLoader
      label="Loading charts…"
      detail="Lead source and team performance load after executive KPIs."
      tone="brand"
      align="center"
    />
  );
}

async function SecondaryChartsStreamed({
  filters,
  showApplicationMetrics,
}: {
  filters: CommandCenterFilters;
  showApplicationMetrics: boolean;
}) {
  let secondary: Awaited<ReturnType<typeof getCommandCenterSecondaryMetrics>> = null;
  let loadError: string | undefined;
  try {
    secondary = await getCommandCenterSecondaryMetrics(filters);
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Secondary analytics could not be loaded.";
  }
  if (loadError) {
    return (
      <div className="rounded-[10px] border border-[var(--issm-line)] px-4 py-6 text-[13px] text-[var(--issm-muted)]">
        {loadError}
      </div>
    );
  }
  if (!secondary) return null;
  return (
    <CommandCenterSecondaryCharts
      secondary={secondary}
      filters={filters}
      showApplicationMetrics={showApplicationMetrics}
    />
  );
}

export async function DashboardMetricsPanel({
  filters,
  filterOptions,
  roleLabel,
  showApplicationMetrics,
  institutionName,
  institutionShortName,
  canManageTeam,
  canManageLeads,
  canManageSetup,
  configured,
  scopeLabel,
}: {
  filters: CommandCenterFilters;
  filterOptions: CommandCenterFilterOptions;
  roleLabel: string;
  showApplicationMetrics: boolean;
  institutionName: string;
  institutionShortName?: string | null;
  canManageTeam: boolean;
  canManageLeads: boolean;
  canManageSetup: boolean;
  configured: boolean;
  scopeLabel?: string;
}) {
  const streamSecondary = configured && !hasAdvancedCommandCenterFilters(filters);
  const deferAttention = streamSecondary && attentionCountsDefer(roleLabel);

  let metrics = null;
  let loadError: string | undefined;
  try {
    metrics = await getCommandCenterPrimaryMetrics(filters);
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Admissions Dashboard metrics could not be loaded.";
  }

  return (
    <AdmissionsCommandCenter
      metrics={metrics}
      roleLabel={roleLabel}
      showApplicationMetrics={showApplicationMetrics}
      institutionName={institutionName}
      institutionShortName={institutionShortName}
      canManageTeam={canManageTeam}
      canManageLeads={canManageLeads}
      canManageSetup={canManageSetup}
      configured={configured}
      loadError={loadError}
      scopeLabel={scopeLabel}
      filters={filters}
      filterOptions={filterOptions}
      deferSecondaryCharts={streamSecondary && !loadError}
      deferAttentionCounts={Boolean(deferAttention && metrics && !loadError)}
      attentionSummarySlot={
        deferAttention && metrics && !loadError ? (
          <Suspense fallback={<AttentionSummaryFallback />}>
            <StreamedAttention
              filters={filters}
              roleLabel={roleLabel}
              metrics={metrics}
              part="summary"
            />
          </Suspense>
        ) : null
      }
      attentionSlot={
        deferAttention && metrics && !loadError ? (
          <Suspense fallback={<AdmissionsProgressLoader label="Loading queues…" tone="brand" align="center" />}>
            <StreamedAttention
              filters={filters}
              roleLabel={roleLabel}
              metrics={metrics}
              part="grid"
            />
          </Suspense>
        ) : null
      }
      secondaryFunnelSlot={null}
      secondarySlot={
        streamSecondary && !loadError ? (
          <Suspense fallback={<SecondaryChartsFallback />}>
            <SecondaryChartsStreamed filters={filters} showApplicationMetrics={showApplicationMetrics} />
          </Suspense>
        ) : null
      }
    />
  );
}
