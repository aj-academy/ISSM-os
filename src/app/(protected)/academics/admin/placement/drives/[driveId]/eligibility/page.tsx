import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { EligibilityWorkspace } from "@/components/placement/eligibility-workspace";
import { adminPlacementSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseEligibilityResultQuery } from "@/lib/placement/eligibility-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  getPlacementEligibilityWorkspace,
  listEligibilityMasterOptions,
  listPlacementEligibilityResults,
} from "@/server/services/placement/eligibility";

export const dynamic = "force-dynamic";

export default async function PlacementEligibilityPage({
  params,
  searchParams,
}: {
  params: Promise<{ driveId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { driveId } = await params;
  const queryParams = await searchParams;
  const query = parseEligibilityResultQuery({
    page: queryParams.page,
    pageSize: queryParams.pageSize,
    search: queryParams.search,
    filter: queryParams.filter,
    sortKey: queryParams.sortKey,
    sortDirection: queryParams.sortDirection,
  });
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let rule = null;
  let generation = null;
  let options: {
    programmes: Array<{ id: string; label: string }>;
    batches: Array<{ id: string; label: string }>;
    semesters: Array<{ id: string; label: string }>;
    sections: Array<{ id: string; label: string }>;
    specializations: Array<{ id: string; label: string }>;
  } = {
    programmes: [],
    batches: [],
    semesters: [],
    sections: [],
    specializations: [],
  };
  let results: Array<{
    id: string;
    register_number: string;
    full_name: string;
    eligible: boolean;
    reason_codes: string[];
    programme_id: string | null;
    batch_id: string | null;
    semester_id: string | null;
    section_id: string | null;
    specialization_id: string | null;
  }> = [];
  let total = 0;
  let labels: Record<string, string> = {};
  let loadError: string | undefined;

  if (configured) {
    try {
      const [workspace, masterOptions, list] = await Promise.all([
        getPlacementEligibilityWorkspace(driveId),
        listEligibilityMasterOptions(),
        listPlacementEligibilityResults(driveId, query),
      ]);
      drive = workspace.drive as unknown as Record<string, unknown>;
      rule = workspace.rule;
      generation = workspace.generation;
      options = masterOptions;
      results = list.items;
      total = list.total;
      labels = list.labels;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Eligibility could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Eligibility"
      backFallbackHref={academicsPath("/academics/admin/placement/drives")}
      subnavItems={adminPlacementSubnav()}
      subnavAriaLabel="Placement"
    >
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Configure drive eligibility from canonical Student and Academic enrolment data. Opening
          the drive still does not invite or notify students.
        </p>
        {drive ? (
          <EligibilityWorkspace
            drive={drive}
            rule={rule}
            generation={generation}
            options={options}
            results={results}
            total={total}
            page={query.page}
            pageSize={query.pageSize}
            search={query.search}
            filter={query.filter}
            sort={query.sort}
            labels={labels}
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
