import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminModuleAdminsWorkspace } from "@/components/super-admin/module-admins-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import {
  listModuleAdmins,
  listPlatformUsers,
} from "@/server/services/global-admin/platform-access";
import { listActiveCampuses } from "@/server/services/campuses/access";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminAdminsPage() {
  const session = await guardGlobalSuperAdminRoute();
  let admins: Awaited<ReturnType<typeof listModuleAdmins>> = [];
  let users: Awaited<ReturnType<typeof listPlatformUsers>> = [];
  let campuses: Awaited<ReturnType<typeof listActiveCampuses>> = [];
  let loadError: string | undefined;
  try {
    [admins, users, campuses] = await Promise.all([
      listModuleAdmins(),
      listPlatformUsers(),
      listActiveCampuses(),
    ]);
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Module admins could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Module Administration"
      sidebarCurrent="admins"
      description="Assign the administrator responsible for each module. Module Admins manage their own teams and lower-level roles."
    >
      <SuperAdminModuleAdminsWorkspace
        admins={admins}
        users={users}
        campuses={campuses}
        loadError={loadError}
      />
    </GlobalSuperAdminPageShell>
  );
}
