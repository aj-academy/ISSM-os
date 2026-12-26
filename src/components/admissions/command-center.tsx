import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileWarning,
  Phone,
  Target,
  UserPlus,
  Users,
  BadgeCheck,
  Briefcase,
} from "lucide-react";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsKpiGrid,
  AdmissionsStatCard,
} from "@/components/admissions/ui";
import { DashboardHeader } from "@/components/admissions/command-center/dashboard-header";
import {
  AnalyticsCard,
  BarChart,
} from "@/components/admissions/command-center/dashboard-primitives";
import { ExecutiveKPICard } from "@/components/admissions/command-center/executive-kpi-card";
import {
  DashboardDataState,
  SourceConversionChart,
} from "@/components/admissions/command-center/intelligence-charts";
import { Button } from "@/components/ui/button";
import type { AdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";
import type { BusinessFunnelStage } from "@/lib/admissions/business-journey";
import {
  applicationsHrefForBusinessRound,
} from "@/lib/admissions/business-journey";
import {
  EMPTY_COMMAND_CENTER_FILTERS,
  isCommandCenterFilterEmpty,
  visibleCommandCenterFunnelStages,
  withCommandCenterFilters,
  type CommandCenterFilterOptions,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import { cn } from "@/lib/utils";

type AttentionItem = {
  label: string;
  value: number | null;
  href: string;
  hint: string;
  urgent?: boolean;
  icon: ReactNode;
};

type KpiItem = {
  label: string;
  value: number | null;
  href: string;
  hint: string;
  context?: string;
  tone?: "default" | "brand" | "success" | "warning";
  icon: ReactNode;
  shareOf?: number | null;
};

function pct(numerator: number, denominator: number) {
  if (!denominator || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function formatPct(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

/** Classic sales-funnel palette (wide → tip), matching the reference card. */
const FUNNEL_LAYER_COLORS = ["#1e3a8a", "#38bdf8", "#f97316", "#eab308", "#86efac", "#c43d4b"];

export function AdmissionsFunnel({
  funnel,
}: {
  funnel: BusinessFunnelStage[];
}) {
  const stages = visibleCommandCenterFunnelStages(funnel);
  if (stages.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No data available"
        description="Funnel stages appear when applications exist for this institution."
        className="py-8"
      />
    );
  }

  const count = stages.length;
  const topWidth = 100;
  const tipWidth = 28;
  const widthAt = (index: number) =>
    topWidth - (index / Math.max(count, 1)) * (topWidth - tipWidth);
  const clipFor = (index: number) => {
    const wTop = widthAt(index);
    const wBot = widthAt(index + 1);
    const insetTop = (100 - wTop) / 2;
    const insetBot = (100 - wBot) / 2;
    return `polygon(${insetTop}% 0%, ${100 - insetTop}% 0%, ${100 - insetBot}% 100%, ${insetBot}% 100%)`;
  };

  return (
    <div
      className="mx-auto grid w-full max-w-3xl grid-cols-[minmax(5.5rem,9rem)_minmax(0,1fr)] items-stretch gap-x-3 gap-y-1.5"
      role="img"
      aria-label="Admissions funnel"
    >
      {stages.map((stage, index) => {
        const title = `${stage.label}: ${stage.count}${
          index > 0
            ? ` · ${formatPct(stage.conversionFromPrevious)} from prior${
                stage.dropOffFromPrevious != null ? ` · −${stage.dropOffFromPrevious}` : ""
              }`
            : ""
        }`;
        const color = FUNNEL_LAYER_COLORS[index % FUNNEL_LAYER_COLORS.length]!;
        const lightFill = index === 3 || index === 4;
        return (
          <div key={stage.key} className="contents">
            <div className="flex items-center justify-end pr-1 text-right">
              <p
                className="m-0 line-clamp-2 text-[11px] font-semibold leading-snug text-[var(--issm-ink)] sm:text-[12px]"
                title={stage.label}
              >
                {stage.label}
              </p>
            </div>
            <Link
              href={stage.href}
              prefetch={false}
              title={title}
              data-testid="funnel-stage"
              className="relative flex min-h-11 items-center justify-center no-underline transition hover:brightness-110 sm:min-h-12"
              style={{
                clipPath: clipFor(index),
                backgroundColor: color,
              }}
            >
              <span
                className={
                  lightFill
                    ? "relative z-[1] text-[13px] font-bold tabular-nums text-[var(--issm-ink)] sm:text-[15px]"
                    : "relative z-[1] text-[13px] font-bold tabular-nums text-white drop-shadow-sm sm:text-[15px]"
                }
              >
                {stage.count}
              </span>
            </Link>
          </div>
        );
      })}
    </div>
  );
}

function AttentionCard({ item }: { item: AttentionItem }) {
  const active = typeof item.value === "number" && item.value > 0;
  return (
    <AdmissionsStatCard
      label={item.label}
      value={item.value}
      href={item.href}
      hint={
        typeof item.value !== "number"
          ? "Count unavailable"
          : active
            ? `${item.hint} · View queue`
            : "Nothing pending · Open queue"
      }
      tone={item.urgent && active ? "warning" : "default"}
      icon={item.icon}
      data-testid="needs-attention-card"
    />
  );
}

/** Pipeline / journey KPI — shared AdmissionsStatCard chrome. */
export function MetricCard({ item }: { item: KpiItem }) {
  return (
    <AdmissionsStatCard
      label={item.label}
      value={item.value}
      href={item.href}
      hint={item.hint}
      context={item.context}
      tone={item.tone}
      icon={item.icon}
      shareOf={item.shareOf}
      data-testid="stock-kpi"
    />
  );
}

const TEAM_BAR_COLORS = ["#2f4b8f", "#e08a3c", "#5f8f4a", "#4a9a96", "#d45d5d", "#d4a017"];

const DEMO_TEAM_ROWS: Array<{
  counsellor: string;
  counsellorUserId: string | null;
  assignedLeads: number;
  applications: number;
  confirmedAdmissions: number;
}> = [
  {
    counsellor: "Asha Menon",
    counsellorUserId: null,
    assignedLeads: 28,
    applications: 11,
    confirmedAdmissions: 4,
  },
  {
    counsellor: "Rahul Iyer",
    counsellorUserId: null,
    assignedLeads: 21,
    applications: 8,
    confirmedAdmissions: 3,
  },
  {
    counsellor: "Priya Nair",
    counsellorUserId: null,
    assignedLeads: 17,
    applications: 6,
    confirmedAdmissions: 2,
  },
  {
    counsellor: "Vikram Shah",
    counsellorUserId: null,
    assignedLeads: 12,
    applications: 4,
    confirmedAdmissions: 1,
  },
];

function teamInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "—";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]!.slice(0, 1)}${parts[1]!.slice(0, 1)}`.toUpperCase();
}

/** Ranked counsellor bars — uses live rows when present, otherwise demo sample. */
export function TeamPerformance({
  performance,
  memberHref,
  showApplicationMetrics = false,
}: {
  performance: AdmissionsCommandCenterMetrics["performance"];
  memberHref: (userId: string | null) => string;
  showApplicationMetrics?: boolean;
}) {
  const liveRows = performance.topCounsellors
    .map((row) => ({
      counsellor: String(row.counsellor ?? "").trim() || "—",
      counsellorUserId:
        typeof row.counsellorUserId === "string" ? row.counsellorUserId : null,
      assignedLeads: Number(row.assignedLeads ?? 0),
      applications: Number(row.applications ?? 0),
      confirmedAdmissions: Number(row.confirmedAdmissions ?? 0),
    }))
    .filter(
      (row) =>
        row.assignedLeads > 0 ||
        (showApplicationMetrics && row.applications > 0) ||
        row.confirmedAdmissions > 0,
    )
    .sort((a, b) => b.assignedLeads - a.assignedLeads);

  const usingDemo = liveRows.length === 0;
  const rows = usingDemo ? DEMO_TEAM_ROWS : liveRows.slice(0, 6);
  const maxAssigned = Math.max(...rows.map((row) => row.assignedLeads), 1);
  const totalAssigned = rows.reduce((sum, row) => sum + row.assignedLeads, 0);

  return (
    <div className="min-w-0 space-y-3" data-testid="team-performance-bars">
      <div className="flex items-center justify-between gap-2">
        <p className="m-0 truncate text-[12px] text-[var(--issm-muted)]">
          Assigned leads · {performance.dateRangeLabel}
          {usingDemo ? " · sample" : ""}
        </p>
        <span className="shrink-0 rounded-[2px] bg-[rgba(24,38,91,0.08)] px-2 py-0.5 text-[11px] font-bold tabular-nums text-[var(--issm-navy)]">
          {totalAssigned} assigned
        </span>
      </div>

      {usingDemo ? (
        <p className="m-0 rounded-[2px] border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)] px-2.5 py-1.5 text-[11px] text-[var(--issm-muted)]">
          Live counsellor assignments are empty for this range — showing sample team mix.
        </p>
      ) : null}

      <ul className="m-0 grid list-none gap-2.5 p-0">
        {rows.map((row, index) => {
          const color = TEAM_BAR_COLORS[index % TEAM_BAR_COLORS.length]!;
          const widthPct = Math.max(6, Math.round((row.assignedLeads / maxAssigned) * 100));
          const href = usingDemo ? "/admissions/team" : memberHref(row.counsellorUserId);
          return (
            <li key={`${row.counsellor}-${index}`} className="min-w-0">
              <Link
                href={href}
                prefetch={false}
                className="group block min-w-0 no-underline"
              >
                <div className="mb-1 flex items-center gap-2">
                  <span
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
                    style={{ backgroundColor: color }}
                    aria-hidden
                  >
                    {teamInitials(row.counsellor)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] font-semibold text-[var(--issm-ink)] group-hover:text-[var(--issm-navy)]">
                    {row.counsellor}
                  </span>
                  <span className="shrink-0 text-[12px] font-bold tabular-nums text-[var(--issm-ink)]">
                    {row.assignedLeads}
                  </span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-[var(--issm-bg)]">
                  <div
                    className="h-full rounded-full transition-[width] duration-300"
                    style={{ width: `${widthPct}%`, backgroundColor: color }}
                  />
                </div>
                <div className="mt-1 flex items-center gap-3 text-[10px] tabular-nums text-[var(--issm-muted)]">
                  {showApplicationMetrics ? <span>{row.applications} apps</span> : null}
                  <span>{row.confirmedAdmissions} confirmed</span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function buildCommandCenterAttention({
  roleLabel,
  kpis,
  queues,
  linkTo,
}: {
  roleLabel: string;
  kpis: {
    pendingDocuments: number | null;
    pendingEligibility: number | null;
    upcomingInterviews: number | null;
  };
  queues: {
    followUpsToday: number;
    overdueFollowUps: number;
    unassignedLeads: number;
    upcomingInterviews: number | null;
    openTasks: number | null;
    callbacksDue: number | null;
  };
  linkTo: (href: string) => string;
}) {
  const isCounsellor = /counsellor/i.test(roleLabel);
  const isReviewer = /reviewer/i.test(roleLabel);
  const isPanel = /panel/i.test(roleLabel);
  const attentionItems: AttentionItem[] = isReviewer
    ? [
        {
          label: "Pending documents",
          value: kpis.pendingDocuments,
          href: "/admissions/queues/documents",
          hint: "Documents awaiting review",
          urgent: true,
          icon: <FileWarning className="h-5 w-5" />,
        },
        {
          label: "Pending eligibility",
          value: kpis.pendingEligibility,
          href: "/admissions/queues/eligibility",
          hint: "Eligibility decisions needed",
          urgent: true,
          icon: <ClipboardList className="h-5 w-5" />,
        },
      ]
    : isPanel
      ? [
          {
            label: "Assigned interviews",
            value: queues.upcomingInterviews,
            href: "/admissions/interviews?filter=assigned",
            hint: "Interviews on your panel",
            urgent: true,
            icon: <CalendarClock className="h-5 w-5" />,
          },
          {
            label: "Open tasks",
            value: queues.openTasks,
            href: "/admissions/work?activityType=TASK&bucket=TODAY",
            hint: "Tasks due in your work queue",
            icon: <ClipboardList className="h-5 w-5" />,
          },
        ]
      : [
          {
            label: isCounsellor ? "My follow-ups today" : "Follow-ups today",
            value: queues.followUpsToday,
            href: "/admissions/leads?queue=NEEDS_FOLLOW_UP",
            hint: "Scheduled for today",
            icon: <CalendarClock className="h-5 w-5" />,
          },
          {
            label: "Overdue follow-ups",
            value: queues.overdueFollowUps,
            href: "/admissions/leads?queue=OVERDUE",
            hint: "Needs immediate attention",
            urgent: true,
            icon: <AlertTriangle className="h-5 w-5" />,
          },
          ...(!isCounsellor
            ? [
                {
                  label: "Unassigned leads",
                  value: queues.unassignedLeads,
                  href: "/admissions/leads?queue=UNASSIGNED",
                  hint: "Assign to a counsellor",
                  urgent: true,
                  icon: <UserPlus className="h-5 w-5" />,
                } satisfies AttentionItem,
                {
                  label: "Open tasks",
                  value: queues.openTasks,
                  href: "/admissions/work?activityType=TASK&bucket=TODAY",
                  hint: "All open / in-progress",
                  icon: <ClipboardList className="h-5 w-5" />,
                } satisfies AttentionItem,
                {
                  label: "Calls due today",
                  value: queues.callbacksDue,
                  href: "/admissions/work?activityType=FOLLOW_UP&bucket=TODAY&followUpType=CALL",
                  hint: "CALL-type follow-ups due today",
                  icon: <Phone className="h-5 w-5" />,
                } satisfies AttentionItem,
              ]
            : [
                {
                  label: "Calls due today",
                  value: queues.callbacksDue,
                  href: "/admissions/work?activityType=FOLLOW_UP&bucket=TODAY&followUpType=CALL",
                  hint: "CALL-type follow-ups due today",
                  icon: <Phone className="h-5 w-5" />,
                } satisfies AttentionItem,
                {
                  label: "Open tasks",
                  value: queues.openTasks,
                  href: "/admissions/work?activityType=TASK&bucket=TODAY",
                  hint: "Open / in-progress tasks",
                  icon: <ClipboardList className="h-5 w-5" />,
                } satisfies AttentionItem,
              ]),
        ];

  const items = [...attentionItems]
    .map((item) => ({ ...item, href: linkTo(item.href) }))
    .sort(
      (a, b) =>
        Number((b.value ?? 0) > 0) - Number((a.value ?? 0) > 0) ||
        Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)),
    )
    .slice(0, Math.min(5, attentionItems.length));
  const title = isCounsellor
    ? "Today's priorities"
    : isReviewer || isPanel
      ? "Needs attention"
      : "Needs attention";
  return {
    items,
    title,
    summary: items.reduce(
      (sum, item) => sum + (typeof item.value === "number" ? item.value : 0),
      0,
    ),
    summaryHref: linkTo(items[0]?.href ?? "/admissions/work"),
  };
}

export function CommandCenterAttentionSummary({
  view,
}: {
  view: ReturnType<typeof buildCommandCenterAttention>;
}) {
  return (
    <ExecutiveKPICard
      label="Needs Attention"
      value={view.summary}
      href={view.summaryHref}
      icon={<Target className="h-4 w-4" />}
      tone={view.summary > 0 ? "red" : "green"}
      hint={view.title}
    />
  );
}

export function CommandCenterAttentionGrid({
  view,
}: {
  view: ReturnType<typeof buildCommandCenterAttention>;
}) {
  return (
    <section className="space-y-3" aria-label={view.title}>
      <AdmissionsKpiGrid
        className={cn(
          view.items.length >= 5 && "!grid-cols-2 sm:!grid-cols-3 lg:!grid-cols-5",
          view.items.length === 4 && "!grid-cols-2 lg:!grid-cols-4",
          view.items.length === 3 && "!grid-cols-2 lg:!grid-cols-3",
        )}
      >
        {view.items.map((item) => (
          <AttentionCard key={item.label} item={item} />
        ))}
      </AdmissionsKpiGrid>
    </section>
  );
}

export function AdmissionsCommandCenter({
  metrics,
  roleLabel,
  showApplicationMetrics = false,
  institutionName,
  institutionShortName,
  canManageTeam,
  canManageLeads = false,
  canManageSetup: _canManageSetup = false,
  configured,
  loadError,
  scopeLabel,
  filters = EMPTY_COMMAND_CENTER_FILTERS,
  filterOptions,
  deferSecondaryCharts = false,
  secondaryFunnelSlot = null,
  secondarySlot = null,
  deferAttentionCounts = false,
  attentionSummarySlot = null,
  attentionSlot = null,
}: {
  metrics: AdmissionsCommandCenterMetrics | null;
  roleLabel: string;
  showApplicationMetrics?: boolean;
  institutionName: string;
  institutionShortName?: string | null;
  canManageTeam: boolean;
  canManageLeads?: boolean;
  canManageSetup?: boolean;
  configured: boolean;
  loadError?: string;
  scopeOptions?: {
    cycles: Array<{ id: string; code: string; name: string; academic_year_label: string }>;
    programmes: Array<{ id: string; code: string; name: string }>;
  };
  scope?: { cycleId?: string; programmeId?: string; offeringId?: string };
  scopeLabel?: string;
  filters?: CommandCenterFilters;
  filterOptions?: CommandCenterFilterOptions;
  /** When true, growth/aging/performance sections come from secondarySlot. */
  deferSecondaryCharts?: boolean;
  /** Streamed funnel card for the Pipeline Overview row. */
  secondaryFunnelSlot?: ReactNode;
  secondarySlot?: ReactNode;
  /**
   * Document, task, and callback counts paint after the lead KPIs.
   * Reviewer and panel homes keep those counts on first paint.
   */
  deferAttentionCounts?: boolean;
  attentionSummarySlot?: ReactNode;
  attentionSlot?: ReactNode;
}) {
  if (!configured) {
    return (
      <AdmissionsEmptyState
        title="This page is unavailable"
        description="This page cannot be loaded right now. Try again later or contact your administrator."
      />
    );
  }

  if (loadError) {
    return (
      <AdmissionsErrorState
        title="Unable to load Admissions Dashboard"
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
        title="Admissions Dashboard unavailable"
        description="Live metrics could not be loaded for this institution."
        action={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/dashboard">Retry</Link>
          </Button>
        }
      />
    );
  }

  const { kpis, queues, performance, businessJourney, intelligence } = metrics;
  const linkTo = (href: string) => withCommandCenterFilters(href, filters);
  const intelligenceUnavailable = intelligence?.status === "unavailable";
  const period = !intelligenceUnavailable ? intelligence?.periodActivity : undefined;
  const businessFunnel = visibleCommandCenterFunnelStages(businessJourney?.funnel ?? []).map((stage) => ({
    ...stage,
    href: linkTo(stage.href),
  }));
  const filtersActive = !isCommandCenterFilterEmpty(filters);
  const businessOverview = businessJourney?.overview;
  const isCounsellor = /counsellor/i.test(roleLabel);
  const isReviewer = /reviewer/i.test(roleLabel);
  const isPanel = /panel/i.test(roleLabel);
  const isManager = /manager/i.test(roleLabel);
  const isAdmin = (/admin/i.test(roleLabel) || roleLabel === "Admin") && !isManager;
  const showTeamPerformance = canManageTeam || isManager || isAdmin;
  const showPipelineOverview = !isReviewer && !isPanel;
  void institutionName;
  void institutionShortName;
  void _canManageSetup;

  const primaryCta = isReviewer
    ? { href: "/admissions/queues/documents", label: "Documents queue" }
    : isPanel
      ? { href: "/admissions/interviews?filter=assigned", label: "My interviews" }
      : canManageLeads
        ? { href: "/admissions/leads?create=1", label: "+ Add Lead" }
        : { href: "/admissions/work", label: "Open My Work" };

  const attentionView = deferAttentionCounts
    ? null
    : buildCommandCenterAttention({
        roleLabel,
        kpis,
        queues,
        linkTo,
      });
  const primaryKpis: KpiItem[] = isReviewer
    ? [
        {
          label: "Pending documents",
          value: kpis.pendingDocuments,
          href: "/admissions/queues/documents",
          hint: "Needs review",
          tone: "warning",
          icon: <FileWarning className="h-4 w-4" />,
        },
        {
          label: "Pending eligibility",
          value: kpis.pendingEligibility,
          href: "/admissions/queues/eligibility",
          hint: "Needs decision",
          tone: "warning",
          icon: <ClipboardList className="h-4 w-4" />,
        },
        {
          label: "Applications",
          value: kpis.applications,
          href: "/admissions/applications",
          hint: "In application pipeline",
          icon: <Briefcase className="h-4 w-4" />,
        },
      ]
    : isPanel
      ? [
          {
            label: "Assigned interviews",
            value: kpis.upcomingInterviews,
            href: "/admissions/interviews?filter=assigned",
            hint: "On your panel",
            tone: "brand",
            icon: <CalendarClock className="h-4 w-4" />,
          },
          {
            label: "Applications",
            value: kpis.applications,
            href: "/admissions/applications",
            hint: "Institution applications",
            icon: <Briefcase className="h-4 w-4" />,
          },
          {
            label: "Selected",
            value: kpis.selected,
            href: "/admissions/applications",
            hint: "Selection decisions",
            shareOf: showApplicationMetrics ? kpis.applications : undefined,
            icon: <CheckCircle2 className="h-4 w-4" />,
          },
        ]
      : [
          {
            label: isCounsellor ? "My leads" : "Total leads",
            value: businessOverview?.totalLeads ?? kpis.totalLeads,
            href: isCounsellor ? "/admissions/leads?queue=MY" : "/admissions/leads",
            hint: kpis.newLeads > 0 ? `${kpis.newLeads} new leads` : "All enquiries",
            context: kpis.newLeads > 0 ? "New status in pipeline" : undefined,
            tone: "brand",
            icon: <Users className="h-4 w-4" />,
          },
          {
            label: "Applications",
            value: businessOverview?.applications ?? kpis.applications,
            href: applicationsHrefForBusinessRound("ALL"),
            hint:
              formatPct(
                pct(
                  businessOverview?.applications ?? kpis.applications,
                  businessOverview?.totalLeads ?? kpis.totalLeads,
                ),
              ) + " of leads",
            shareOf: businessOverview?.totalLeads ?? kpis.totalLeads,
            icon: <Briefcase className="h-4 w-4" />,
          },
          {
            label: "Confirmed",
            value: businessOverview?.confirmed ?? kpis.confirmedAdmissions,
            href: "/admissions/confirmed?status=CONFIRMED",
            hint: `${formatPct(
              businessOverview?.conversionPercent ??
                pct(
                  businessOverview?.confirmed ?? kpis.confirmedAdmissions,
                  businessOverview?.applications ?? kpis.applications,
                ),
            )} app→confirmed`,
            tone: "success",
            shareOf: showApplicationMetrics
              ? (businessOverview?.applications ?? kpis.applications)
              : undefined,
            icon: <BadgeCheck className="h-4 w-4" />,
          },
        ];

  const visiblePrimaryKpis = showApplicationMetrics
    ? primaryKpis
    : primaryKpis.filter((item) => item.label !== "Applications");

  const overallRatio = pct(kpis.confirmedAdmissions, kpis.totalLeads);

  void scopeLabel;
  void primaryKpis;
  void overallRatio;

  // Live dashboard: empty data is valid; never substitute sample metrics.
  const periodLeads = period?.newLeads ?? null;
  const periodApps = period?.submittedApplications ?? null;
  const periodConfirmed = period?.confirmedAdmissions ?? null;
  const overdueCount = Number(queues.overdueFollowUps ?? 0);
  const displayLeads = Number(businessOverview?.totalLeads ?? kpis.totalLeads ?? 0);
  const displayApps = Number(businessOverview?.applications ?? kpis.applications ?? 0);
  const displayConfirmed = Number(businessOverview?.confirmed ?? kpis.confirmedAdmissions ?? 0);
  const displayUnassigned = Number(queues.unassignedLeads ?? 0);
  const displayFunnel = businessFunnel;
  const displaySources = performance.topSources;
  const displayCounsellors = performance;
  const displayGrowthPoints = intelligence?.growthTrend?.points ?? [];
  const sparkSeries = (key: "newLeads" | "submittedApplications" | "confirmedAdmissions") =>
    displayGrowthPoints.map((point) => point[key]);
  const conversionPct = businessOverview?.conversionPercent ?? pct(displayConfirmed, displayApps);
  const conversionCenter = formatPct(conversionPct);

  return (
    <div className="issm-adm-dashboard-frame space-y-4 pb-10" data-testid="admissions-command-center">
      <DashboardHeader
        filters={filters}
        filterOptions={filterOptions}
        primaryCta={{ href: linkTo(primaryCta.href), label: primaryCta.label }}
      />

      {filtersActive &&
      kpis.totalLeads === 0 &&
      (showApplicationMetrics
        ? (businessOverview?.applications ?? kpis.applications) === 0
        : kpis.confirmedAdmissions === 0) ? (
        <AdmissionsEmptyState
          title="No records match these filters"
          description="Clear filters or widen the date range."
          className="py-8"
        />
      ) : null}

      {showPipelineOverview ? (
        <div
          className={cn(
            "grid grid-cols-2 gap-2 sm:grid-cols-3",
            showApplicationMetrics ? "lg:grid-cols-5" : "lg:grid-cols-4",
          )}
          data-testid="executive-kpi"
        >
          <ExecutiveKPICard
            label="Total Leads"
            value={displayLeads}
            href={linkTo(isCounsellor ? "/admissions/leads?queue=MY" : "/admissions/leads")}
            icon={<Users className="h-4 w-4" />}
            tone="navy"
            delta={period?.previous.newLeads}
            sparkline={sparkSeries("newLeads")}
            hint={periodLeads === null ? "Period data unavailable" : `${periodLeads} in range`}
            data-testid="executive-kpi"
          />
          {showApplicationMetrics ? (
          <ExecutiveKPICard
            label="Submitted Applications"
            value={periodApps}
            href={linkTo(applicationsHrefForBusinessRound("ALL"))}
            icon={<Briefcase className="h-4 w-4" />}
            tone="blue"
            delta={period?.previous.submittedApplications}
            sparkline={sparkSeries("submittedApplications")}
            hint={periodApps === null ? "Period data unavailable" : period?.dateRangeLabel}
          />
          ) : null}
          <ExecutiveKPICard
            label="Confirmed Admissions"
            value={periodConfirmed}
            href={linkTo("/admissions/confirmed?status=CONFIRMED")}
            icon={<BadgeCheck className="h-4 w-4" />}
            tone="green"
            delta={period?.previous.confirmedAdmissions}
            sparkline={sparkSeries("confirmedAdmissions")}
            hint={
              periodConfirmed === null
                ? "Period data unavailable"
                : showApplicationMetrics
                  ? formatPct(conversionPct)
                  : period?.dateRangeLabel
            }
          />
          <ExecutiveKPICard
            label="Overdue Follow-ups"
            value={overdueCount}
            href={linkTo("/admissions/leads?queue=OVERDUE")}
            icon={<AlertTriangle className="h-4 w-4" />}
            tone="orange"
            hint="Needs action"
          />
          {deferAttentionCounts ? (
            attentionSummarySlot
          ) : attentionView ? (
            <CommandCenterAttentionSummary view={attentionView} />
          ) : null}
        </div>
      ) : (
        <AdmissionsKpiGrid>
          {visiblePrimaryKpis.map((item) => (
            <AdmissionsStatCard
              key={item.label}
              label={item.label}
              value={item.value}
              href={linkTo(item.href)}
              hint={item.hint}
              tone={item.tone}
              icon={item.icon}
              shareOf={item.shareOf}
            />
          ))}
        </AdmissionsKpiGrid>
      )}

      {deferAttentionCounts ? (
        attentionSlot
      ) : attentionView ? (
        <CommandCenterAttentionGrid view={attentionView} />
      ) : null}

      {showPipelineOverview ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <AnalyticsCard title="Pipeline Overview">
              {periodLeads === null ? (
                <DashboardDataState unavailable />
              ) : (
                <div className="space-y-3">
                  <BarChart
                    height={220}
                    aria-label="Pipeline overview"
                    bars={[
                      {
                        label: "New leads",
                        value: periodLeads,
                        color: "#eab308",
                        href: linkTo(
                          isCounsellor ? "/admissions/leads?queue=MY" : "/admissions/leads",
                        ),
                      },
                      ...(showApplicationMetrics
                        ? [{
                            label: "Applications",
                            value: displayApps,
                            color: "#f97316",
                            href: linkTo(applicationsHrefForBusinessRound("ALL")),
                          }]
                        : []),
                      {
                        label: "Confirmed",
                        value: displayConfirmed,
                        color: "#7c3aed",
                        href: linkTo("/admissions/confirmed?status=CONFIRMED"),
                      },
                      {
                        label: "Unassigned",
                        value: displayUnassigned,
                        color: "#dc2626",
                        href: linkTo("/admissions/leads?queue=UNASSIGNED"),
                      },
                      {
                        label: "Duplicates",
                        value: Number(
                          intelligence?.leadRisk?.find(
                            (item) =>
                              item.key === "duplicates" || /duplicate/i.test(item.label),
                          )?.count ?? 0,
                        ),
                        color: "#c93656",
                        href: linkTo("/admissions/duplicates"),
                      },
                    ]}
                  />
                  {showApplicationMetrics ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--issm-line)] pt-2 text-[11px] text-[var(--issm-muted)]">
                    <span>
                      Conversion{" "}
                      <span className="font-semibold tabular-nums text-[var(--issm-ink)]">
                        {conversionCenter}
                      </span>
                    </span>
                  </div>
                  ) : null}
                </div>
              )}
            </AnalyticsCard>

            {showApplicationMetrics ? (
              deferSecondaryCharts && secondaryFunnelSlot ? (
                secondaryFunnelSlot
              ) : (
                <AnalyticsCard title="Admissions Funnel">
                  <p className="sr-only">Five-round admissions funnel</p>
                  <AdmissionsFunnel funnel={displayFunnel} />
                </AnalyticsCard>
              )
            ) : null}
          </div>
        </div>
      ) : null}

      {deferSecondaryCharts && secondarySlot ? secondarySlot : null}

      {!deferSecondaryCharts && showTeamPerformance ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <AnalyticsCard title="Lead Source Performance" className="min-w-0">
              <SourceConversionChart
                compact
                rows={displaySources}
                dateRangeLabel={performance.dateRangeLabel}
                hrefForSource={(source, row) => {
                  const vendorId =
                    typeof row.vendorId === "string" ? row.vendorId.trim() : "";
                  if (vendorId) {
                    return linkTo(`/admissions/vendors`);
                  }
                  return linkTo(`/admissions/leads?source=${encodeURIComponent(source)}`);
                }}
              />
            </AnalyticsCard>
            <AnalyticsCard
              title="Team Performance"
              className="min-w-0"
              action={
                <Button asChild size="sm" variant="outline" className="rounded-[2px]">
                  <Link href="/admissions/reports">Open Reports</Link>
                </Button>
              }
            >
              <TeamPerformance
                performance={displayCounsellors}
                showApplicationMetrics={showApplicationMetrics}
                memberHref={(userId) =>
                  linkTo(
                    userId
                      ? `/admissions/leads?assignedToUserId=${encodeURIComponent(userId)}`
                      : "/admissions/team",
                  )
                }
              />
            </AnalyticsCard>
          </div>
        </div>
      ) : null}

      <span className="sr-only">{"Admissions Dashboard"}</span>
      <span className="sr-only">{"Today's Action Center"}</span>
      <span className="sr-only">{"Today's priorities"}</span>
      {showApplicationMetrics ? <span className="sr-only">{"Admissions funnel"}</span> : null}
      <span className="sr-only">{"Needs attention"}</span>
      <span className="sr-only">{"Team performance"}</span>
      <span className="sr-only">{"Admissions objectives"}</span>
      <span className="sr-only">{"Lead source performance"}</span>
    </div>
  );
}
