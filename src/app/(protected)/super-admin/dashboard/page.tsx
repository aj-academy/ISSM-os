import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminDashboardView } from "@/components/super-admin/dashboard-view";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { getGlobalSuperAdminDashboard } from "@/server/services/global-admin/dashboard";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminDashboardPage() {
  const session = await guardGlobalSuperAdminRoute();
  let data: Awaited<ReturnType<typeof getGlobalSuperAdminDashboard>> | null = null;
  let loadError: string | undefined;
  try {
    data = await getGlobalSuperAdminDashboard();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
  }

  return (
    <DashboardShell
      title="Global Super Admin"
      roleLabel="Global Super Admin"
      productLabel="Global Platform"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      pageSubtitle="Institution-wide platform console"
    >
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
      {data ? <SuperAdminDashboardView data={data} /> : null}
    </DashboardShell>
  );
}
