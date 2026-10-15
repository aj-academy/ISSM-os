import { PlatformDataOverview } from "@/components/super-admin/platform-data-overview";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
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
      title="Global Data"
      sidebarCurrent="data"
      description="Campus figures follow the selector. Shared records stay across all campuses."
    >
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {overview && !loadError ? (
        <PlatformDataOverview overview={overview} campusName={campusName} />
      ) : null}
    </GlobalSuperAdminPageShell>
  );
}
