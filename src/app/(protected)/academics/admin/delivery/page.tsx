import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { adminOpsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { DeliveryMonitor } from "@/components/notifications/delivery-monitor";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listDeliveryMonitor, listFailedDeliveries } from "@/server/services/notifications/delivery-queue";

export const dynamic = "force-dynamic";

export default async function SuperAdminDeliveryPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);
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
    <AcademicsDeskPageChrome
      title="Delivery"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminOpsSubnav()}
      subnavAriaLabel="Operations"
    >
      <div className="space-y-4">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        <DeliveryMonitor summaries={summaries} failed={failed} />
      </div>
    </AcademicsDeskPageChrome>
  );
}
