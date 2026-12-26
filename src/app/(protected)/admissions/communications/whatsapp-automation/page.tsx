import { MessageCircle } from "lucide-react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { CommunicationsShell } from "@/components/admissions/communications/communications-shell";
import { AutomationRulesWorkspace } from "@/components/admissions/automation/rules-workspace";
import { AutomationTemplatesWorkspace } from "@/components/admissions/automation/templates-workspace";
import { WhatsAppJourneysWorkspace } from "@/components/admissions/automation/whatsapp-journeys-workspace";
import { WhatsAppOpsWorkspace } from "@/components/admissions/automation/whatsapp-ops-workspace";
import { CommunicationsSectionNav } from "@/components/admissions/communications/communications-section-nav";
import { AdmissionsEmptyState, AdmissionsPageHeader } from "@/components/admissions/ui";
import {
  WHATSAPP_AUTOMATION_HREF,
  WHATSAPP_AUTOMATION_TABS,
  firstSearchParam,
  parseCommunicationsTab,
} from "@/lib/admissions/communications/center-routes";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAutomationRules } from "@/server/services/admissions/communications/rules";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";
import { listWhatsAppJourneys } from "@/server/services/admissions/communications/whatsapp-journeys";
import { getWhatsAppOpsDashboard } from "@/server/services/admissions/communications/whatsapp-ops";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = [
  { id: "journeys", label: "Journeys" },
  { id: "rules", label: "Rules" },
  { id: "ops", label: "Operations" },
  { id: "templates", label: "Templates" },
] as const;

export default async function AdmissionsWhatsAppAutomationPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const tab = parseCommunicationsTab(params.tab, WHATSAPP_AUTOMATION_TABS, "journeys");

  let loadError: string | undefined;
  let journeys: Awaited<ReturnType<typeof listWhatsAppJourneys>> = [];
  let rules: Awaited<ReturnType<typeof listAutomationRules>> = [];
  let templates: Awaited<ReturnType<typeof listCommunicationTemplates>> = [];
  let dashboard: Awaited<ReturnType<typeof getWhatsAppOpsDashboard>> | null = null;

  if (configured && ctx.canManageLeadOps) {
    try {
      if (tab === "journeys") {
        [journeys, templates] = await Promise.all([
          listWhatsAppJourneys(),
          listCommunicationTemplates({ channel: "WHATSAPP" }),
        ]);
      } else if (tab === "rules") {
        [rules, templates] = await Promise.all([
          listAutomationRules({ channel: "WHATSAPP" }),
          listCommunicationTemplates({ channel: "WHATSAPP" }),
        ]);
      } else if (tab === "ops") {
        dashboard = await getWhatsAppOpsDashboard({
          status: firstSearchParam(params.status) ?? "ALL",
          q: firstSearchParam(params.q) ?? "",
          from: firstSearchParam(params.from) ?? null,
          to: firstSearchParam(params.to) ?? null,
          limit: 50,
          offset: 0,
        });
      } else if (tab === "templates") {
        templates = await listCommunicationTemplates({ channel: "WHATSAPP" });
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "WhatsApp automation could not be loaded.";
    }
  } else if (!ctx.canManageLeadOps) {
    loadError = "Only Admissions Admin / Manager can manage WhatsApp automation.";
  }

  return (
    <>
      <ShellPageChrome pageTitle="WhatsApp Automation" />
      <CommunicationsShell>
        <AdmissionsPageHeader
          title="WhatsApp Automation"
          description="WhatsApp journeys, rules, templates, and execution history. Live Meta sending stays off until explicit approval."
          leading={<MessageCircle className="size-5 text-[var(--issm-brand)]" aria-hidden />}
        />
        <CommunicationsSectionNav
          baseHref={WHATSAPP_AUTOMATION_HREF}
          current={tab}
          tabs={TABS}
          ariaLabel="WhatsApp Automation sections"
        />
        {!configured ? (
          <AdmissionsEmptyState
            title="This page is unavailable"
            description="This page cannot be loaded right now. Try again later or contact your administrator."
          />
        ) : (
          <>
            {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
            {tab === "journeys" ? (
              <WhatsAppJourneysWorkspace
                journeys={journeys}
                templates={templates}
                canManage={ctx.canManageLeadOps}
              />
            ) : null}
            {tab === "rules" ? (
              <AutomationRulesWorkspace
                rules={rules}
                templates={templates}
                canManage={ctx.canManageLeadOps}
              />
            ) : null}
            {tab === "ops" ? (
              <WhatsAppOpsWorkspace
                dashboard={dashboard}
                canManage={ctx.canManageLeadOps}
                statusFilter={firstSearchParam(params.status) ?? "ALL"}
                q={firstSearchParam(params.q) ?? ""}
                from={firstSearchParam(params.from) ?? ""}
                to={firstSearchParam(params.to) ?? ""}
                basePath={`${WHATSAPP_AUTOMATION_HREF}?tab=ops`}
              />
            ) : null}
            {tab === "templates" ? (
              <AutomationTemplatesWorkspace
                templates={templates}
                canManage={ctx.canManageLeadOps}
                institutionId={ctx.session.user.institution_id}
                lockedChannel="WHATSAPP"
              />
            ) : null}
          </>
        )}
      </CommunicationsShell>
    </>
  );
}
