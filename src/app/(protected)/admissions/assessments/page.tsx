import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AssessmentCenterWorkspace } from "@/components/admissions/assessment-center-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getAssessmentCenterSnapshot } from "@/server/services/admissions/met-tests";

export const dynamic = "force-dynamic";

const EMPTY_STATS = {
  total: 0,
  active: 0,
  assigned: 0,
  completed: 0,
  pendingAttempts: 0,
  pendingEvaluations: 0,
  passed: 0,
  failed: 0,
};

export default async function AdmissionsAssessmentCenterPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  let snapshot: Awaited<ReturnType<typeof getAssessmentCenterSnapshot>> | null = null;
  let loadError: string | undefined;

  if (configured && ctx.canManageApplications) {
    try {
      snapshot = await getAssessmentCenterSnapshot();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Assessments could not be loaded.";
    }
  } else if (!ctx.canManageApplications) {
    loadError = "You do not have permission to manage assessments.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Assessments" />
      <AssessmentCenterWorkspace
        tests={snapshot?.tests ?? []}
        attempts={snapshot?.attempts ?? []}
        stats={snapshot?.stats ?? EMPTY_STATS}
        institutionId={ctx.session.user.institution_id}
        canManage={ctx.canManageApplications}
        loadError={loadError}
        assessmentSchemaReady={snapshot?.assessmentSchemaReady ?? false}
        assessmentCodesReady={snapshot?.assessmentCodesReady ?? false}
        deferAttempts={snapshot?.deferAttempts === true}
      />
    </>
  );
}
