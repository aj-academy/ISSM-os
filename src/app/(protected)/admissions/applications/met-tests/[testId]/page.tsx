import { notFound } from "next/navigation";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsMetTestEditor } from "@/components/admissions/met-test-editor";
import { AdmissionsErrorState } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getMetTestDetail } from "@/server/services/admissions/met-tests";

export const dynamic = "force-dynamic";

export default async function AdmissionsMetTestDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ testId: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  const { testId } = await params;
  const { step } = await searchParams;
  const ctx = await guardAdmissionsStaffRoute();
  if (!isPublicSupabaseConfigured()) {
    return (
      <>
        <ShellPageChrome pageTitle="MET test" pageSubtitle="Assessments" />
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before editing MET tests."
        />
      </>
    );
  }

  let test: Awaited<ReturnType<typeof getMetTestDetail>> | null = null;
  let loadError: string | undefined;
  try {
    test = await getMetTestDetail(testId);
  } catch (error) {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    loadError = isAppError(error) ? error.safeMessage : "MET test could not be loaded.";
  }

  if (!test) {
    return (
      <>
        <ShellPageChrome pageTitle="MET test" pageSubtitle="Assessments" />
        <AdmissionsErrorState
          title="Unable to load MET test"
          description={loadError ?? "MET test could not be loaded."}
        />
      </>
    );
  }

  return (
    <>
      <ShellPageChrome pageTitle={test.title} pageSubtitle="MET builder" />
      <AdmissionsMetTestEditor
        test={test}
        institutionId={ctx.session.user.institution_id}
        canManage={ctx.canManageApplications}
        building={step === "build"}
      />
    </>
  );
}
