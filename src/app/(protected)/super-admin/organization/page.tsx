import { GlobalSuperAdminPageShell } from "@/components/layout/global-super-admin-page-shell";
import { SuperAdminOrganizationWorkspace } from "@/components/super-admin/organization-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { getOrganizationOverview } from "@/server/services/global-admin/organization";

export const dynamic = "force-dynamic";

export default async function GlobalSuperAdminOrganizationPage() {
  const session = await guardGlobalSuperAdminRoute();
  let initial: Awaited<ReturnType<typeof getOrganizationOverview>> = {
    purpose:
      "Organization defines the operational structure of ISSM OS. Campuses determine where staff, students and campus-owned activity belong.",
    campusVsUniversity: {
      campus: "Campus = operational/security boundary",
      awardingUniversity: "Awarding University = academic affiliation/award context",
    },
    timeZone: null,
    campuses: [],
  };
  let loadError: string | undefined;
  try {
    initial = await getOrganizationOverview();
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Organization data could not be loaded.";
  }

  return (
    <GlobalSuperAdminPageShell
      session={session}
      title="Organization"
      sidebarCurrent="organization"
      description="Organization defines the operational structure of ISSM OS. Campuses determine where staff, students and campus-owned activity belong."
    >
      <SuperAdminOrganizationWorkspace initial={initial} loadError={loadError} />
    </GlobalSuperAdminPageShell>
  );
}
