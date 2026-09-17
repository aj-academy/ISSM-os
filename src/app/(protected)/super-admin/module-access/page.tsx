import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminModuleAccessPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Module Access"
      sidebarCurrent="module-access"
      description="Grant or revoke product-module entry for institution users. Management actions will be wired in a later phase."
    >
      <p className="text-sm text-muted-foreground">
        No grant UI yet. Use the provision script or SQL helpers for development identities.
      </p>
    </GlobalSuperAdminPageShell>
  );
}
