import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationNav } from "@/components/admissions/automation/automation-nav";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { WhatsAppJourneysWorkspace } from "@/components/admissions/automation/whatsapp-journeys-workspace";
import { AdmissionsPageHeader } from "@/components/admissions/ui";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";
import { listWhatsAppJourneys } from "@/server/services/admissions/communications/whatsapp-journeys";

export const dynamic = "force-dynamic";

export default async function AdmissionsWhatsAppJourneysPage() {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let journeys: Awaited<ReturnType<typeof listWhatsAppJourneys>> = [];
  let templates: Awaited<ReturnType<typeof listCommunicationTemplates>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      [journeys, templates] = await Promise.all([
        listWhatsAppJourneys(),
        listCommunicationTemplates(),
      ]);
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "WhatsApp journeys could not be loaded. Apply the W5 migration if the config table is missing.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can manage WhatsApp journeys.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="Automation" pageSubtitle="WhatsApp journeys" />
      <AutomationShell>
        <AdmissionsPageHeader
          size="compact"
          title="WhatsApp Journeys"
          description="Configurable admissions automation journeys. Disabled by default — enabling a journey does not turn on live Meta sending."
        />
        <AutomationNav current="whatsapp-journeys" />
        {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
        <WhatsAppJourneysWorkspace
          journeys={journeys}
          templates={templates}
          canManage={ctx.canManageLeadOps}
        />
      </AutomationShell>
    </>
  );
}
