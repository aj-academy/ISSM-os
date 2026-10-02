import Link from "next/link";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsMetricCard,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
  AdmissionsStatCard,
} from "@/components/admissions/ui";
import { Button } from "@/components/ui/button";
import type { AdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";
import { cn } from "@/lib/utils";

type QueueItem = {
  label: string;
  value: number;
  href: string;
  hint?: string;
  urgent?: boolean;
};

function QueueRow({ label, value, href, hint, urgent }: QueueItem) {
  return (
    <li className="list-none">
      <Link
        href={href}
        className={cn(
          "flex items-center justify-between gap-2 rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2 text-[length:var(--issm-adm-body)] no-underline transition-colors",
          "hover:border-[var(--issm-brand)]/35 hover:bg-[var(--issm-brand-soft)]/30",
          "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--issm-brand)]",
        )}
      >
        <span className="min-w-0">
          <span className="block font-medium text-[var(--issm-ink)]">{label}</span>
          {hint ? (
            <span className="mt-0.5 block text-[length:var(--issm-adm-micro)] leading-snug text-[var(--issm-muted)]">
              {hint}
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            "shrink-0 rounded border px-2 py-0.5 text-[12px] font-bold tabular-nums",
            urgent && value > 0
              ? "border-[var(--issm-amber)]/35 bg-[var(--issm-amber)]/10 text-[var(--issm-amber)]"
              : "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-ink)]",
          )}
        >
          {value}
        </span>
      </Link>
    </li>
  );
}

function RankList({
  empty,
  rows,
}: {
  empty: string;
  rows: Array<{ label: string; value: number | string }>;
}) {
  if (rows.length === 0) {
    return <p className="m-0 text-[length:var(--issm-adm-meta)] text-[var(--issm-muted)]">{empty}</p>;
  }
  return (
    <ol className="m-0 space-y-1.5 p-0">
      {rows.map((row, index) => (
        <li
          key={`${row.label}-${index}`}
          className="flex list-none items-center justify-between gap-2 text-[length:var(--issm-adm-body)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] text-[10px] font-bold text-[var(--issm-muted)]">
              {index + 1}
            </span>
            <span className="truncate text-[var(--issm-ink)]">{row.label}</span>
          </span>
          <span className="shrink-0 tabular-nums text-[var(--issm-muted)]">{row.value}</span>
        </li>
      ))}
    </ol>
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
    return (
      <AdmissionsErrorState
        title="Unable to load Command Center"
        description={loadError}
        action={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/dashboard">Retry</Link>
          </Button>
        }
      />
    );
  }

  if (!metrics) {
    return (
      <AdmissionsEmptyState
        title="Command Center unavailable"
        description="Live metrics could not be loaded for this institution."
        action={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/dashboard">Retry</Link>
          </Button>
        }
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
  const showTeamPerformance = canManageTeam || isManager || isAdmin;
  const showPipelineOverview = !isReviewer && !isPanel;
  const institutionLine = `${institutionName}${institutionShortName ? ` (${institutionShortName})` : ""} · ${roleLabel}`;

  const subtitle = isReviewer
    ? "Review documents and eligibility queues for applications needing attention."
    : isPanel
      ? "Focus on assigned interviews and evaluation work."
      : isCounsellor
        ? "Your leads, follow-ups, and work due today."
        : "Monitor today’s admissions activity, pipeline, and pending actions.";

  const primaryCta = isReviewer
    ? { href: "/admissions/queues/documents", label: "Documents queue" }
    : isPanel
      ? { href: "/admissions/interviews?filter=assigned", label: "My interviews" }
      : isCounsellor
        ? { href: "/admissions/work", label: "Open My Work" }
        : { href: "/admissions/work", label: "View today’s work" };

  const secondaryLinks = isReviewer
    ? [
        { href: "/admissions/queues/eligibility", label: "Eligibility queue" },
        { href: "/admissions/applications", label: "Applications" },
      ]
    : isPanel
      ? [{ href: "/admissions/applications", label: "Applications" }]
      : isCounsellor
        ? [
            { href: "/admissions/leads?queue=MY", label: "My leads" },
            { href: "/admissions/calls", label: "Calls" },
          ]
        : [
            { href: "/admissions/leads", label: "Leads" },
            { href: "/admissions/applications", label: "Applications" },
            ...(canManageTeam ? [{ href: "/admissions/team", label: "Team" }] : []),
          ];

  const attentionItems: QueueItem[] = isReviewer
    ? [
        {
          label: "Pending documents",
          value: kpis.pendingDocuments,
          href: "/admissions/queues/documents",
          hint: "Uploaded / under review",
          urgent: true,
        },
        {
          label: "Pending eligibility",
          value: kpis.pendingEligibility,
          href: "/admissions/queues/eligibility",
          urgent: true,
        },
      ]
    : isPanel
      ? [
          {
            label: "Assigned interviews",
            value: queues.upcomingInterviews,
            href: "/admissions/interviews?filter=assigned",
            urgent: true,
          },
          {
            label: "Open tasks",
            value: queues.openTasks,
            href: "/admissions/work?activityType=TASK&bucket=TODAY",
            hint: "All open / in-progress · opens Today task list",
          },
        ]
      : [
          {
            label: isCounsellor ? "My follow-ups today" : "Follow-ups today",
            value: queues.followUpsToday,
            href: "/admissions/work?bucket=TODAY&activityType=FOLLOW_UP",
          },
          {
            label: "Overdue follow-ups",
            value: queues.overdueFollowUps,
            href: "/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP",
            urgent: true,
          },
          {
            label: "Call follow-ups today",
            value: queues.callbacksDue,
            href: "/admissions/work?activityType=FOLLOW_UP&bucket=TODAY&followUpType=CALL",
            hint: "CALL-type follow-ups due today",
          },
          {
            label: "Tasks due today",
            value: queues.tasksDueToday,
            href: "/admissions/work?activityType=TASK&bucket=TODAY",
          },
          ...(!isCounsellor
            ? [
                {
                  label: "Unassigned leads",
                  value: queues.unassignedLeads,
                  href: "/admissions/leads?queue=UNASSIGNED",
                  urgent: true,
                } satisfies QueueItem,
              ]
            : []),
          {
            label: "Open tasks",
            value: queues.openTasks,
            href: "/admissions/work?activityType=TASK&bucket=TODAY",
            hint: "All open / in-progress · opens Today task list",
          },
        ];

  const processQueues: QueueItem[] = isReviewer
    ? []
    : isPanel
      ? []
      : [
          {
            label: "Pending documents",
            value: kpis.pendingDocuments,
            href: "/admissions/queues/documents",
            hint: "Uploaded / under review",
          },
          {
            label: "Pending eligibility",
            value: kpis.pendingEligibility,
            href: "/admissions/queues/eligibility",
          },
          {
            label: "Upcoming interviews",
            value: queues.upcomingInterviews,
            href: "/admissions/interviews?filter=upcoming",
          },
          ...(!isCounsellor
            ? [
                {
                  label: "Pending offers",
                  value: queues.pendingOffers,
                  href: "/admissions/offers?status=ISSUED",
                } satisfies QueueItem,
                {
                  label: "Recent confirmations",
                  value: queues.recentConfirmations,
                  href: "/admissions/confirmed",
                } satisfies QueueItem,
                {
                  label: "Pending handovers",
                  value: kpis.pendingHandovers,
                  href: "/admissions/confirmed?handoverStatus=PENDING",
                  urgent: true,
                } satisfies QueueItem,
              ]
            : [
                {
                  label: "Pending handovers",
                  value: kpis.pendingHandovers,
                  href: "/admissions/confirmed?handoverStatus=PENDING",
                  urgent: true,
                } satisfies QueueItem,
              ]),
        ];

  const primaryKpis = isReviewer
    ? [
        {
          label: "Pending documents",
          value: kpis.pendingDocuments,
          href: "/admissions/queues/documents",
          hint: "Uploaded / under review",
          tone: "warning" as const,
        },
        {
          label: "Pending eligibility",
          value: kpis.pendingEligibility,
          href: "/admissions/queues/eligibility",
          tone: "warning" as const,
        },
        {
          label: "Applications",
          value: kpis.applications,
          href: "/admissions/applications",
        },
      ]
    : isPanel
      ? [
          {
            label: "Assigned interviews",
            value: kpis.upcomingInterviews,
            href: "/admissions/interviews?filter=assigned",
            tone: "brand" as const,
          },
          {
            label: "Applications",
            value: kpis.applications,
            href: "/admissions/applications",
          },
          {
            label: "Selected",
            value: kpis.selected,
            href: "/admissions/applications",
          },
        ]
      : isCounsellor
        ? [
            {
              label: "My leads (institution)",
              value: kpis.totalLeads,
              href: "/admissions/leads?queue=MY",
              tone: "brand" as const,
              hint: "Open My Leads queue",
            },
            {
              label: "New leads",
              value: kpis.newLeads,
              href: "/admissions/leads?status=NEW",
            },
            {
              label: "Applications",
              value: kpis.applications,
              href: "/admissions/applications",
            },
            {
              label: "Confirmed",
              value: kpis.confirmedAdmissions,
              href: "/admissions/confirmed",
              tone: "success" as const,
            },
          ]
        : [
            {
              label: "Total leads",
              value: kpis.totalLeads,
              href: "/admissions/leads",
              tone: "brand" as const,
            },
            {
              label: "Applications",
              value: kpis.applications,
              href: "/admissions/applications",
            },
            {
              label: "Offers issued",
              value: kpis.offersIssued,
              href: "/admissions/offers?status=ISSUED",
            },
            {
              label: "Confirmed admissions",
              value: kpis.confirmedAdmissions,
              href: "/admissions/confirmed",
              tone: "success" as const,
            },
          ];

  const secondaryKpis =
    showPipelineOverview && !isCounsellor
      ? [
          {
            label: "New leads",
            value: kpis.newLeads,
            href: "/admissions/leads?status=NEW",
          },
          {
            label: "Selected",
            value: kpis.selected,
            href: "/admissions/applications",
          },
        ]
      : [];

  const attentionEmpty = attentionItems.every((item) => item.value === 0);
  const processEmpty = processQueues.every((item) => item.value === 0);

  return (
    <div className="space-y-5">
      <AdmissionsPageHeader
        title="Admissions Command Center"
        description={`${subtitle} ${institutionLine}`}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button asChild size="sm">
              <Link href={primaryCta.href}>{primaryCta.label}</Link>
            </Button>
            {secondaryLinks.map((link) => (
              <Button key={link.href} asChild size="sm" variant="outline">
                <Link href={link.href}>{link.label}</Link>
              </Button>
            ))}
          </div>
        }
      />

      <section aria-label={isCounsellor ? "My work today" : "Needs attention today"}>
        <AdmissionsSectionCard
          title={isCounsellor ? "My work today" : isReviewer || isPanel ? "Needs attention" : "Today / needs attention"}
          description={
            isCounsellor
              ? "Start here for follow-ups and tasks due now."
              : isReviewer
                ? "Review queues that block applications."
                : isPanel
                  ? "Interviews and tasks assigned to you."
                  : "Highest-priority operational work for this institution."
          }
          actions={
            showPipelineOverview ? (
              <Button asChild size="sm" variant="ghost">
                <Link href="/admissions/work">Open My Work</Link>
              </Button>
            ) : null
          }
        >
          {attentionEmpty ? (
            <AdmissionsEmptyState
              title={isPanel ? "No assigned interviews right now" : "Nothing urgent today"}
              description={
                isReviewer
                  ? "No documents or eligibility reviews are pending."
                  : isPanel
                    ? "Check back when interviews are scheduled for you."
                    : "No overdue follow-ups or due work in the current queues."
              }
              className="py-6"
            />
          ) : (
            <ul className="m-0 grid gap-2 p-0 sm:grid-cols-2 xl:grid-cols-3">
              {attentionItems.map((item) => (
                <QueueRow key={item.label} {...item} />
              ))}
            </ul>
          )}
        </AdmissionsSectionCard>
      </section>

      <section aria-label="Key performance indicators">
        <div className="mb-2 flex items-end justify-between gap-2">
          <h2 className="m-0 text-[length:var(--issm-adm-section)] font-bold text-[var(--issm-ink)]">
            {isCounsellor ? "My pipeline snapshot" : "Pipeline snapshot"}
          </h2>
          {secondaryKpis.length > 0 ? (
            <p className="m-0 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
              Primary metrics first · secondary below
            </p>
          ) : null}
        </div>
        <div
          className={cn(
            "grid gap-3",
            primaryKpis.length >= 4
              ? "sm:grid-cols-2 lg:grid-cols-4"
              : "sm:grid-cols-2 lg:grid-cols-3",
          )}
        >
          {primaryKpis.map((kpi) => (
            <AdmissionsStatCard key={kpi.label} {...kpi} />
          ))}
        </div>
        {secondaryKpis.length > 0 ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {secondaryKpis.map((kpi) => (
              <AdmissionsStatCard
                key={kpi.label}
                {...kpi}
                className="border-l-[var(--issm-line)] shadow-none"
              />
            ))}
          </div>
        ) : null}
      </section>

      {showPipelineOverview ? (
        <section className="grid gap-4 lg:grid-cols-5" aria-label="Funnel and process queues">
          <AdmissionsMetricCard title="Conversion funnel" className="lg:col-span-3">
            {funnel.length === 0 ? (
              <AdmissionsEmptyState
                title="No funnel data yet"
                description="Funnel stages appear when leads and applications exist for this institution."
                className="py-6"
              />
            ) : (
              <ol className="m-0 space-y-2.5 p-0">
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
            )}
          </AdmissionsMetricCard>

          <AdmissionsSectionCard
            title="Process queues"
            description="Where applications wait in the admissions journey."
            className="lg:col-span-2"
          >
            {processEmpty ? (
              <AdmissionsEmptyState
                title="Process queues are clear"
                description="No pending documents, eligibility, interviews, offers, or handovers."
                className="py-6"
              />
            ) : (
              <ul className="m-0 grid gap-2 p-0">
                {processQueues.map((item) => (
                  <QueueRow key={item.label} {...item} />
                ))}
              </ul>
            )}
          </AdmissionsSectionCard>
        </section>
      ) : null}

      {showTeamPerformance ? (
        <section aria-label="Team performance">
          <AdmissionsMetricCard
            title={`Team performance · ${performance.dateRangeLabel}`}
            action={
              <Button asChild size="sm" variant="outline">
                <Link href="/admissions/reports">Open reports</Link>
              </Button>
            }
          >
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <h3 className="mb-2 text-[length:var(--issm-adm-micro)] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Top programmes
                </h3>
                <RankList
                  empty="No leads in this window."
                  rows={performance.topProgrammes.map((row) => ({
                    label: String(row.programme ?? "—"),
                    value: row.leads ?? 0,
                  }))}
                />
              </div>
              <div>
                <h3 className="mb-2 text-[length:var(--issm-adm-micro)] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Top lead sources
                </h3>
                <RankList
                  empty="No leads in this window."
                  rows={performance.topSources.map((row) => ({
                    label: String(row.source ?? "—"),
                    value: row.leads ?? 0,
                  }))}
                />
              </div>
              <div>
                <h3 className="mb-2 text-[length:var(--issm-adm-micro)] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  Counsellor load
                </h3>
                <RankList
                  empty="No assigned leads in this window."
                  rows={performance.topCounsellors.map((row) => ({
                    label: String(row.counsellor ?? "—"),
                    value: row.assignedLeads ?? 0,
                  }))}
                />
                {performance.topCounsellors.length > 0 ? (
                  <p className="m-0 mt-2 text-[length:var(--issm-adm-micro)] text-[var(--issm-muted)]">
                    Assigned leads in window · not a performance score.
                  </p>
                ) : null}
              </div>
            </div>
          </AdmissionsMetricCard>
        </section>
      ) : null}
    </div>
  );
}
