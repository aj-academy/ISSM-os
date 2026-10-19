import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { EmailDiagnosticsWorkspace } from "@/components/admissions/automation/email-diagnostics-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getEmailDiagnosticsStatus } from "@/server/services/admissions/communications/email-diagnostics";

export const dynamic = "force-dynamic";

export default async function AdmissionsEmailDiagnosticsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let status: Awaited<ReturnType<typeof getEmailDiagnosticsStatus>> | null = null;

  if (configured && ctx.canManageLeadOps) {
    try {
      status = await getEmailDiagnosticsStatus();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Diagnostics could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can use email diagnostics.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="Email diagnostics" />
      <div className="space-y-6">
        <AdmissionsPageHeader
          title="Email Diagnostics"
          description="Controlled SMTP acceptance tests for allowlisted internal mailboxes only."
        />
        <AutomationNav current="diagnostics" />
        {loadError ? <p className="text-sm text-red-700">{loadError}</p> : null}
        {status ? (
          <EmailDiagnosticsWorkspace status={status} canManage={ctx.canManageLeadOps} />
        ) : null}
      </div>
    </>
  );
}
