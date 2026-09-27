import Link from "next/link";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsMetricCard,
  AdmissionsPageHeader,
  AdmissionsStatCard,
} from "@/components/admissions/ui";
import { Button } from "@/components/ui/button";
import type { AdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";

export function AdmissionsCommandCenter({
  metrics,
  roleLabel,
  institutionName,
  institutionShortName,
  canManageTeam,
  configured,
  loadError,
}: {
  metrics: AdmissionsCommandCenterMetrics | null;
  roleLabel: string;
  institutionName: string;
  institutionShortName?: string | null;
  canManageTeam: boolean;
  configured: boolean;
  loadError?: string;
}) {
  if (!configured) {
    return (
      <AdmissionsEmptyState
        title="Database is not configured"
        description="Connect the development Supabase project before using the Admissions Command Center."
      />
    );
  }

  if (loadError) {
    return <AdmissionsErrorState title="Unable to load Command Center" description={loadError} />;
  }

  if (!metrics) {
    return (
      <AdmissionsEmptyState
        title="Command Center unavailable"
        description="Live metrics could not be loaded for this institution."
      />
    );
  }

  const { kpis, queues, funnel, performance } = metrics;
  const maxFunnel = Math.max(...funnel.map((s) => s.count), 1);

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title="Command Center"
        description={`${institutionName}${institutionShortName ? ` (${institutionShortName})` : ""} · ${roleLabel}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/leads">Leads</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/work">My Work</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/applications">Applications</Link>
            </Button>
            {canManageTeam ? (
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/team">Team</Link>
              </Button>
            ) : null}
          </div>
        }
      />

      <section aria-label="Key performance indicators">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <AdmissionsStatCard label="Total Leads" value={kpis.totalLeads} href="/admissions/leads" tone="brand" />
          <AdmissionsStatCard label="New Leads" value={kpis.newLeads} href="/admissions/leads?status=NEW" />
          <AdmissionsStatCard
            label="Applications"
            value={kpis.applications}
            href="/admissions/applications"
          />
          <AdmissionsStatCard label="Selected" value={kpis.selected} href="/admissions/applications" />
          <AdmissionsStatCard
            label="Offers Issued"
            value={kpis.offersIssued}
            href="/admissions/offers?status=ISSUED"
          />
          <AdmissionsStatCard
            label="Confirmed Admissions"
            value={kpis.confirmedAdmissions}
            href="/admissions/confirmed"
            tone="success"
          />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <AdmissionsStatCard
            label="Pending Documents"
            value={kpis.pendingDocuments}
            hint="Uploaded / under review"
            tone="warning"
            href="/admissions/applications?status=UNDER_REVIEW"
          />
          <AdmissionsStatCard
            label="Pending Eligibility"
            value={kpis.pendingEligibility}
            tone="warning"
            href="/admissions/applications?status=UNDER_REVIEW"
          />
          <AdmissionsStatCard
            label="Upcoming Interviews"
            value={kpis.upcomingInterviews}
            href="/admissions/interviews?filter=upcoming"
          />
          <AdmissionsStatCard
            label="Pending Handovers"
            value={kpis.pendingHandovers}
            href="/admissions/confirmed?handoverStatus=PENDING"
            tone="danger"
          />
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2" aria-label="Operational queues">
        <AdmissionsMetricCard
          title="Needs Attention"
          action={
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/work">Open My Work</Link>
            </Button>
          }
        >
          <ul className="m-0 grid gap-2 p-0 sm:grid-cols-2">
            {[
              {
                label: "Today's Follow-ups",
                value: queues.followUpsToday,
                href: "/admissions/work?bucket=TODAY&activityType=FOLLOW_UP",
              },
              {
                label: "Overdue Follow-ups",
                value: queues.overdueFollowUps,
                href: "/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP",
              },
              {
                label: "Unassigned Leads",
                value: queues.unassignedLeads,
                href: "/admissions/leads?queue=UNASSIGNED",
              },
              {
                label: "Upcoming Interviews",
                value: queues.upcomingInterviews,
                href: "/admissions/interviews?filter=upcoming",
              },
              {
                label: "Pending Offers",
                value: queues.pendingOffers,
                href: "/admissions/offers?status=ISSUED",
              },
              {
                label: "Recent Confirmations",
                value: queues.recentConfirmations,
                href: "/admissions/confirmed",
              },
              {
                label: "Counsellor Performance",
                value: performance.topCounsellors.length,
                href: "/admissions/reports?report=COUNSELLOR",
              },
              {
                label: "Open Tasks",
                value: queues.openTasks,
                href: "/admissions/work?activityType=TASK&bucket=TODAY",
              },
              {
                label: "Tasks Due Today",
                value: queues.tasksDueToday,
                href: "/admissions/work?activityType=TASK&bucket=TODAY",
              },
              {
                label: "Callbacks Due",
                value: queues.callbacksDue,
                href: "/admissions/work?activityType=FOLLOW_UP&bucket=TODAY",
              },
            ].map((item) => (
              <li key={item.label} className="list-none">
                <Link
                  href={item.href}
                  className="flex items-center justify-between rounded border border-[var(--issm-line)] px-3 py-2 text-sm no-underline hover:border-[var(--issm-brand)]/40"
                >
                  <span className="text-[var(--issm-muted)]">{item.label}</span>
                  <span className="font-bold tabular-nums text-[var(--issm-ink)]">{item.value}</span>
                </Link>
              </li>
            ))}
          </ul>
        </AdmissionsMetricCard>

        <AdmissionsMetricCard title="Conversion funnel">
          <ol className="m-0 space-y-2 p-0">
            {funnel.map((stage) => (
              <li key={stage.key} className="list-none">
                <div className="mb-1 flex items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-[var(--issm-ink)]">{stage.label}</span>
                  <span className="tabular-nums text-[var(--issm-muted)]">
                    {stage.count}
                    {stage.conversionFromPrevious !== null
                      ? ` · ${stage.conversionFromPrevious}% from prior`
                      : ""}
                    {stage.conversionFromFirst !== null && stage.key !== "leads"
                      ? ` · ${stage.conversionFromFirst}% of leads`
                      : ""}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded bg-[var(--issm-bg)]">
                  <div
                    className="h-full rounded bg-[var(--issm-navy)]"
                    style={{ width: `${Math.max(4, (stage.count / maxFunnel) * 100)}%` }}
                    aria-hidden
                  />
                </div>
              </li>
            ))}
          </ol>
        </AdmissionsMetricCard>
      </section>

      <section aria-label="Performance">
        <AdmissionsMetricCard
          title={`Performance · ${performance.dateRangeLabel}`}
          action={
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/reports">Open full reports</Link>
            </Button>
          }
        >
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase text-[var(--issm-muted)]">
                Top Programmes
              </h4>
              {performance.topProgrammes.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">No leads in this window.</p>
              ) : (
                <ul className="m-0 space-y-1 p-0 text-sm">
                  {performance.topProgrammes.map((row, index) => (
                    <li key={`programme-${index}`} className="flex list-none items-center justify-between gap-2">
                      <span className="truncate text-[var(--issm-ink)]">{row.programme}</span>
                      <span className="tabular-nums text-[var(--issm-muted)]">{row.leads}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase text-[var(--issm-muted)]">
                Top Lead Sources
              </h4>
              {performance.topSources.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">No leads in this window.</p>
              ) : (
                <ul className="m-0 space-y-1 p-0 text-sm">
                  {performance.topSources.map((row, index) => (
                    <li key={`source-${index}`} className="flex list-none items-center justify-between gap-2">
                      <span className="truncate text-[var(--issm-ink)]">{row.source}</span>
                      <span className="tabular-nums text-[var(--issm-muted)]">{row.leads}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase text-[var(--issm-muted)]">
                Counsellor Performance
              </h4>
              {performance.topCounsellors.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">No assigned leads in this window.</p>
              ) : (
                <ul className="m-0 space-y-1 p-0 text-sm">
                  {performance.topCounsellors.map((row, index) => (
                    <li key={`counsellor-${index}`} className="flex list-none items-center justify-between gap-2">
                      <span className="truncate text-[var(--issm-ink)]">{row.counsellor}</span>
                      <span className="tabular-nums text-[var(--issm-muted)]">{row.assignedLeads}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </AdmissionsMetricCard>
      </section>
    </div>
  );
}
