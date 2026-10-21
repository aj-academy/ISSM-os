import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { EmailDiagnosticsWorkspace } from "@/components/admissions/automation/email-diagnostics-workspace";
import { AdmissionsPageHeader, AdmissionsStatusBadge } from "@/components/admissions/ui";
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
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="Email Diagnostics"
          description="Safely test institutional outbound email to approved Internal ISSM / Gmail QA mailboxes."
          status={<AdmissionsStatusBadge label="Internal QA" tone="warning" />}
        />
        <AutomationNav current="diagnostics" />
        {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
        {status ? (
          <EmailDiagnosticsWorkspace status={status} canManage={ctx.canManageLeadOps} />
        ) : null}
      </AutomationShell>
    </>
  );
}
