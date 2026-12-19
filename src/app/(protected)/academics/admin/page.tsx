import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AdminDashboardDesk } from "@/components/dashboard/admin-dashboard-desk";
import { DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/**
 * Academics Admin dashboard — shell via RSC, KPIs via deferred JSON
 * (overview first, widgets second). Mirrors Admissions desk-bootstrap split.
 */
export default async function AcademicAdminDashboardPage() {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  const deskAuth = configured ? await resolveSoftDeskAuthStamp(session) : null;

  return (
    <AcademicsDeskPageChrome title="Academics Admin" showBack={false} className="space-y-5">
      {!configured ? <DashboardUnconfigured /> : null}
      <AdminDashboardDesk
        configured={configured}
        deskAuthKey={deskAuth?.authKey}
        selectedCampusId={deskAuth?.campusId}
      />
    </AcademicsDeskPageChrome>
  );
}
