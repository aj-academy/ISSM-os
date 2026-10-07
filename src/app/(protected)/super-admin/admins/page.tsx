import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminModuleAdminsWorkspace } from "@/components/super-admin/module-admins-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  listModuleAdmins,
  listPlatformUsers,
} from "@/server/services/global-admin/platform-access";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminAdminsPage() {
  const session = await guardGlobalSuperAdminRoute();
  let admins: Awaited<ReturnType<typeof listModuleAdmins>> = [];
  let users: Awaited<ReturnType<typeof listPlatformUsers>> = [];
  let loadError: string | undefined;
  try {
    [admins, users] = await Promise.all([listModuleAdmins(), listPlatformUsers()]);
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Module admins could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Module Admins"
      sidebarCurrent="admins"
      description="Primary Super Admin staffing function. Module Admins own lower operational roles inside their modules."
    >
      <SuperAdminModuleAdminsWorkspace admins={admins} users={users} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
