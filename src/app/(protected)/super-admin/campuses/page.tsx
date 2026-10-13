import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminCampusesWorkspace } from "@/components/super-admin/campuses-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { listInstitutionCampuses } from "@/server/services/campuses/access";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminCampusesPage() {
  await guardGlobalSuperAdminRoute();
  let campuses: Awaited<ReturnType<typeof listInstitutionCampuses>> = [];
  let loadError: string | undefined;
  try {
    campuses = await listInstitutionCampuses();
  } catch (error) {
    loadError = isAppError(error) ? error.safeMessage : "Campuses could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      title="Campuses"
      sidebarCurrent="campuses"
      description="View campus names, display order, and status. Codes stay stable after they are in use."
    >
      <SuperAdminCampusesWorkspace campuses={campuses} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
