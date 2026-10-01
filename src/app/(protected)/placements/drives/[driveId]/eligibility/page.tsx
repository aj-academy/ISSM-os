import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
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
import { listPlacementCandidatePool } from "@/server/services/placement/candidate-pool";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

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
  let pool: Awaited<ReturnType<typeof listPlacementCandidatePool>>["students"] | null = null;
  let timeZone: string | null = null;

  if (configured) {
    try {
      const [workspace, masterOptions, list, tz] = await Promise.all([
        getPlacementEligibilityWorkspace(driveId),
        listEligibilityMasterOptions(),
        listPlacementEligibilityResults(driveId, query),
        getInstitutionTimezone(session.user.institution_id).catch(() => null),
      ]);
      drive = workspace.drive as unknown as Record<string, unknown>;
      rule = workspace.rule;
      generation = workspace.generation;
      options = masterOptions;
      results = list.items;
      total = list.total;
      labels = list.labels;
      timeZone = tz;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Eligibility could not be loaded.";
    }
    try {
      const listed = await listPlacementCandidatePool(driveId);
      pool = listed.available ? listed.students : null;
    } catch {
      pool = null;
    }
  }

  return (
    <DashboardShell
      title="Candidate Pool"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
    >
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="eligibility"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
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
            pool={pool}
            loadError={loadError}
            basePath={PLACEMENTS_DRIVES}
          />
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? (configured ? "Drive was not found." : "Database is not configured.")}
        </p>
      )}
    </DashboardShell>
  );
}
