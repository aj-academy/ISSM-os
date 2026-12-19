import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { adminOpsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { EmailPolicyForm } from "@/components/notifications/email-policy-form";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getEmailEventPolicy } from "@/server/services/notifications/policy-admin";

export const dynamic = "force-dynamic";

export default async function SuperAdminEmailPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  const policy = await getEmailEventPolicy();

  return (
    <AcademicsDeskPageChrome
      title="Email"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminOpsSubnav()}
      subnavAriaLabel="Operations"
    >
      <div className="space-y-4">
        {!configured ? <DashboardUnconfigured /> : null}
        <EmailPolicyForm policy={policy} />
      </div>
    </AcademicsDeskPageChrome>
  );
}
