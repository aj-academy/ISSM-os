import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminAdminsPage() {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Admins"
      sidebarCurrent="admins"
      description="Assign Module Admins per product module. Global Super Admin remains a single institution-wide platform role."
    >
      <p className="text-sm text-muted-foreground">
        Admin assignment UI is reserved for a later phase. Module Admin grants live in
        user_module_roles.
      </p>
    </GlobalSuperAdminPageShell>
  );
}
