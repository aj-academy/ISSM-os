import { AccessRecovery } from "@/components/auth/access-recovery";
import { authorizedDashboardHref } from "@/server/authz/authorized-home";

export const dynamic = "force-dynamic";

export default async function UnauthorizedPage() {
  const dashboardHref = await authorizedDashboardHref();
  return (
    <AccessRecovery
      title="Access denied"
      description="You do not have permission to open that page. Your session is unchanged. If you believe this is a mistake, contact the college administrator."
      dashboardHref={dashboardHref}
    />
  );
}
