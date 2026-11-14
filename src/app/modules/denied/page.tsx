import { AccessRecovery } from "@/components/auth/access-recovery";
import { MODULE_LABEL, parseOsModule } from "@/lib/modules/catalog";
import { authorizedDashboardHref } from "@/server/authz/authorized-home";

export const dynamic = "force-dynamic";

export default async function ModuleDeniedPage({
  searchParams,
}: {
  searchParams: Promise<{ module?: string }>;
}) {
  const { module: raw } = await searchParams;
  const moduleCode = parseOsModule(raw);
  const label = moduleCode ? MODULE_LABEL[moduleCode] : "this ISSM module";
  const dashboardHref = await authorizedDashboardHref();

  return (
    <AccessRecovery
      title="You do not have access to this ISSM module."
      description={
        moduleCode
          ? `${label} is not assigned to your account. Your other workspaces are unchanged. Contact the college administrator if you need access.`
          : "That ISSM module is not assigned to your account. Contact the college administrator if you need access."
      }
      dashboardHref={dashboardHref}
    />
  );
}
