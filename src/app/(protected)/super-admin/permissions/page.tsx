import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminPermissionsWorkspace } from "@/components/super-admin/permissions-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { getPermissionMatrix } from "@/server/services/global-admin/governance";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminPermissionsPage() {
  const session = await guardGlobalSuperAdminRoute();
  let matrix: Awaited<ReturnType<typeof getPermissionMatrix>> = {
    roleColumns: [],
    permissions: [],
  };
  let loadError: string | undefined;
  try {
    matrix = await getPermissionMatrix();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Permissions could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Permissions"
      sidebarCurrent="permissions"
      description="Read-only role–capability matrix grouped by Platform, Academics, Admissions, and Placements."
    >
      <SuperAdminPermissionsWorkspace matrix={matrix} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
