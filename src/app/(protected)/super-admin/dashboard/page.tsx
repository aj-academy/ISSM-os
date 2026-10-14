import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminDashboardView } from "@/components/super-admin/dashboard-view";
import { DashboardError } from "@/components/dashboard/dashboard-status";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { getGlobalSuperAdminDashboard } from "@/server/services/global-admin/dashboard";
import { getPlatformDataOverview } from "@/server/services/global-admin/platform-data";
import { getPlatformStorageOverview } from "@/server/services/global-admin/platform-storage";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminDashboardPage() {
  await guardGlobalSuperAdminRoute();
  let data: Awaited<ReturnType<typeof getGlobalSuperAdminDashboard>> | null = null;
  let platformData: Awaited<ReturnType<typeof getPlatformDataOverview>> | null = null;
  let storageOverview: Awaited<ReturnType<typeof getPlatformStorageOverview>> | null = null;
  let loadError: string | undefined;
  try {
    data = await getGlobalSuperAdminDashboard();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
  }

  // Storage/data oversight loads independently so expensive metadata never blocks KPIs.
  let platformDataError: string | undefined;
  let storageError: string | undefined;
  try {
    platformData = await getPlatformDataOverview();
  } catch (error) {
    platformData = null;
    platformDataError = isAppError(error)
      ? error.safeMessage
      : "Platform data could not be loaded.";
  }
  try {
    storageOverview = await getPlatformStorageOverview();
  } catch (error) {
    storageOverview = null;
    storageError = isAppError(error) ? error.safeMessage : "Storage could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      title="Dashboard"
      sidebarCurrent="dashboard"
      description="Campus operations and shared institution oversight."
    >
      {loadError ? <DashboardError message={loadError} /> : null}
      {data ? (
        <SuperAdminDashboardView
          data={data}
          platformData={platformData}
          storageOverview={storageOverview}
          platformDataError={platformDataError}
          storageError={storageError}
        />
      ) : null}
    </GlobalSuperAdminPageShell>
  );
}
