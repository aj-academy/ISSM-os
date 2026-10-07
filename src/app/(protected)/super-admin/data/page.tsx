import { PlatformDataOverview } from "@/components/super-admin/platform-data-overview";
import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  getPlatformDataOverview,
  type PlatformDataOverviewDto,
} from "@/server/services/global-admin/platform-data";

export const dynamic = "force-dynamic";

const EMPTY_OVERVIEW: PlatformDataOverviewDto = {
  admissions: { leads: 0, applications: 0, confirmed: 0, enrolled: 0 },
  academics: { students: 0, faculty: 0, programmes: 0, enrolments: 0 },
  placements: { companies: 0, drives: 0, registrations: 0, offers: 0 },
};

export default async function GlobalSuperAdminDataOverviewPage() {
  const session = await guardGlobalSuperAdminRoute();
  let overview = EMPTY_OVERVIEW;
  let loadError: string | undefined;
  try {
    overview = await getPlatformDataOverview();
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
      description="Read-only institution-wide counts across Admissions, Academics, and Placements."
    >
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      <PlatformDataOverview overview={overview} />
    </GlobalSuperAdminPageShell>
  );
}
