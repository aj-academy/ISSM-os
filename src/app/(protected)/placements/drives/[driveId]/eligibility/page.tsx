import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { QualificationCandidatePool } from "@/components/placement/qualification-candidate-pool";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementEligibilityWorkspace } from "@/server/services/placement/eligibility";
import { collectPlacementStudentJourneyReportRows } from "@/server/services/placement/reports";
import { listPlacementStudentDataset } from "@/server/services/placement/student-dataset";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function PlacementsEligibilityPage({
  params,
}: {
  params: Promise<{ driveId: string }>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { driveId } = await params;
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let loadError: string | undefined;
  let timeZone: string | null = null;
  let dataset: Awaited<ReturnType<typeof listPlacementStudentDataset>> = [];
  let participatingCount = 0;

  if (configured) {
    try {
      const [workspace, tz] = await Promise.all([
        getPlacementEligibilityWorkspace(driveId),
        getInstitutionTimezone(session.user.institution_id).catch(() => null),
      ]);
      drive = workspace.drive as unknown as Record<string, unknown>;
      timeZone = tz;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Candidate pool could not be loaded.";
    }
    try {
      dataset = await listPlacementStudentDataset();
    } catch {
      dataset = [];
    }
    try {
      const journey = await collectPlacementStudentJourneyReportRows({ driveId });
      participatingCount = journey.filter((row) => row.registration === "REGISTERED").length;
    } catch {
      participatingCount = 0;
    }
  }

  return (
    <>
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="eligibility"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <QualificationCandidatePool
            drive={drive}
            dataset={dataset}
            configured={configured}
            loadError={loadError}
            participatingCount={participatingCount}
          />
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? (configured ? "Drive was not found." : "This page cannot be loaded right now. Try again later or contact your administrator.")}
        </p>
      )}
    
    </>
  );
}
