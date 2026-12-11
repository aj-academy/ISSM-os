import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminDashboardDesk } from "@/components/super-admin/dashboard-desk";
import { DashboardError } from "@/components/dashboard/dashboard-status";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { getGlobalSuperAdminDashboard } from "@/server/services/global-admin/dashboard";
import { loadDashboardCampusView } from "@/server/services/campuses/access";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminDashboardPage() {
  await guardGlobalSuperAdminRoute();
  let data: Awaited<ReturnType<typeof getGlobalSuperAdminDashboard>> | null = null;
  let loadError: string | undefined;
  let initialCampusId: string | null = null;
  try {
    const [dashboard, campusView] = await Promise.all([
      getGlobalSuperAdminDashboard(),
      loadDashboardCampusView("Global Super Admin").catch(() => null),
    ]);
    data = dashboard;
    initialCampusId = campusView?.selected?.id ?? null;
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      title="Dashboard"
      sidebarCurrent="dashboard"
    >
      {loadError && !data ? <DashboardError message={loadError} /> : null}
      <SuperAdminDashboardDesk
        initialData={data}
        initialLoadError={loadError}
        initialCampusId={initialCampusId}
      />
    </GlobalSuperAdminPageShell>
  );
}
