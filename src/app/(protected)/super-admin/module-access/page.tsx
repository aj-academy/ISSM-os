import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminModuleAccessWorkspace } from "@/components/super-admin/module-access-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listPlatformUsers } from "@/server/services/global-admin/platform-access";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminModuleAccessPage() {
  const session = await guardGlobalSuperAdminRoute();
  let users: Awaited<ReturnType<typeof listPlatformUsers>> = [];
  let loadError: string | undefined;
  try {
    users = await listPlatformUsers();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Module access could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Module Access"
      sidebarCurrent="module-access"
      description="Grant or revoke product-module entry. Module Admin assignment is managed separately under Admins."
    >
      <SuperAdminModuleAccessWorkspace users={users} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
