import Link from "next/link";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AutomationShell } from "@/components/admissions/automation/automation-shell";
import { EmailCenterFiltersForm } from "@/components/admissions/email-center/email-center-filters";
import { EmailCenterHistoryPanel } from "@/components/admissions/email-center/email-center-history";
import { EmailCenterNav } from "@/components/admissions/email-center/email-center-nav";
import { EmailCenterOverviewPanel } from "@/components/admissions/email-center/email-center-overview";
import { EmailCenterReportsPanel } from "@/components/admissions/email-center/email-center-reports";
import { AdmissionsEmptyState, AdmissionsErrorState } from "@/components/admissions/ui";
import {
  emailCenterFiltersToParams,
  parseEmailCenterFilters,
} from "@/lib/admissions/email-center/filters";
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
  const retryHref = (() => {
    const params = emailCenterFiltersToParams(filters);
    const qs = params.toString();
    return qs ? `/admissions/email-center?${qs}` : "/admissions/email-center";
  })();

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
        : "Email Center data could not be loaded. Please retry.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Email Center" />
      <AutomationShell className="space-y-4 max-w-6xl px-1 sm:px-0">
        <div className="space-y-0.5">
          <h1 className="m-0 text-lg font-semibold text-[var(--issm-ink)] sm:text-xl">Email Center</h1>
          <p className="m-0 text-xs text-[var(--issm-muted)] sm:text-sm">
            Daily email counts, history, and reports. SMTP settings stay under Automation.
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
            {/* Compact date/search first so KPIs are reachable on mobile without scrolling past a filter wall. */}
            <EmailCenterFiltersForm
              filters={filters}
              showSearch={filters.tab === "history" || filters.tab === "reports"}
              showReport={filters.tab === "reports"}
              showTrend={filters.tab === "overview"}
              compactPrimary
            />

            {loadError ? (
              <AdmissionsErrorState
                title="Unable to load Email Center"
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

            {!loadError && filters.tab === "overview" && overview ? (
              <EmailCenterOverviewPanel overview={overview} />
            ) : null}
            {!loadError && filters.tab === "history" && history ? (
              <EmailCenterHistoryPanel filters={filters} history={history} />
            ) : null}
            {!loadError && filters.tab === "reports" && report ? (
              <EmailCenterReportsPanel filters={filters} report={report} />
            ) : null}

            {!loadError && filters.tab === "overview" && overview && overview.sentToday === 0 && overview.sentThisMonth === 0 && overview.pendingNow === 0 && overview.failedToday === 0 ? (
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
