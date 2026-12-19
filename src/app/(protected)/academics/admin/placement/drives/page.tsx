import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { DriveWorkspace } from "@/components/placement/drive-workspace";
import { adminPlacementSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseDriveListQuery } from "@/lib/placement/drive-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listActivePlacementCompanyOptions,
  listPlacementDrives,
} from "@/server/services/placement/drives";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function PlacementDrivesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const query = parseDriveListQuery({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status,
    companyId: params.companyId,
    sortKey: params.sortKey,
    sortDirection: params.sortDirection,
  });
  const configured = isPublicSupabaseConfigured();
  let rows: Record<string, unknown>[] = [];
  let total = 0;
  let companies: Array<{ id: string; label: string }> = [];
  let loadError: string | undefined;
  let timeZone: string | null = null;

  if (configured) {
    try {
      timeZone = await getInstitutionTimezone(session.user.institution_id);
    } catch {
      timeZone = null;
    }

    try {
      const [list, options] = await Promise.all([
        listPlacementDrives(query),
        listActivePlacementCompanyOptions(),
      ]);
      rows = list.items as unknown as Record<string, unknown>[];
      total = list.total;
      companies = options;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Drives could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Drives"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminPlacementSubnav()}
      subnavAriaLabel="Placement"
    >
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Maintain Placement drives for this institution. Open a drive to manage eligibility,
          registrations, and attendance.
        </p>
        <DriveWorkspace
          rows={rows}
          total={total}
          page={query.page}
          pageSize={query.pageSize}
          search={query.search}
          sort={query.sort}
          status={query.status}
          companyId={query.companyId ?? ""}
          companies={companies}
          configured={configured}
          loadError={loadError}
          timeZone={timeZone}
        />
      </div>
    </AcademicsDeskPageChrome>
  );
}
