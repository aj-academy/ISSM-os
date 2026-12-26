import { Suspense } from "react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { DashboardMetricsPanel } from "@/app/(protected)/admissions/dashboard/dashboard-metrics";
import {
  commandCenterFilterCount,
  commandCenterEnumOptions,
  parseCommandCenterFilters,
  type CommandCenterFilterOptions,
} from "@/lib/admissions/command-center-filters";
import { ADMISSION_LEAD_SOURCE_LABELS, ADMISSION_LEAD_SOURCES } from "@/types/admissions";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { canViewAdmissionsDashboardApplicationMetrics } from "@/lib/admissions/access";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getAdmissionsDashboardContext } from "@/server/services/admissions/memberships";
import { AdmissionsEmptyState, AdmissionsProgressLoader } from "@/components/admissions/ui";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const EMPTY_FILTER_OPTIONS: CommandCenterFilterOptions = {
  cycles: [],
  programmes: [],
  counsellors: [],
  sources: ADMISSION_LEAD_SOURCES.map((source) => ({
    value: source,
    label: ADMISSION_LEAD_SOURCE_LABELS[source],
  })),
  vendors: [],
  ...commandCenterEnumOptions(),
};

function PrimaryMetricsFallback() {
  return (
    <div className="issm-adm-dashboard-frame">
      <AdmissionsProgressLoader
        label="Loading pipeline KPIs…"
        detail="Executive counts appear first; charts follow."
        tone="brand"
        align="center"
        fullScreen
      />
    </div>
  );
}

async function DashboardStream({
  filters,
  configured,
  scopeLabel,
}: {
  filters: ReturnType<typeof parseCommandCenterFilters>;
  configured: boolean;
  scopeLabel?: string;
}) {
  let context: Awaited<ReturnType<typeof getAdmissionsDashboardContext>> | null = null;
  let contextError: string | undefined;
  const fallback = await guardAdmissionsStaffRoute();

  if (configured) {
    try {
      context = await getAdmissionsDashboardContext();
    } catch (error) {
      contextError = isAppError(error)
        ? error.safeMessage
        : "Admissions dashboard could not be loaded.";
    }
  }

  if (contextError) {
    return <AdmissionsEmptyState title="Unable to load Admissions Dashboard" description={contextError} />;
  }

  const ctx = context ?? fallback;
  const roleLabel = context?.roleLabel ?? (ctx.canManageTeam ? "Admin" : "Admissions");

  return (
    <DashboardMetricsPanel
      filters={filters}
      filterOptions={EMPTY_FILTER_OPTIONS}
      roleLabel={roleLabel}
      showApplicationMetrics={canViewAdmissionsDashboardApplicationMetrics(ctx.admissionsRole)}
      institutionName={context?.institutionName ?? "Current institution"}
      institutionShortName={context?.institutionShortName}
      canManageTeam={ctx.canManageTeam}
      canManageLeads={ctx.canManageLeads}
      canManageSetup={ctx.canManageSetup}
      configured={configured}
      scopeLabel={scopeLabel}
    />
  );
}

export default async function AdmissionsDashboardPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  // Auth runs inside DashboardStream so ShellPageChrome + Suspense fallback paint immediately.
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const filters = parseCommandCenterFilters(params);
  const appliedCount = commandCenterFilterCount(filters);
  const scopeLabel =
    appliedCount > 0
      ? `${appliedCount} ${appliedCount === 1 ? "filter" : "filters"} applied`
      : undefined;

  if (!configured) {
    return (
      <>
        <ShellPageChrome />
        <AdmissionsEmptyState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      </>
    );
  }

  return (
    <>
      <ShellPageChrome />
      <Suspense fallback={<PrimaryMetricsFallback />}>
        <DashboardStream filters={filters} configured={configured} scopeLabel={scopeLabel} />
      </Suspense>
    </>
  );
}
