import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { DeliveryMonitor } from "@/components/notifications/delivery-monitor";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listDeliveryMonitor, listFailedDeliveries } from "@/server/services/notifications/delivery-queue";

export const dynamic = "force-dynamic";

export default async function SuperAdminDeliveryPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const summaries = configured
    ? await listDeliveryMonitor().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Delivery monitor could not be loaded.";
        return [];
      })
    : [];
  const failed = configured
    ? await listFailedDeliveries().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Delivery monitor could not be loaded.";
        return [];
      })
    : [];

  return (
    <DashboardShell
      title="Delivery monitoring"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="delivery" />}
    >
      <div className="space-y-4">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        <p className="text-sm text-muted-foreground">
          Institution delivery logs only. Coordinator institution-wide visibility is deferred until it can be scoped safely.
        </p>
        <DeliveryMonitor summaries={summaries} failed={failed} />
      </div>
    </DashboardShell>
  );
}
