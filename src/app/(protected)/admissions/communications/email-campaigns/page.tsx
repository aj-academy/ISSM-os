import Link from "next/link";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { AutomationTemplatesWorkspace } from "@/components/admissions/automation/templates-workspace";
import { AutomationChannelsWorkspace } from "@/components/admissions/automation/channels-workspace";
import { EmailDiagnosticsWorkspace } from "@/components/admissions/automation/email-diagnostics-workspace";
import { CampaignRecipientSelectorLazy } from "@/components/admissions/communications/campaign-recipient-selector-lazy";
import { EmailCampaignComposeLazy } from "@/components/admissions/communications/email-campaign-compose-lazy";
import { CommunicationsSectionNav } from "@/components/admissions/communications/communications-section-nav";
import { EmailCenterFiltersForm } from "@/components/admissions/email-center/email-center-filters";
import { EmailCenterHistoryPanel } from "@/components/admissions/email-center/email-center-history";
import { EmailCenterOverviewPanel } from "@/components/admissions/email-center/email-center-overview";
import { EmailCenterReportsPanel } from "@/components/admissions/email-center/email-center-reports";
import { AdmissionsEmptyState, AdmissionsErrorState } from "@/components/admissions/ui";
import {
  EMAIL_CAMPAIGN_TABS,
  EMAIL_CAMPAIGNS_HREF,
  communicationsHref,
  parseCommunicationsTab,
} from "@/lib/admissions/communications/center-routes";
import {
  emailCenterFiltersToParams,
  parseEmailCenterFilters,
} from "@/lib/admissions/email-center/filters";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import { ensureDefaultCommunicationChannels } from "@/server/services/admissions/communications/channels";
import {
  getEmailCenterHistory,
  getEmailCenterOverview,
  getEmailCenterReport,
} from "@/server/services/admissions/communications/email-center";
import { getEmailDiagnosticsStatus } from "@/server/services/admissions/communications/email-diagnostics";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "compose", label: "Compose" },
  { id: "recipients", label: "Recipients" },
  { id: "history", label: "History" },
  { id: "reports", label: "Reports" },
  { id: "templates", label: "Templates" },
  { id: "settings", label: "Provider settings" },
] as const;

export default async function AdmissionsEmailCampaignsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const resolved = await searchParams;
  const tab = parseCommunicationsTab(resolved.tab, EMAIL_CAMPAIGN_TABS, "overview");
  const filters = parseEmailCenterFilters({
    ...resolved,
    tab: tab === "history" || tab === "reports" ? tab : "overview",
  });
  const retryHref = communicationsHref(EMAIL_CAMPAIGNS_HREF, emailCenterFiltersToParams(filters));

  let loadError: string | undefined;
  let overview = null;
  let history = null;
  let report = null;
  let templates: Awaited<ReturnType<typeof listCommunicationTemplates>> = [];
  let channels: Awaited<ReturnType<typeof ensureDefaultCommunicationChannels>> = [];
  let emailDiagnostics: Awaited<ReturnType<typeof getEmailDiagnosticsStatus>> | null = null;

  if (configured && ctx.canManageLeadOps) {
    try {
      if (tab === "overview") {
        overview = await getEmailCenterOverview(filters);
      } else if (tab === "history") {
        history = await getEmailCenterHistory(filters);
      } else if (tab === "reports") {
        report = await getEmailCenterReport(filters);
      } else if (tab === "templates") {
        templates = await listCommunicationTemplates({ channel: "EMAIL" });
      } else if (tab === "settings") {
        const [allChannels, diagnostics] = await Promise.all([
          ensureDefaultCommunicationChannels(),
          getEmailDiagnosticsStatus(),
        ]);
        channels = allChannels.filter((channel) => channel.channel === "EMAIL");
        emailDiagnostics = diagnostics;
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Email Campaigns data could not be loaded. Please retry.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Email Campaigns" />
      <AutomationShell className="space-y-4 max-w-6xl px-1 sm:px-0">
        <div className="space-y-0.5">
          <h1 className="m-0 text-lg font-semibold text-[var(--issm-ink)] sm:text-xl">Email Campaigns</h1>
          <p className="m-0 text-xs text-[var(--issm-muted)] sm:text-sm">
            Email Center history, reports, templates, and provider settings. Individual lead emails stay on the CRM lead.
          </p>
        </div>

        <CommunicationsSectionNav
          baseHref={EMAIL_CAMPAIGNS_HREF}
          current={tab}
          tabs={TABS}
          ariaLabel="Email Campaigns sections"
        />

        {!configured ? (
          <AdmissionsEmptyState
            title="Database is not configured"
            description="Connect Supabase before viewing email history."
          />
        ) : !ctx.canManageLeadOps ? (
          <AdmissionsEmptyState
            title="Email Campaigns is restricted"
            description="Only Admissions Admin, Admissions Manager, or module / global administrators can view institution-wide email campaigns."
          />
        ) : (
          <>
            {tab === "overview" || tab === "history" || tab === "reports" ? (
              <EmailCenterFiltersForm
                filters={filters}
                showSearch={tab === "history" || tab === "reports"}
                showReport={tab === "reports"}
                showTrend={tab === "overview"}
                compactPrimary
                basePath={EMAIL_CAMPAIGNS_HREF}
              />
            ) : null}

            {loadError ? (
              <AdmissionsErrorState
                title="Unable to load Email Campaigns"
                description={loadError}
                action={
                  <Link
                    href={retryHref}
                    prefetch={false}
                    className="issm-adm-focus-ring inline-flex h-8 items-center rounded-md border border-[var(--issm-danger)]/35 bg-white px-2.5 text-[12px] font-semibold text-[var(--issm-danger)] no-underline hover:bg-[var(--issm-danger)]/5"
                  >
                    Retry
                  </Link>
                }
              />
            ) : null}

            {!loadError && tab === "overview" && overview ? (
              <EmailCenterOverviewPanel overview={overview} />
            ) : null}
            {!loadError && tab === "history" && history ? (
              <EmailCenterHistoryPanel filters={filters} history={history} basePath={EMAIL_CAMPAIGNS_HREF} />
            ) : null}
            {!loadError && tab === "reports" && report ? (
              <EmailCenterReportsPanel filters={filters} report={report} />
            ) : null}
            {!loadError && tab === "compose" ? <EmailCampaignComposeLazy /> : null}
            {!loadError && tab === "recipients" ? (
              <CampaignRecipientSelectorLazy channel="EMAIL" />
            ) : null}
            {!loadError && tab === "templates" ? (
              <AutomationTemplatesWorkspace
                templates={templates}
                canManage={ctx.canManageLeadOps}
                institutionId={ctx.session.user.institution_id}
                lockedChannel="EMAIL"
              />
            ) : null}
            {!loadError && tab === "settings" ? (
              <div className="space-y-6">
                <AutomationChannelsWorkspace
                  channels={channels}
                  canManage={ctx.canManageLeadOps}
                />
                {emailDiagnostics ? (
                  <EmailDiagnosticsWorkspace
                    status={emailDiagnostics}
                    canManage={ctx.canManageLeadOps}
                  />
                ) : null}
                <p className="m-0 text-xs text-[var(--issm-muted)]">
                  Unsubscribe and bounce suppression use the existing email consent ledger and delivery status. Campaign sends revalidate marketing consent before queueing and again before dispatch.
                </p>
              </div>
            ) : null}

            {!loadError && tab === "overview" && overview && overview.sentToday === 0 && overview.sentThisMonth === 0 && overview.pendingNow === 0 && overview.failedToday === 0 ? (
              <p className="m-0 text-xs text-[var(--issm-muted)]">
                No email jobs yet for these metrics. Zero counts are valid — not an error.
              </p>
            ) : null}
          </>
        )}
      </AutomationShell>
    </>
  );
}
