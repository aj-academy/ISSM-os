import { DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { EmailPolicyForm } from "@/components/notifications/email-policy-form";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getEmailEventPolicy } from "@/server/services/notifications/policy-admin";

export const dynamic = "force-dynamic";

export default async function SuperAdminEmailPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  const policy = await getEmailEventPolicy();

  return (
    <DashboardShell
      title="Email settings"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      sidebarCurrent="email"
    >
      <div className="space-y-4">
        {!configured ? <DashboardUnconfigured /> : null}
        <EmailPolicyForm policy={policy} />
      </div>
    </DashboardShell>
  );
}
