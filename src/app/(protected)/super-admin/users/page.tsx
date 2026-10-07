import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminUsersWorkspace } from "@/components/super-admin/users-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listPlatformUsers } from "@/server/services/global-admin/platform-access";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminUsersPage() {
  const session = await guardGlobalSuperAdminRoute();
  let users: Awaited<ReturnType<typeof listPlatformUsers>> = [];
  let loadError: string | undefined;
  try {
    users = await listPlatformUsers();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Users could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Users / Access"
      sidebarCurrent="users"
      description="Platform user directory with roles, module access, Module Admin status, and existing module roles."
    >
      <SuperAdminUsersWorkspace initialUsers={users} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
