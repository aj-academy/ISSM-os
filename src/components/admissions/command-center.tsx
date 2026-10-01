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

function QueueLink({
  label,
  value,
  href,
  hint,
}: {
  label: string;
  value: number;
  href: string;
  hint?: string;
}) {
  return (
    <li className="list-none">
      <Link
        href={href}
        className="flex items-center justify-between gap-2 rounded border border-[var(--issm-line)] px-3 py-2 text-sm no-underline hover:border-[var(--issm-brand)]/40"
      >
        <span className="min-w-0">
          <span className="block text-[var(--issm-muted)]">{label}</span>
          {hint ? (
            <span className="mt-0.5 block text-[10px] leading-snug text-[var(--issm-muted)]">
              {hint}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 font-bold tabular-nums text-[var(--issm-ink)]">{value}</span>
      </Link>
    </li>
  );
}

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
  const isCounsellor = /counsellor/i.test(roleLabel);
  const isReviewer = /reviewer/i.test(roleLabel);
  const isPanel = /panel/i.test(roleLabel);
  const isManager = /manager/i.test(roleLabel);
  const isAdmin = (/admin/i.test(roleLabel) || roleLabel === "Admin") && !isManager;

  const todayWork = [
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
      label: "Call Follow-ups Today",
      value: queues.callbacksDue,
      href: "/admissions/work?activityType=FOLLOW_UP&bucket=TODAY&followUpType=CALL",
      hint: "CALL-type follow-ups due today",
    },
    {
      label: "Tasks Due Today",
      value: queues.tasksDueToday,
      href: "/admissions/work?activityType=TASK&bucket=TODAY",
    },
  ];

  // Work queue has no all-open bucket — keep Open Tasks count honest by sending
  // operators to the task queue with clear copy (not the Overdue bucket).
  const processQueues = [
    ...(isReviewer
      ? []
      : [
          {
            label: "Unassigned Leads",
            value: queues.unassignedLeads,
            href: "/admissions/leads?queue=UNASSIGNED",
          },
        ]),
    ...(isPanel || isReviewer
      ? []
      : [
          {
            label: "Upcoming Interviews",
            value: queues.upcomingInterviews,
            href: "/admissions/interviews?filter=upcoming",
          },
        ]),
    ...(isReviewer || isPanel || isCounsellor
      ? []
      : [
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
        ]),
    ...(isPanel
      ? [
          {
            label: "Assigned Interviews",
            value: queues.upcomingInterviews,
            href: "/admissions/interviews?filter=assigned",
          },
        ]
      : []),
    {
      label: "Open Tasks",
      value: queues.openTasks,
      href: "/admissions/work?activityType=TASK&bucket=TODAY",
      hint: "All open/in-progress · opens Today task list",
    },
    ...(canManageTeam || isManager || isAdmin
      ? [
          {
            label: "Counsellor Performance",
            value: performance.topCounsellors.length,
            href: "/admissions/reports?report=COUNSELLOR",
          },
        ]
      : []),
  ];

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
            <Button asChild size="sm">
              <Link href="/admissions/work">Follow-ups / My Work</Link>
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
          {isReviewer ? (
            <>
              <AdmissionsStatCard
                label="Pending Documents"
                value={kpis.pendingDocuments}
                hint="Uploaded / under review"
                tone="warning"
                href="/admissions/queues/documents"
              />
              <AdmissionsStatCard
                label="Pending Eligibility"
                value={kpis.pendingEligibility}
                tone="warning"
                href="/admissions/queues/eligibility"
              />
              <AdmissionsStatCard
                label="Applications"
                value={kpis.applications}
                href="/admissions/applications"
              />
            </>
          ) : isPanel ? (
            <>
              <AdmissionsStatCard
                label="Upcoming Interviews"
                value={kpis.upcomingInterviews}
                href="/admissions/interviews?filter=assigned"
                tone="brand"
              />
              <AdmissionsStatCard
                label="Applications"
                value={kpis.applications}
                href="/admissions/applications"
              />
              <AdmissionsStatCard label="Selected" value={kpis.selected} href="/admissions/applications" />
            </>
          ) : (
            <>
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
            </>
          )}
        </div>
      </section>

      {!isReviewer && !isPanel ? (
      <section className="grid gap-4 lg:grid-cols-2" aria-label="Funnel and today's work">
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

        <AdmissionsMetricCard
          title={isCounsellor ? "My work today" : "Today's operational work"}
          action={
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/work">Open My Work</Link>
            </Button>
          }
        >
          <ul className="m-0 grid gap-2 p-0 sm:grid-cols-2">
            {todayWork.map((item) => (
              <QueueLink key={item.label} {...item} />
            ))}
          </ul>
        </AdmissionsMetricCard>
      </section>
      ) : null}

      <section aria-label="Process queues">
        <div className="mb-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <AdmissionsStatCard
            label="Pending Documents"
            value={kpis.pendingDocuments}
            hint="Uploaded / under review"
            tone="warning"
            href="/admissions/queues/documents"
          />
          <AdmissionsStatCard
            label="Pending Eligibility"
            value={kpis.pendingEligibility}
            tone="warning"
            href="/admissions/queues/eligibility"
          />
          <AdmissionsStatCard
            label={isPanel ? "Assigned Interviews" : "Upcoming Interviews"}
            value={kpis.upcomingInterviews}
            href={
              isPanel
                ? "/admissions/interviews?filter=assigned"
                : "/admissions/interviews?filter=upcoming"
            }
          />
          {!isReviewer && !isPanel ? (
            <AdmissionsStatCard
              label="Pending Handovers"
              value={kpis.pendingHandovers}
              href="/admissions/confirmed?handoverStatus=PENDING"
              tone="danger"
            />
          ) : null}
        </div>
        {!isReviewer ? (
        <AdmissionsMetricCard title={isCounsellor ? "Needs my attention" : "Needs Attention"}>
          <ul className="m-0 grid gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {processQueues.map((item) => (
              <QueueLink key={item.label} {...item} />
            ))}
          </ul>
        </AdmissionsMetricCard>
        ) : null}
      </section>

      {!isReviewer && !isPanel ? (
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
      ) : null}
    </div>
  );
}
