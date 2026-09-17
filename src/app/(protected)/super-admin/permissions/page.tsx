import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminPermissionsPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Permissions"
      sidebarCurrent="permissions"
      description="Permission catalogue keys are seeded in Phase 8F. Enforcement stays in services and RLS helpers."
    >
      <p className="text-sm text-muted-foreground">
        Browse the catalogue in docs/PERMISSION_CATALOGUE.md. Interactive editing is not enabled yet.
      </p>
    </GlobalSuperAdminPageShell>
  );
}
