import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AssessmentEvaluationWorkspace } from "@/components/admissions/assessment-evaluation-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getMetAttemptForStaff } from "@/server/services/admissions/met-runner";

export const dynamic = "force-dynamic";

export default async function AssessmentEvaluationPage({
  params,
}: {
  params: Promise<{ attemptId: string }>;
}) {
  const { attemptId } = await params;
  const ctx = await guardAdmissionsStaffRoute();
  let attempt: Awaited<ReturnType<typeof getMetAttemptForStaff>> | null = null;
  let loadError: string | null = null;

  if (!ctx.canManageApplications) {
    loadError = "You do not have permission to view this assessment.";
  } else if (!isPublicSupabaseConfigured()) {
    loadError = "Assessments are not available in this environment.";
  } else {
    try {
      attempt = await getMetAttemptForStaff(attemptId);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "This assessment attempt could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Review assessment" pageSubtitle="Assessment Center" />
      {attempt ? (
        <AssessmentEvaluationWorkspace
          attempt={attempt}
          institutionId={ctx.session.user.institution_id}
          canEvaluate={ctx.canEvaluateAssessments}
        />
      ) : (
        <p className="text-sm text-red-700" role="alert">
          {loadError ?? "This assessment attempt could not be loaded."}
        </p>
      )}
    </>
  );
}
