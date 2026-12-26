import { Mail } from "lucide-react";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationOverviewCards } from "@/components/admissions/automation/automation-nav";
import { CommunicationsShell } from "@/components/admissions/communications/communications-shell";
import { AutomationOperationsWorkspace } from "@/components/admissions/automation/operations-workspace";
import { AutomationRulesWorkspace } from "@/components/admissions/automation/rules-workspace";
import { AutomationTemplatesWorkspace } from "@/components/admissions/automation/templates-workspace";
import { CommunicationsSectionNav } from "@/components/admissions/communications/communications-section-nav";
import { AdmissionsEmptyState, AdmissionsPageHeader } from "@/components/admissions/ui";
import {
  EMAIL_AUTOMATION_HREF,
  EMAIL_AUTOMATION_TABS,
  firstSearchParam,
  parseCommunicationsTab,
} from "@/lib/admissions/communications/center-routes";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  getAutomationOverviewStatus,
  type AutomationOverviewStatus,
} from "@/server/services/admissions/communications/automation-overview";
import { listCommunicationJobs } from "@/server/services/admissions/communications/jobs";
import { listAutomationRules } from "@/server/services/admissions/communications/rules";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";
import type { AdmissionCommunicationJobStatus } from "@/types/admissions";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "rules", label: "Rules" },
  { id: "templates", label: "Templates" },
  { id: "history", label: "History" },
] as const;

export default async function AdmissionsEmailAutomationPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const resolved = await searchParams;
  const tab = parseCommunicationsTab(resolved.tab, EMAIL_AUTOMATION_TABS, "overview");
  const statusFilter = firstSearchParam(resolved.status) ?? "ALL";

  let loadError: string | undefined;
  let overview: AutomationOverviewStatus | null = null;
  let rules: Awaited<ReturnType<typeof listAutomationRules>> = [];
  let templates: Awaited<ReturnType<typeof listCommunicationTemplates>> = [];
  let jobs: Awaited<ReturnType<typeof listCommunicationJobs>> = [];

  if (configured && ctx.canManageLeadOps) {
    try {
      if (tab === "overview") {
        overview = await getAutomationOverviewStatus({ channel: "EMAIL" });
      } else if (tab === "rules") {
        [rules, templates] = await Promise.all([
          listAutomationRules({ channel: "EMAIL" }),
          listCommunicationTemplates({ channel: "EMAIL" }),
        ]);
      } else if (tab === "templates") {
        templates = await listCommunicationTemplates({ channel: "EMAIL" });
      } else if (tab === "history") {
        jobs = await listCommunicationJobs({
          status: statusFilter as AdmissionCommunicationJobStatus | "ALL",
          channel: "EMAIL",
          limit: 100,
        });
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Email automation could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Email Automation" />
      <CommunicationsShell>
        <AdmissionsPageHeader
          title="Email Automation"
          description="Email rules, email templates, and email execution history. Disabled rules stay disabled."
          leading={<Mail className="size-5 text-[var(--issm-brand)]" aria-hidden />}
        />
        <CommunicationsSectionNav
          baseHref={EMAIL_AUTOMATION_HREF}
          current={tab}
          tabs={TABS}
          ariaLabel="Email Automation sections"
        />
        {!configured ? (
          <AdmissionsEmptyState
            title="This page is unavailable"
            description="This page cannot be loaded right now. Try again later or contact your administrator."
          />
        ) : !ctx.canManageLeadOps ? (
          <AdmissionsEmptyState
            title="Automation management is restricted"
            description="Only Admissions Admin or Manager can manage rules, templates, and channels."
          />
        ) : (
          <>
            {loadError ? <p className="text-sm text-[var(--issm-danger)]">{loadError}</p> : null}
            {tab === "overview" ? <AutomationOverviewCards overview={overview} /> : null}
            {tab === "rules" ? (
              <AutomationRulesWorkspace
                rules={rules}
                templates={templates}
                canManage={ctx.canManageLeadOps}
              />
            ) : null}
            {tab === "templates" ? (
              <AutomationTemplatesWorkspace
                templates={templates}
                canManage={ctx.canManageLeadOps}
                institutionId={ctx.session.user.institution_id}
                lockedChannel="EMAIL"
              />
            ) : null}
            {tab === "history" ? (
              <AutomationOperationsWorkspace
                jobs={jobs}
                canManage={ctx.canManageLeadOps}
                statusFilter={statusFilter}
                channelFilter="EMAIL"
                basePath={EMAIL_AUTOMATION_HREF}
                lockedChannel="EMAIL"
              />
            ) : null}
          </>
        )}
      </CommunicationsShell>
    </>
  );
}
