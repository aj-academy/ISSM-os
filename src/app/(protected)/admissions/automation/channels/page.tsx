import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { AutomationChannelsWorkspace } from "@/components/admissions/automation/channels-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { ensureDefaultCommunicationChannels } from "@/server/services/admissions/communications/channels";

export const dynamic = "force-dynamic";

export default async function AdmissionsAutomationChannelsPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let channels: Awaited<ReturnType<typeof ensureDefaultCommunicationChannels>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      channels = await ensureDefaultCommunicationChannels();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Channels could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can manage channels.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="Channels" />
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="Communication Channels"
          description="Configure WhatsApp and email delivery. Secrets are write-only and never shown again."
        />
        <AutomationNav current="channels" />
        {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
        <AutomationChannelsWorkspace channels={channels} canManage={ctx.canManageLeadOps} />
      </AutomationShell>
    </>
  );
}
