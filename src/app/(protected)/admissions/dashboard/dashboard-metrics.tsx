import { Suspense } from "react";
import { AdmissionsCommandCenter } from "@/components/admissions/command-center";
import { CommandCenterSecondaryCharts } from "@/components/admissions/command-center-secondary";
import {
  hasAdvancedCommandCenterFilters,
  type CommandCenterFilterOptions,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { isAppError } from "@/lib/errors/app-error";
import {
  getCommandCenterPrimaryMetrics,
  getCommandCenterSecondaryMetrics,
} from "@/server/services/admissions/command-center-population";

function SecondaryChartsFallback() {
  return (
    <div
      className="space-y-4 rounded-[10px] border border-dashed border-[var(--issm-line)] px-4 py-8"
      aria-busy="true"
      aria-label="Loading secondary analytics"
    >
      <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">
        Loading Business Journey and charts…
      </p>
      <p className="m-0 text-[12px] text-[var(--issm-muted)]">
        Funnel, process queue, growth trend, and rankings load after executive and pipeline KPIs.
      </p>
    </div>
  );
}

async function SecondaryChartsFromPromise({
  promise,
  linkFilters,
}: {
  promise: ReturnType<typeof getCommandCenterSecondaryMetrics>;
  linkFilters: CommandCenterFilters;
}) {
  let secondary: Awaited<typeof promise> = null;
  let loadError: string | undefined;
  try {
    secondary = await promise;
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
  return <CommandCenterSecondaryCharts secondary={secondary} filters={linkFilters} />;
}

export async function DashboardMetricsPanel({
  filters,
  filterOptions,
  roleLabel,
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
  institutionName: string;
  institutionShortName?: string | null;
  canManageTeam: boolean;
  canManageLeads: boolean;
  canManageSetup: boolean;
  configured: boolean;
  scopeLabel?: string;
}) {
  const streamSecondary = configured && !hasAdvancedCommandCenterFilters(filters);

  // Kick secondary off immediately so it overlaps primary instead of starting after KPIs.
  const secondaryPromise = streamSecondary
    ? getCommandCenterSecondaryMetrics(filters)
    : Promise.resolve(null);

  let metrics = null;
  let loadError: string | undefined;
  try {
    metrics = await getCommandCenterPrimaryMetrics(filters);
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Command Center metrics could not be loaded.";
  }

  return (
    <AdmissionsCommandCenter
      metrics={metrics}
      roleLabel={roleLabel}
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
      secondarySlot={
        streamSecondary && !loadError ? (
          <Suspense fallback={<SecondaryChartsFallback />}>
            <SecondaryChartsFromPromise promise={secondaryPromise} linkFilters={filters} />
          </Suspense>
        ) : null
      }
    />
  );
}
