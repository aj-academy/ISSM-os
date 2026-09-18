import { DashboardShell } from "@/components/layout/dashboard-shell";
import { EligibilityWorkspace } from "@/components/placement/eligibility-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseEligibilityResultQuery } from "@/lib/placement/eligibility-query";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  getPlacementEligibilityWorkspace,
  listEligibilityMasterOptions,
  listPlacementEligibilityResults,
} from "@/server/services/placement/eligibility";

export const dynamic = "force-dynamic";

export default async function PlacementsEligibilityPage({
  params,
  searchParams,
}: {
  params: Promise<{ driveId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { driveId } = await params;
  const queryParams = await searchParams;
  const query = parseEligibilityResultQuery({
    page: queryParams.page,
    pageSize: queryParams.pageSize,
    search: queryParams.search,
    filter: queryParams.filter,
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
    <DashboardShell
      title="Drive eligibility"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
      pageSubtitle="Eligibility rules"
    >
      <div className="space-y-2">
        <p className="text-sm text-[var(--issm-muted)]">
          Configure drive eligibility from Student and Academic enrolment data.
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
            labels={labels}
            configured={configured}
            loadError={loadError}
            basePath={PLACEMENTS_DRIVES}
          />
        ) : (
          <p className="text-sm text-[var(--issm-muted)]">
            {loadError ?? (configured ? "Drive was not found." : "Database is not configured.")}
          </p>
        )}
      </div>
    </DashboardShell>
  );
}
