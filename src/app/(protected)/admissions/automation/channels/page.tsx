import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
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
      <ShellPageChrome
        pageTitle="Automation"
        pageSubtitle="Channels"
      />


      <div className="space-y-6">
        <AdmissionsPageHeader
          title="Communication Channels"
          description="WhatsApp Cloud API and Email. Secrets are write-only."
        />
        <AutomationNav current="channels" />
        {loadError ? <p className="text-sm text-red-700">{loadError}</p> : null}
        <AutomationChannelsWorkspace channels={channels} canManage={ctx.canManageLeadOps} />
      </div>
    
    </>
  );
}
