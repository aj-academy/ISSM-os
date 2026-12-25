import { MessageCircle } from "lucide-react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { CommunicationsShell } from "@/components/admissions/communications/communications-shell";
import { AutomationChannelsWorkspace } from "@/components/admissions/automation/channels-workspace";
import { AutomationTemplatesWorkspace } from "@/components/admissions/automation/templates-workspace";
import { WhatsAppDiagnosticsWorkspace } from "@/components/admissions/automation/whatsapp-diagnostics-workspace";
import { WhatsAppOpsWorkspace } from "@/components/admissions/automation/whatsapp-ops-workspace";
import { CampaignRecipientSelectorLazy } from "@/components/admissions/communications/campaign-recipient-selector-lazy";
import { WhatsAppCampaignComposeLazy } from "@/components/admissions/communications/whatsapp-campaign-compose-lazy";
import { CommunicationsSectionNav } from "@/components/admissions/communications/communications-section-nav";
import { WhatsAppInboxWorkspace } from "@/components/admissions/whatsapp/whatsapp-inbox-workspace";
import { AdmissionsEmptyState, AdmissionsPageHeader } from "@/components/admissions/ui";
import {
  WHATSAPP_CAMPAIGN_TABS,
  WHATSAPP_CAMPAIGNS_HREF,
  firstSearchParam,
  parseCommunicationsTab,
} from "@/lib/admissions/communications/center-routes";
import { isWhatsAppInboxScope } from "@/lib/admissions/communications/whatsapp-inbox-policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import { ensureDefaultCommunicationChannels } from "@/server/services/admissions/communications/channels";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";
import { getWhatsAppDiagnosticsStatus } from "@/server/services/admissions/communications/whatsapp-diagnostics";
import {
  getWhatsAppInboxThread,
  listWhatsAppInbox,
  listWhatsAppTemplatesForInbox,
} from "@/server/services/admissions/communications/whatsapp-inbox";
import { getWhatsAppOpsDashboard } from "@/server/services/admissions/communications/whatsapp-ops";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = [
  { id: "inbox", label: "Inbox" },
  { id: "compose", label: "Compose" },
  { id: "recipients", label: "Recipients" },
  { id: "templates", label: "Templates" },
  { id: "history", label: "Delivery reports" },
  { id: "settings", label: "Connection settings" },
] as const;

export default async function AdmissionsWhatsAppCampaignsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  if (!ctx.canManageLeadOps) {
    return (
      <>
        <ShellPageChrome
          pageTitle="WhatsApp Campaigns"
          pageSubtitle="Lead Ops optional Cloud API inbox"
        />
        <div className="rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-6 text-sm text-[var(--issm-muted)]">
          <p className="m-0 font-medium text-[var(--issm-ink)]">
            WhatsApp inbox is restricted to Admissions Lead Ops.
          </p>
          <p className="mt-2 m-0">
            For student chats, open WhatsApp from the Lead Desk or Lead Profile (external
            WhatsApp). Automated institutional messages are managed under WhatsApp Automation.
          </p>
        </div>
      </>
    );
  }

  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;
  const tab = parseCommunicationsTab(params.tab, WHATSAPP_CAMPAIGN_TABS, "inbox");
  const scopeRaw = String(firstSearchParam(params.scope) ?? "MY").toUpperCase();
  const scope = isWhatsAppInboxScope(scopeRaw) ? scopeRaw : "MY";
  const search = String(firstSearchParam(params.q) ?? "");
  const page = Number(firstSearchParam(params.page) ?? "1") || 1;
  const selectedId = String(firstSearchParam(params.c) ?? "").trim() || null;

  let loadError: string | undefined;
  let threadError: string | undefined;
  let list = {
    items: [] as Awaited<ReturnType<typeof listWhatsAppInbox>>["items"],
    total: 0,
    page,
    pageSize: 25,
    scope: scope as Awaited<ReturnType<typeof listWhatsAppInbox>>["scope"],
  };
  let thread: Awaited<ReturnType<typeof getWhatsAppInboxThread>> | null = null;
  let inboxTemplates: Awaited<ReturnType<typeof listWhatsAppTemplatesForInbox>> = [];
  let staffOptions: Array<{ id: string; label: string }> = [];
  let templates: Awaited<ReturnType<typeof listCommunicationTemplates>> = [];
  let channels: Awaited<ReturnType<typeof ensureDefaultCommunicationChannels>> = [];
  let diagnostics: Awaited<ReturnType<typeof getWhatsAppDiagnosticsStatus>> | null = null;
  let dashboard: Awaited<ReturnType<typeof getWhatsAppOpsDashboard>> | null = null;

  if (configured) {
    try {
      if (tab === "inbox") {
        const [inbox, tmpl, staff] = await Promise.all([
          listWhatsAppInbox({ scope, search, page, pageSize: 25 }),
          listWhatsAppTemplatesForInbox().catch(() => []),
          listAssignableLeadStaff(),
        ]);
        list = inbox;
        inboxTemplates = tmpl;
        staffOptions = staff.map((s) => ({
          id: s.id,
          label: s.full_name || s.email,
        }));
        if (selectedId) {
          try {
            thread = await getWhatsAppInboxThread(selectedId);
          } catch (error) {
            threadError = isAppError(error)
              ? error.safeMessage
              : "Conversation could not be loaded.";
          }
        }
      } else if (tab === "templates") {
        templates = await listCommunicationTemplates({ channel: "WHATSAPP" });
      } else if (tab === "history") {
        dashboard = await getWhatsAppOpsDashboard({
          status: firstSearchParam(params.status) ?? "ALL",
          q: firstSearchParam(params.q) ?? "",
          from: firstSearchParam(params.from) ?? null,
          to: firstSearchParam(params.to) ?? null,
          limit: 50,
          offset: 0,
        });
      } else if (tab === "settings") {
        const [whatsappChannels, status] = await Promise.all([
          ensureDefaultCommunicationChannels({ channel: "WHATSAPP" }),
          getWhatsAppDiagnosticsStatus(),
        ]);
        channels = whatsappChannels;
        diagnostics = status;
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "WhatsApp campaigns could not be loaded.";
    }
  } else {
    loadError = "Database is not configured.";
  }

  return (
    <>
      <ShellPageChrome
        pageTitle="WhatsApp Campaigns"
        pageSubtitle="Official Meta Cloud API inbox, templates, and delivery reports"
      />
      <CommunicationsShell>
        <AdmissionsPageHeader
          title="WhatsApp Campaigns"
          description="WhatsApp inbox, approved templates, campaigns, delivery reports, and connection settings."
          leading={<MessageCircle className="size-5 text-[var(--issm-brand)]" aria-hidden />}
        />
        <CommunicationsSectionNav
          baseHref={WHATSAPP_CAMPAIGNS_HREF}
          current={tab}
          tabs={TABS}
          extraParams={tab === "inbox" && selectedId ? { c: selectedId } : undefined}
          ariaLabel="WhatsApp Campaigns sections"
        />
        {!configured ? (
          <AdmissionsEmptyState
            title="Database is not configured"
            description="Connect Supabase before viewing WhatsApp campaigns."
          />
        ) : (
          <>
            {loadError && tab !== "inbox" ? (
              <p className="text-sm text-[var(--issm-danger)]">{loadError}</p>
            ) : null}
            {tab === "inbox" ? (
              <WhatsAppInboxWorkspace
                items={list.items}
                total={list.total}
                page={list.page}
                pageSize={list.pageSize}
                scope={list.scope}
                search={search}
                selectedId={selectedId}
                thread={thread}
                threadError={threadError}
                loadError={loadError}
                templates={inboxTemplates}
                staffOptions={staffOptions}
                canManageLeadOps={ctx.canManageLeadOps}
                canManageLeads={ctx.canManageLeads}
                basePath={WHATSAPP_CAMPAIGNS_HREF}
              />
            ) : null}
            {tab === "compose" ? <WhatsAppCampaignComposeLazy /> : null}
            {tab === "recipients" ? <CampaignRecipientSelectorLazy channel="WHATSAPP" /> : null}
            {tab === "templates" ? (
              <AutomationTemplatesWorkspace
                templates={templates}
                canManage={ctx.canManageLeadOps}
                institutionId={ctx.session.user.institution_id}
                lockedChannel="WHATSAPP"
              />
            ) : null}
            {tab === "history" ? (
              <WhatsAppOpsWorkspace
                dashboard={dashboard}
                canManage={ctx.canManageLeadOps}
                statusFilter={firstSearchParam(params.status) ?? "ALL"}
                q={firstSearchParam(params.q) ?? ""}
                from={firstSearchParam(params.from) ?? ""}
                to={firstSearchParam(params.to) ?? ""}
                basePath={`${WHATSAPP_CAMPAIGNS_HREF}?tab=history`}
              />
            ) : null}
            {tab === "settings" ? (
              <div className="space-y-6">
                <AutomationChannelsWorkspace
                  channels={channels}
                  canManage={ctx.canManageLeadOps}
                />
                {diagnostics ? (
                  <WhatsAppDiagnosticsWorkspace
                    status={diagnostics}
                    canManage={ctx.canManageLeadOps}
                  />
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </CommunicationsShell>
    </>
  );
}
