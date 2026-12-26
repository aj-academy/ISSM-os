import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { RegistrationWorkspace } from "@/components/placement/registration-workspace";
import { adminPlacementSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseRegistrationListQuery } from "@/lib/placement/registration-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { listPlacementRegistrations } from "@/server/services/placement/registrations";
import type { PlacementRegistrationListItem } from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementRegistrationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ driveId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { driveId } = await params;
  const queryParams = await searchParams;
  const query = parseRegistrationListQuery({
    page: queryParams.page,
    pageSize: queryParams.pageSize,
    search: queryParams.search,
    driveId,
    filter: queryParams.filter,
    sortKey: queryParams.sortKey,
    sortDirection: queryParams.sortDirection,
  });
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let rows: PlacementRegistrationListItem[] = [];
  let total = 0;
  let loadError: string | undefined;

  if (configured) {
    try {
      const [driveRow, list] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementRegistrations(query),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      rows = list.items;
      total = list.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Registrations could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Registrations"
      backFallbackHref={academicsPath("/academics/admin/placement/drives")}
      subnavItems={adminPlacementSubnav()}
      subnavAriaLabel="Placement"
    >
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Review student responses for this Placement drive. Students respond through the
          registration RPC when the drive is open.
        </p>
        {drive ? (
          <RegistrationWorkspace
            drive={drive}
            rows={rows}
            total={total}
            page={query.page}
            pageSize={query.pageSize}
            search={query.search}
            filter={query.filter}
            sort={query.sort}
            configured={configured}
            loadError={loadError}
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {loadError ?? (configured ? "Drive was not found." : "This page cannot be loaded right now. Try again later or contact your administrator.")}
          </p>
        )}
      </div>
    </AcademicsDeskPageChrome>
  );
}
