import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { CompanyWorkspace } from "@/components/placement/company-workspace";
import { adminPlacementSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { placementCompanyDirectoryParams } from "@/lib/placement/company-directory";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listPlacementCompanies } from "@/server/services/placement/companies";

export const dynamic = "force-dynamic";

export default async function PlacementCompaniesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const query = placementCompanyDirectoryParams(params);
  const configured = isPublicSupabaseConfigured();
  let rows: Record<string, string | number | null>[] = [];
  let total = 0;
  let loadError: string | undefined;

  if (configured) {
    try {
      const list = await listPlacementCompanies(query, {
        column: query.orderColumn,
        ascending: query.ascending,
      });
      rows = list.items as unknown as Record<string, string | number | null>[];
      total = list.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Companies could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Companies"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminPlacementSubnav()}
      subnavAriaLabel="Placement"
    >
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Maintain Placement employer records for this institution. Drives, eligibility, and offers
          are not in this phase.
        </p>
        <CompanyWorkspace
          rows={rows}
          total={total}
          page={query.page}
          pageSize={query.pageSize}
          search={query.search}
          sort={query.sort}
          status={query.status}
          configured={configured}
          loadError={loadError}
        />
      </div>
    </AcademicsDeskPageChrome>
  );
}
