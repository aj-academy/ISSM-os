import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminRolesWorkspace } from "@/components/super-admin/roles-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listGovernanceRoles } from "@/server/services/global-admin/governance";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminRolesPage() {
  const session = await guardGlobalSuperAdminRoute();
  let roles: Awaited<ReturnType<typeof listGovernanceRoles>> = [];
  let loadError: string | undefined;
  try {
    roles = await listGovernanceRoles();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Roles could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Roles"
      sidebarCurrent="roles"
      description="Read-only catalogue of platform roles, module roles, and Admissions memberships."
    >
      <SuperAdminRolesWorkspace roles={roles} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
