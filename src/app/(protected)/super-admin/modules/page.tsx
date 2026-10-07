import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminModulesWorkspace } from "@/components/super-admin/modules-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listModuleCatalogue } from "@/server/services/global-admin/governance";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminModulesPage() {
  const session = await guardGlobalSuperAdminRoute();
  let modules: Awaited<ReturnType<typeof listModuleCatalogue>> = [];
  let loadError: string | undefined;
  try {
    modules = await listModuleCatalogue();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Modules could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Modules"
      sidebarCurrent="modules"
      description="Product modules with access and Module Admin counts. Operational work stays inside each module."
    >
      <SuperAdminModulesWorkspace modules={modules} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
