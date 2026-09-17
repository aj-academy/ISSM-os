import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminSettingsPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Settings"
      sidebarCurrent="settings"
      description="Institution platform settings. Module-specific configuration remains inside each product module."
    >
      <p className="text-sm text-muted-foreground">No editable settings are exposed in this phase.</p>
    </GlobalSuperAdminPageShell>
  );
}
