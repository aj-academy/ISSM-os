import { DataWorkspaceNav } from "@/components/data-table";
import { PlatformDataOverview } from "@/components/super-admin/platform-data-overview";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { ScopeBadge } from "@/components/data-table";
import { prominentCampusName } from "@/lib/campus/view-context";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { loadSuperAdminCampusView } from "@/server/services/campuses/access";
import { getPlatformDataOverview } from "@/server/services/global-admin/platform-data";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminDataOverviewPage() {
  const session = await guardGlobalSuperAdminRoute();
  let overview: Awaited<ReturnType<typeof getPlatformDataOverview>> | null = null;
  let campusName: string | null = null;
  let loadError: string | undefined;
  try {
    const [data, campus] = await Promise.all([
      getPlatformDataOverview(),
      loadSuperAdminCampusView(),
    ]);
    overview = data;
    campusName = campus?.selected
      ? prominentCampusName(campus.selected) ?? campus.selected.name
      : null;
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Platform data overview could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Data Oversight"
      sidebarCurrent="data"
      description="Review operational and institution-wide records across ISSM modules."
    >
      <div className="mb-4 space-y-3">
        <DataWorkspaceNav />
        <div className="flex flex-wrap items-center gap-2">
          <ScopeBadge kind="campus" label={campusName ?? "Selected campus"} />
          <p className="text-sm text-muted-foreground">
            Campus-owned figures follow the selector above. Some datasets are institution-wide and
            stay the same under either campus.
          </p>
        </div>
      </div>
      {loadError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          {loadError}
        </div>
      ) : null}
      {overview && !loadError ? (
        <PlatformDataOverview overview={overview} campusName={campusName} />
      ) : null}
    </GlobalSuperAdminPageShell>
  );
}
