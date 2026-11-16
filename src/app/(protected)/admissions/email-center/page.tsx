import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { EmailCenterFiltersForm } from "@/components/admissions/email-center/email-center-filters";
import { EmailCenterHistoryPanel } from "@/components/admissions/email-center/email-center-history";
import { EmailCenterNav } from "@/components/admissions/email-center/email-center-nav";
import { EmailCenterOverviewPanel } from "@/components/admissions/email-center/email-center-overview";
import { EmailCenterReportsPanel } from "@/components/admissions/email-center/email-center-reports";
import { AdmissionsEmptyState, AdmissionsErrorState } from "@/components/admissions/ui";
import { parseEmailCenterFilters } from "@/lib/admissions/email-center/filters";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardAdmissionsStaffRoute } from "@/server/authz/admissions";
import {
  getEmailCenterHistory,
  getEmailCenterOverview,
  getEmailCenterReport,
} from "@/server/services/admissions/communications/email-center";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

export default async function AdmissionsEmailCenterPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams> | SearchParams;
}) {
  const ctx = await guardAdmissionsStaffRoute();
  const configured = isPublicSupabaseConfigured();
  const resolved = await Promise.resolve(searchParams);
  const filters = parseEmailCenterFilters(resolved);

  let loadError: string | undefined;
  let overview = null;
  let history = null;
  let report = null;

  if (configured && ctx.canManageLeadOps) {
    try {
      if (filters.tab === "overview") {
        overview = await getEmailCenterOverview(filters);
      } else if (filters.tab === "history") {
        history = await getEmailCenterHistory(filters);
      } else {
        report = await getEmailCenterReport(filters);
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Email Center data could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Email Center" />
      <AutomationShell>
        <div className="space-y-1">
          <h1 className="m-0 text-xl font-semibold text-[var(--issm-ink)]">Email Center</h1>
          <p className="m-0 text-sm text-[var(--issm-muted)]">
            Institution email history, daily counts, and reports. SMTP send configuration is managed under Automation.
          </p>
        </div>

        <EmailCenterNav filters={filters} />

        {!configured ? (
          <AdmissionsEmptyState
            title="Database is not configured"
            description="Connect Supabase before viewing email history."
          />
        ) : !ctx.canManageLeadOps ? (
          <AdmissionsEmptyState
            title="Email Center is restricted"
            description="Only Admissions Admin, Admissions Manager, or module / global administrators can view institution-wide email history."
          />
        ) : (
          <>
            <EmailCenterFiltersForm
              filters={filters}
              showSearch={filters.tab === "history" || filters.tab === "reports"}
              showReport={filters.tab === "reports"}
              showTrend={filters.tab === "overview"}
            />
            {loadError ? <AdmissionsErrorState title="Unable to load Email Center" description={loadError} /> : null}
            {!loadError && filters.tab === "overview" && overview ? (
              <EmailCenterOverviewPanel overview={overview} />
            ) : null}
            {!loadError && filters.tab === "history" && history ? (
              <EmailCenterHistoryPanel filters={filters} history={history} />
            ) : null}
            {!loadError && filters.tab === "reports" && report ? (
              <EmailCenterReportsPanel filters={filters} report={report} />
            ) : null}
          </>
        )}
      </AutomationShell>
    </>
  );
}
