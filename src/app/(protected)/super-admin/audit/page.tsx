import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminAuditPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Audit"
      sidebarCurrent="audit"
      description="Institution audit history for privileged actions. Full viewer UI is reserved for a later phase."
    >
      <p className="text-sm text-muted-foreground">
        Audit events continue to write through existing auth and service hooks.
      </p>
    </GlobalSuperAdminPageShell>
  );
}
