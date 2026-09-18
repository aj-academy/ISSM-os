import { DashboardShell } from "@/components/layout/dashboard-shell";
import { CompanyWorkspace } from "@/components/placement/company-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseListQuery } from "@/lib/pagination";
import { PLACEMENTS_COMPANIES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listPlacementCompanies } from "@/server/services/placement/companies";

export const dynamic = "force-dynamic";

export default async function PlacementsCompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const params = await searchParams;
  const query = parseListQuery({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status,
  });
  const configured = isPublicSupabaseConfigured();
  let rows: Record<string, string | number | null>[] = [];
  let total = 0;
  let loadError: string | undefined;

  if (configured) {
    try {
      const list = await listPlacementCompanies(query);
      rows = list.items as unknown as Record<string, string | number | null>[];
      total = list.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Companies could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Companies"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-companies"
      module="PLACEMENTS"
      pageSubtitle="Placement employers"
    >
      <div className="space-y-2">
        <p className="text-sm text-[var(--issm-muted)]">
          Maintain Placement employer records for this institution.
        </p>
        <CompanyWorkspace
          rows={rows}
          total={total}
          page={query.page}
          pageSize={query.pageSize}
          search={query.search}
          status={query.status}
          configured={configured}
          loadError={loadError}
          basePath={PLACEMENTS_COMPANIES}
        />
      </div>
    </DashboardShell>
  );
}
