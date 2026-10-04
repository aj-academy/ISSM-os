import { notFound } from "next/navigation";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsApplicationFormEditor } from "@/components/admissions/application-form-editor";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { AdmissionsErrorState } from "@/components/admissions/ui";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getFormDetail } from "@/server/services/admissions/application-forms";

export const dynamic = "force-dynamic";

export default async function AdmissionsApplicationFormDetailPage({
  params,
}: {
  params: Promise<{ formId: string }>;
}) {
  const { formId } = await params;
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  if (!configured) {
    return (
      <>
        <ShellPageChrome pageTitle="Form" pageSubtitle="Admissions" />
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before editing forms."
        />
      </>
    );
  }

  let form: Awaited<ReturnType<typeof getFormDetail>> | null = null;
  let loadError: string | undefined;
  try {
    form = await getFormDetail(formId);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    loadError = isAppError(error) ? error.safeMessage : "Form could not be loaded.";
  }

  if (!form) {
    return (
      <>
        <ShellPageChrome pageTitle="Form" pageSubtitle="Admissions" />
        <AdmissionsErrorState
          title="Unable to load form"
          description={loadError ?? "Form could not be loaded."}
        />
      </>
    );
  }

  return (
    <>
      <ShellPageChrome pageTitle={form.title} pageSubtitle="Form builder" />
      <AdmissionsApplicationFormEditor
        form={form}
        institutionId={ctx.session.user.institution_id}
        canManage={ctx.canManageApplications}
      />
    </>
  );
}
