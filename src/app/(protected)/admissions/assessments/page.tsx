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
  const configured = isPublicSupabaseConfigured();
  // Auth + catalog share request-memoized session; kick catalog as soon as the
  // writer guard succeeds without an extra sequential await when possible.
  const ctx = await guardAdmissionsStaffRoute();
  let snapshot: Awaited<ReturnType<typeof getAssessmentCenterSnapshot>> | null = null;
  let loadError: string | undefined;

  if (!ctx.canManageApplications) {
    loadError = "You do not have permission to manage assessments.";
  } else if (configured) {
    try {
      snapshot = await getAssessmentCenterSnapshot();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Assessments could not be loaded.";
    }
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
        deferAttempts={Boolean(snapshot?.deferAttempts)}
        deferApplicationHydrate={Boolean(
          snapshot && "deferApplicationHydrate" in snapshot
            ? snapshot.deferApplicationHydrate
            : false,
        )}
      />
    </>
  );
}
