import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AssessmentWorkspace } from "@/components/placement/assessment-workspace";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  listPlacementAssessmentParticipants,
  listPlacementAssessmentResults,
  listPlacementAssessmentsForDrive,
} from "@/server/services/placement/assessments";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { canPublishPlacementAssessmentResults } from "@/server/authz/placement";
import type {
  PlacementAssessmentListItem,
  PlacementAssessmentParticipant,
  PlacementAssessmentResult,
} from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsAssessmentsPage({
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
  const assessmentIdParam = queryParams.assessmentId;
  const selectedAssessmentId =
    typeof assessmentIdParam === "string" && assessmentIdParam.length > 0
      ? assessmentIdParam
      : null;

  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let assessments: PlacementAssessmentListItem[] = [];
  let participants: PlacementAssessmentParticipant[] = [];
  let results: PlacementAssessmentResult[] = [];
  let timeZone: string | null = null;
  let loadError: string | undefined;

  const canPublish = canPublishPlacementAssessmentResults(
    session.roles,
    session.moduleRoles,
  );

  if (configured) {
    try {
      const [driveRow, assessmentRows, tz] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementAssessmentsForDrive(driveId),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      assessments = assessmentRows;
      timeZone = tz;

      const activeId =
        selectedAssessmentId && assessments.some((row) => row.id === selectedAssessmentId)
          ? selectedAssessmentId
          : assessments[0]?.id ?? null;

      if (activeId) {
        const [participantRows, resultRows] = await Promise.all([
          listPlacementAssessmentParticipants(activeId),
          listPlacementAssessmentResults(activeId),
        ]);
        participants = participantRows;
        results = resultRows;
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Assessments could not be loaded.";
    }
  }

  const activeSelectedId =
    selectedAssessmentId && assessments.some((row) => row.id === selectedAssessmentId)
      ? selectedAssessmentId
      : assessments[0]?.id ?? null;

  return (
    <DashboardShell
      title="Drive assessments"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
      pageSubtitle="Assessment & results"
    >
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="assessments"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <AssessmentWorkspace
            drive={drive}
            assessments={assessments}
            selectedAssessmentId={activeSelectedId}
            participants={participants}
            results={results}
            configured={configured}
            loadError={loadError}
            canPublish={canPublish}
            timeZone={timeZone}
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
