import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsMetTestsWorkspace } from "@/components/admissions/met-tests-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listMetTests } from "@/server/services/admissions/met-tests";

export const dynamic = "force-dynamic";

export default async function AdmissionsMetTestsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  let tests: Awaited<ReturnType<typeof listMetTests>> = [];
  let loadError: string | undefined;

  if (configured && ctx.canManageApplications) {
    try {
      tests = await listMetTests();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "MET tests could not be loaded.";
    }
  } else if (!ctx.canManageApplications) {
    loadError = "You do not have permission to manage MET tests.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="MET tests" pageSubtitle="Assessments" />
      <AdmissionsMetTestsWorkspace
        tests={tests}
        institutionId={ctx.session.user.institution_id}
        canManage={ctx.canManageApplications}
        loadError={loadError}
      />
    </>
  );
}
