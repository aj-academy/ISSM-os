import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { EmailDiagnosticsWorkspace } from "@/components/admissions/automation/email-diagnostics-workspace";
import { WhatsAppDiagnosticsWorkspace } from "@/components/admissions/automation/whatsapp-diagnostics-workspace";
import { AdmissionsPageHeader, AdmissionsStatusBadge } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { getEmailDiagnosticsStatus } from "@/server/services/admissions/communications/email-diagnostics";
import { getWhatsAppDiagnosticsStatus } from "@/server/services/admissions/communications/whatsapp-diagnostics";

export const dynamic = "force-dynamic";

export default async function AdmissionsDiagnosticsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let emailError: string | undefined;
  let whatsappError: string | undefined;
  let emailStatus: Awaited<ReturnType<typeof getEmailDiagnosticsStatus>> | null = null;
  let whatsappStatus: Awaited<ReturnType<typeof getWhatsAppDiagnosticsStatus>> | null = null;

  if (configured && ctx.canManageLeadOps) {
    try {
      emailStatus = await getEmailDiagnosticsStatus();
    } catch (error) {
      emailError = isAppError(error) ? error.safeMessage : "Email diagnostics could not be loaded.";
    }
    try {
      whatsappStatus = await getWhatsAppDiagnosticsStatus();
    } catch (error) {
      whatsappError = isAppError(error)
        ? error.safeMessage
        : "WhatsApp diagnostics could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    emailError = "Only Admissions Admin / Manager can use diagnostics.";
    whatsappError = emailError;
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="Diagnostics" />
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="Communication Diagnostics"
          description="Safely test institutional email and WhatsApp to approved staff destinations only."
          status={<AdmissionsStatusBadge label="Internal QA" tone="warning" />}
        />
        <AutomationNav current="diagnostics" />
        {emailError ? <p className="text-sm text-[var(--issm-danger)]">{emailError}</p> : null}
        {emailStatus ? (
          <EmailDiagnosticsWorkspace status={emailStatus} canManage={ctx.canManageLeadOps} />
        ) : null}
        <div className="mt-8">
          {whatsappError ? (
            <p className="text-sm text-[var(--issm-danger)]">{whatsappError}</p>
          ) : null}
          {whatsappStatus ? (
            <WhatsAppDiagnosticsWorkspace
              status={whatsappStatus}
              canManage={ctx.canManageLeadOps}
            />
          ) : null}
        </div>
      </AutomationShell>
    </>
  );
}
