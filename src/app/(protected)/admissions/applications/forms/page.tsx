import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsApplicationFormsWorkspace } from "@/components/admissions/application-forms-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listForms } from "@/server/services/admissions/application-forms";

export const dynamic = "force-dynamic";

export default async function AdmissionsApplicationFormsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let forms: Awaited<ReturnType<typeof listForms>> = [];
  let loadError: string | undefined;

  if (configured && ctx.canManageApplications) {
    try {
      forms = await listForms();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Forms could not be loaded.";
    }
  } else if (!ctx.canManageApplications) {
    loadError = "You do not have permission to manage application forms.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Application forms" pageSubtitle="Admissions" />
      <AdmissionsApplicationFormsWorkspace
        forms={forms}
        institutionId={ctx.session.user.institution_id}
        canManage={ctx.canManageApplications}
        configured={configured}
        loadError={loadError}
      />
    </>
  );
}
