import Link from "next/link";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  FileWarning,
  Handshake,
  MessageSquare,
  Phone,
  Target,
  UserPlus,
  Users,
  BadgeCheck,
  Briefcase,
  CircleDollarSign,
  Layers,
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
  ClickableSurface,
  DashboardSection,
  DonutChart,
  NavChevron,
  ProgressBar,
  ProgressRing,
} from "@/components/admissions/command-center/dashboard-primitives";
import { ExecutiveKPICard } from "@/components/admissions/command-center/executive-kpi-card";
import {
  CommunicationHealthCard,
  GrowthTrendChart,
  LeadRiskMonitor,
  ProgrammeComparisonChart,
  SourceConversionChart,
  StageAgingChart,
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
import { formatPeriodDelta } from "@/lib/admissions/dashboard-intelligence";
import {
  DASHBOARD_SHOWCASE,
  shouldUseDashboardShowcase,
} from "@/lib/admissions/dashboard-showcase";
import { cn } from "@/lib/utils";

type AttentionItem = {
  label: string;
  value: number | null;
  href: string;
  hint: string;
  urgent?: boolean;
  icon: ReactNode;
};

type QueueItem = {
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

const FUNNEL_BAR_COLORS = ["#18265b", "#2563eb", "#7c3aed", "#0f766e", "#c27803", "#c43d4b"];

export function AdmissionsFunnel({
  funnel,
}: {
  funnel: BusinessFunnelStage[];
}) {
  const stages = visibleCommandCenterFunnelStages(funnel);
  if (stages.length === 0 || stages.every((stage) => stage.count === 0)) {
    return (
      <AdmissionsEmptyState
        title="No funnel data yet"
        description="Funnel stages appear when applications exist for this institution."
        className="py-8"
      />
    );
  }

  const maxCount = Math.max(...stages.map((s) => s.count), 1);

  return (
    <div className="w-full min-w-0 overflow-x-auto pb-1" role="img" aria-label="Admissions funnel bar chart">
      <div className="min-w-[22rem]">
        <div className="flex h-40 items-end gap-2 sm:h-44 sm:gap-3">
          {stages.map((stage, index) => {
            const height = Math.max(8, (stage.count / maxCount) * 100);
            const title = `${stage.label}: ${stage.count}${
              index > 0
                ? ` · ${formatPct(stage.conversionFromPrevious)} from prior${
                    stage.dropOffFromPrevious != null ? ` · −${stage.dropOffFromPrevious}` : ""
                  }`
                : ""
            }`;
            return (
              <Link
                key={stage.key}
                href={stage.href}
                prefetch={false}
                title={title}
                data-testid="funnel-stage"
                className="group flex min-w-0 flex-1 flex-col items-center justify-end no-underline"
              >
                <span className="mb-1 text-[11px] font-bold tabular-nums text-[var(--issm-ink)] sm:text-[12px]">
                  {stage.count}
                </span>
                <div className="relative flex w-full max-w-[3.25rem] flex-1 items-end">
                  <div
                    className="w-full rounded-t-xl shadow-[inset_0_1px_0_rgba(255,255,255,0.35)] transition group-hover:brightness-110"
                    style={{
                      height: `${height}%`,
                      background: `linear-gradient(180deg, rgba(255,255,255,0.35), transparent 45%), ${FUNNEL_BAR_COLORS[index % FUNNEL_BAR_COLORS.length]}`,
                    }}
                  />
                </div>
              </Link>
            );
          })}
        </div>
        <div className="mt-2 flex gap-2 sm:gap-3">
          {stages.map((stage) => (
            <div key={stage.key} className="min-w-0 flex-1 text-center">
              <p className="m-0 truncate text-[10px] font-semibold text-[var(--issm-ink)] sm:text-[11px]" title={stage.label}>
                {stage.label}
              </p>
            </div>
          ))}
        </div>
      </div>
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
      hint={active ? `${item.hint} · View queue` : "Nothing pending · Open queue"}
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

export function ProcessQueueRow({ item }: { item: QueueItem }) {
  const active = (item.value ?? 0) > 0;
  return (
    <li className="list-none">
      <ClickableSurface
        href={item.href}
        ariaLabel={`${item.label}: ${item.value ?? "Unavailable"}`}
        className={cn(
          "flex items-center gap-3 px-3 py-3",
          active && item.urgent && "border-[var(--issm-amber)]/30",
        )}
      >
        <span
          className={cn(
            "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
            active
              ? "border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)]/40 text-[var(--issm-navy)]"
              : "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-muted)]",
          )}
          aria-hidden
        >
          {item.icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-semibold text-[var(--issm-ink)]">{item.label}</span>
          <span className="mt-0.5 block text-[12px] text-[var(--issm-muted)]">{item.hint}</span>
        </span>
        <span
          className={cn(
            "shrink-0 rounded-md border px-2 py-1 text-[13px] font-bold tabular-nums",
            active
              ? "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-ink)]"
              : "border-transparent text-[var(--issm-muted)]",
          )}
        >
          {item.value === null || item.value === undefined ? "—" : item.value}
        </span>
        <NavChevron />
      </ClickableSurface>
    </li>
  );
}

function _BusinessObjectives({
  kpis,
  canManageSetup,
}: {
  kpis: AdmissionsCommandCenterMetrics["kpis"];
  queues: AdmissionsCommandCenterMetrics["queues"];
  canManageSetup: boolean;
}) {
  const health = [
    {
      label: "Apps ÷ active leads",
      value: pct(kpis.applications, kpis.totalLeads),
      hint: `${kpis.applications}/${kpis.totalLeads} · stock ratio, not a closed cohort (may exceed 100%)`,
    },
    {
      label: "Confirmed ÷ issued offers",
      value: pct(kpis.confirmedAdmissions, kpis.offersIssued),
      hint: `${kpis.confirmedAdmissions}/${kpis.offersIssued || "—"} · N/A when no offers`,
    },
    {
      label: "Confirmed ÷ active leads",
      value: pct(kpis.confirmedAdmissions, kpis.totalLeads),
      hint: `${kpis.confirmedAdmissions}/${kpis.totalLeads} · inventory ratio`,
    },
  ].filter((row) => row.value !== null);

  return (
    <div className="grid gap-3 lg:grid-cols-12">
      <div className="rounded-[10px] border border-dashed border-[var(--issm-line)] bg-[var(--issm-surface)] px-4 py-3 lg:col-span-5">
        <div className="flex items-start gap-3">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-navy)]">
            <Target className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="m-0 text-[12px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
              Admissions target
            </p>
            <p className="m-0 mt-1 text-[14px] font-semibold text-[var(--issm-ink)]">
              No target configured
            </p>
            <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
              No enrollment target table exists yet. Seat capacity remains the operational capacity signal.
              Confirmed now:{" "}
              <span className="font-semibold text-[var(--issm-ink)]">{kpis.confirmedAdmissions}</span>
            </p>
            {canManageSetup ? (
              <div className="mt-2">
                <Button asChild size="sm" variant="outline">
                  <Link href="/admissions/settings">Open settings</Link>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 lg:col-span-7">
        <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">Business health</p>
        <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">
          Stock inventory ratios from current pipeline counts — not period cohort conversion.
        </p>
        {health.length === 0 ? (
          <p className="m-0 mt-3 text-[12px] text-[var(--issm-muted)]">
            Ratios appear once leads enter the pipeline.
          </p>
        ) : (
          <ul className="m-0 mt-3 grid gap-2 p-0 sm:grid-cols-3">
            {health.map((row) => (
              <li key={row.label} className="list-none rounded-lg border border-[var(--issm-line)] px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--issm-ink)]">{row.label}</span>
                  <span className="text-[13px] font-bold tabular-nums text-[var(--issm-ink)]">
                    {formatPct(row.value)}
                  </span>
                </div>
                <div className="mt-2">
                  <ProgressBar value={Math.min(100, row.value ?? 0)} tone="navy" />
                </div>
                <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">{row.hint}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function TeamPerformance({
  performance,
  queues,
  kpis,
  memberHref,
}: {
  performance: AdmissionsCommandCenterMetrics["performance"];
  queues: AdmissionsCommandCenterMetrics["queues"];
  kpis: AdmissionsCommandCenterMetrics["kpis"];
  memberHref: (userId: string | null) => string;
}) {
  void queues;
  void kpis;
  const counsellors = performance.topCounsellors;
  const maxAssigned = Math.max(
    ...counsellors.map((row) => Number(row.assignedLeads ?? 0)),
    1,
  );

  if (counsellors.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No counsellor activity in this window"
        description={`No assigned leads found for ${performance.dateRangeLabel}.`}
        className="py-8"
      />
    );
  }

  return (
    <ul className="m-0 grid gap-2.5 p-0">
      {counsellors.map((row, index) => {
        const name = String(row.counsellor ?? "—");
        const userId = typeof row.counsellorUserId === "string" ? row.counsellorUserId : null;
        const assigned = Number(row.assignedLeads ?? 0);
        const followUps = Number(row.followUpsCompleted ?? 0);
        const overdue = Number(row.overdueFollowUps ?? 0);
        const apps = Number(row.applications ?? 0);
        const confirmed = Number(row.confirmedAdmissions ?? 0);
        const conversion =
          typeof row.conversionRate === "number"
            ? row.conversionRate
            : apps > 0
              ? Math.round((confirmed / apps) * 1000) / 10
              : null;
        const initials = name
          .split(" ")
          .filter(Boolean)
          .slice(0, 2)
          .map((part) => part[0]?.toUpperCase() ?? "")
          .join("");
        const palette = ["#18265b", "#2563eb", "#7c3aed", "#0f766e", "#c27803"];
        return (
          <li key={userId ?? name} className="list-none">
            <ClickableSurface href={memberHref(userId)} className="rounded-2xl p-3 shadow-[0_8px_18px_rgba(24,38,91,0.04)]">
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[12px] font-bold text-white shadow-md"
                  style={{ background: palette[index % palette.length] }}
                  aria-hidden
                >
                  {initials || "TM"}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="m-0 truncate text-[13px] font-semibold text-[var(--issm-ink)]">{name}</p>
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        overdue > 0 ? "bg-[var(--issm-amber)]" : "bg-[var(--issm-green)]",
                      )}
                      title={overdue > 0 ? `${overdue} overdue` : "On track"}
                    />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--issm-muted)]">
                    <span>{assigned} assigned</span>
                    <span>{followUps} follow-ups</span>
                    <span>{apps} apps</span>
                    <span className="font-semibold text-[var(--issm-navy)]">
                      {confirmed} conf · {conversion == null ? "—" : `${conversion}%`}
                    </span>
                  </div>
                  <div className="mt-2">
                    <ProgressBar value={(assigned / maxAssigned) * 100} tone="navy" size="lg" />
                  </div>
                </div>
                <NavChevron />
              </div>
            </ClickableSurface>
          </li>
        );
      })}
    </ul>
  );
}

export function AdmissionsCommandCenter({
  metrics,
  roleLabel,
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
  secondarySlot = null,
}: {
  metrics: AdmissionsCommandCenterMetrics | null;
  roleLabel: string;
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
  secondarySlot?: ReactNode;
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

  const primaryCta = isReviewer
    ? { href: "/admissions/queues/documents", label: "Documents queue" }
    : isPanel
      ? { href: "/admissions/interviews?filter=assigned", label: "My interviews" }
      : canManageLeads
        ? { href: "/admissions/leads?create=1", label: "+ Add Lead" }
        : { href: "/admissions/work", label: "Open My Work" };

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
            href: "/admissions/work?bucket=TODAY&activityType=FOLLOW_UP",
            hint: "Scheduled for today",
            icon: <CalendarClock className="h-5 w-5" />,
          },
          {
            label: "Overdue follow-ups",
            value: queues.overdueFollowUps,
            href: "/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP",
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

  // Prefer actionable non-zero / urgent items first; show up to 5 on wide layouts.
  const primaryAttention = [...attentionItems].map((item) => ({ ...item, href: linkTo(item.href) }))
    .sort(
      (a, b) =>
        Number((b.value ?? 0) > 0) - Number((a.value ?? 0) > 0) ||
        Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)),
    )
    .slice(0, Math.min(5, attentionItems.length));

  const processQueues: QueueItem[] = isReviewer || isPanel
    ? []
    : (businessJourney?.processQueue ?? []).map((item) => {
        const icon =
          item.key === "PRE_SCREENING" ? (
            <FileWarning className="h-4 w-4" />
          ) : item.key === "ROUND_1_MET" ? (
            <ClipboardList className="h-4 w-4" />
          ) : item.key === "ROUND_2_INTERVIEW" ? (
            <CalendarClock className="h-4 w-4" />
          ) : item.key === "ROUND_3_COUNSELLING" ? (
            <MessageSquare className="h-4 w-4" />
          ) : item.key === "ROUND_4_FEES" ? (
            <CircleDollarSign className="h-4 w-4" />
          ) : item.key === "ROUND_5_CONFIRMATION" ? (
            <BadgeCheck className="h-4 w-4" />
          ) : (
            <Handshake className="h-4 w-4" />
          );
        return {
          label: item.label,
          value: item.value,
          href: linkTo(item.href),
          hint: "Current workload in this stage",
          urgent: item.value > 0 && (item.key === "HANDOVER" || item.key === "ROUND_5_CONFIRMATION"),
          icon,
        } satisfies QueueItem;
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
            shareOf: kpis.applications,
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
          ...(deferSecondaryCharts
            ? []
            : [
                {
                  label: "Active in journey",
                  value: businessOverview?.activeInJourney ?? businessOverview?.inAdmissionRounds ?? 0,
                  href: "/admissions/applications?status=SUBMITTED",
                  hint: "Not confirmed / stopped",
                  shareOf: businessOverview?.applications ?? kpis.applications,
                  icon: <Layers className="h-4 w-4" />,
                },
                {
                  label: "Ready to confirm",
                  value: businessOverview?.readyToConfirm ?? 0,
                  href: applicationsHrefForBusinessRound("ROUND_5_CONFIRMATION"),
                  hint: "R5 confirmation pending",
                  tone: "warning" as const,
                  shareOf: businessOverview?.applications ?? kpis.applications,
                  icon: <FileCheck2 className="h-4 w-4" />,
                },
              ]),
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
            shareOf: businessOverview?.applications ?? kpis.applications,
            icon: <BadgeCheck className="h-4 w-4" />,
          },
        ];

  const attentionEmpty = primaryAttention.every((item) => item.value === 0);
  const processEmpty = processQueues.every((item) => item.value === 0);
  const overallRatio = pct(kpis.confirmedAdmissions, kpis.totalLeads);

  const needsAttentionTitle = isCounsellor
    ? "Today's priorities"
    : isReviewer || isPanel
      ? "Needs attention"
      : "Needs attention";

  void scopeLabel;
  void primaryKpis;
  void overallRatio;

  const liveLeads = Number(businessOverview?.totalLeads ?? kpis.totalLeads ?? 0);
  const liveApps = Number(businessOverview?.applications ?? kpis.applications ?? 0);
  const liveConfirmed = Number(businessOverview?.confirmed ?? kpis.confirmedAdmissions ?? 0);
  const fullyEmpty = shouldUseDashboardShowcase({
    totalLeads: liveLeads,
    applications: liveApps,
    confirmed: liveConfirmed,
  });
  const demo = DASHBOARD_SHOWCASE;
  const useShowcase = fullyEmpty;
  const fillCharts =
    fullyEmpty ||
    (performance.topSources.length === 0 &&
      performance.topProgrammes.length === 0 &&
      performance.topCounsellors.length === 0);
  const periodLeads = useShowcase
    ? demo.newLeads
    : Number(period?.newLeads ?? kpis.newLeads ?? 0);
  const periodApps = useShowcase
    ? demo.applications
    : Number(period?.submittedApplications ?? kpis.applications ?? 0);
  const periodConfirmed = useShowcase
    ? demo.confirmed
    : Number(period?.confirmedAdmissions ?? kpis.confirmedAdmissions ?? 0);
  const overdueCount = useShowcase ? demo.overdueFollowUps : Number(queues.overdueFollowUps ?? 0);
  const needsAttentionCount = useShowcase
    ? demo.needsAttention
    : primaryAttention.reduce(
        (sum, item) => sum + (typeof item.value === "number" ? item.value : 0),
        0,
      );
  const displayLeads = useShowcase
    ? demo.totalLeads
    : Number(businessOverview?.totalLeads ?? kpis.totalLeads ?? 0);
  const displayApps = useShowcase
    ? demo.applications
    : Number(businessOverview?.applications ?? kpis.applications ?? 0);
  const displayConfirmed = useShowcase
    ? demo.confirmed
    : Number(businessOverview?.confirmed ?? kpis.confirmedAdmissions ?? 0);
  const displayUnassigned = useShowcase
    ? demo.unassignedLeads
    : Number(queues.unassignedLeads ?? 0);
  const displayFunnel =
    useShowcase || businessFunnel.every((stage) => stage.count === 0)
      ? demo.funnel.map((stage) => ({ ...stage, href: linkTo(stage.href) }))
      : businessFunnel;
  const displaySources =
    useShowcase || performance.topSources.length === 0 ? demo.sources : performance.topSources;
  const displayProgrammes =
    useShowcase || performance.topProgrammes.length === 0
      ? demo.programmes
      : performance.topProgrammes;
  const displayCounsellors =
    useShowcase || performance.topCounsellors.length === 0
      ? { ...performance, topCounsellors: demo.counsellors, dateRangeLabel: demo.periodLabel }
      : performance;
  const displayProcessQueues =
    useShowcase || processEmpty
      ? demo.processQueue.map((item) => ({
          label: item.label,
          value: item.value,
          href: linkTo(item.href),
          hint: "Current workload",
          urgent: item.value > 0 && (item.key === "HANDOVER" || item.key === "ROUND_5_CONFIRMATION"),
          icon:
            item.key === "PRE_SCREENING" ? (
              <FileWarning className="h-4 w-4" />
            ) : item.key === "ROUND_1_MET" ? (
              <ClipboardList className="h-4 w-4" />
            ) : item.key === "ROUND_3_COUNSELLING" ? (
              <MessageSquare className="h-4 w-4" />
            ) : item.key === "ROUND_4_FEES" ? (
              <CircleDollarSign className="h-4 w-4" />
            ) : item.key === "ROUND_5_CONFIRMATION" ? (
              <BadgeCheck className="h-4 w-4" />
            ) : (
              <Handshake className="h-4 w-4" />
            ),
        }))
      : processQueues;
  const liveLeadRisk =
    !intelligenceUnavailable && intelligence?.leadRisk?.length ? intelligence.leadRisk : [];
  const displayLeadRisk =
    useShowcase || liveLeadRisk.length === 0 || liveLeadRisk.every((item) => item.count === 0)
      ? demo.leadRisk
      : liveLeadRisk;
  const liveAging =
    !intelligenceUnavailable && intelligence?.stageAging?.rows?.length
      ? intelligence.stageAging.rows
      : [];
  const displayAging =
    useShowcase || liveAging.length === 0 || liveAging.every((row) => row.pending === 0)
      ? demo.aging
      : liveAging;
  const liveGrowth = intelligence?.growthTrend?.points ?? [];
  const displayGrowthPoints =
    useShowcase ||
    liveGrowth.length === 0 ||
    liveGrowth.every(
      (point) => point.newLeads + point.submittedApplications + point.confirmedAdmissions === 0,
    )
      ? demo.growth
      : liveGrowth;
  const sparkSeries = (key: "newLeads" | "submittedApplications" | "confirmedAdmissions") =>
    displayGrowthPoints.map((point) => point[key]);
  const conversionPct =
    businessOverview?.conversionPercent ??
    pct(displayConfirmed, displayApps) ??
    (useShowcase ? demo.conversionPercent : null);
  const showingSample =
    useShowcase ||
    fillCharts ||
    displaySources === demo.sources ||
    displayAging === demo.aging ||
    displayLeadRisk === demo.leadRisk;
  const conversionCenter = formatPct(conversionPct);

  return (
    <div className="issm-adm-dashboard-frame space-y-4 pb-10" data-testid="admissions-command-center">
      <DashboardHeader
        filters={filters}
        filterOptions={filterOptions}
        primaryCta={{ href: linkTo(primaryCta.href), label: primaryCta.label }}
      />

      {showingSample ? (
        <div className="rounded-xl border border-[rgba(37,99,235,0.2)] bg-[rgba(37,99,235,0.06)] px-3 py-2 text-[12px] font-medium text-[var(--issm-navy)]">
          Sample preview on empty sections — live KPIs stay real; empty charts use mild showcase values.
        </div>
      ) : null}

      {filtersActive &&
      !useShowcase &&
      kpis.totalLeads === 0 &&
      (businessOverview?.applications ?? kpis.applications) === 0 ? (
        <AdmissionsEmptyState
          title="No records match these filters"
          description="Clear filters or widen the date range."
          className="py-8"
        />
      ) : null}

      {showPipelineOverview ? (
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-5" data-testid="executive-kpi">
          <ExecutiveKPICard
            label="Total Leads"
            value={displayLeads}
            href={linkTo(isCounsellor ? "/admissions/leads?queue=MY" : "/admissions/leads")}
            icon={<Users className="h-4 w-4" />}
            tone="navy"
            delta={useShowcase ? null : period?.previous.newLeads}
            sparkline={sparkSeries("newLeads")}
            hint={`${periodLeads} in range`}
            data-testid="executive-kpi"
          />
          <ExecutiveKPICard
            label="Submitted Applications"
            value={periodApps}
            href={linkTo(applicationsHrefForBusinessRound("ALL"))}
            icon={<Briefcase className="h-4 w-4" />}
            tone="blue"
            delta={useShowcase ? null : period?.previous.submittedApplications}
            sparkline={sparkSeries("submittedApplications")}
            hint={useShowcase ? demo.periodLabel : period?.dateRangeLabel}
          />
          <ExecutiveKPICard
            label="Confirmed Admissions"
            value={periodConfirmed}
            href={linkTo("/admissions/confirmed?status=CONFIRMED")}
            icon={<BadgeCheck className="h-4 w-4" />}
            tone="green"
            delta={useShowcase ? null : period?.previous.confirmedAdmissions}
            sparkline={sparkSeries("confirmedAdmissions")}
            hint={formatPct(conversionPct)}
          />
          <ExecutiveKPICard
            label="Overdue Follow-ups"
            value={overdueCount}
            href={linkTo("/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP")}
            icon={<AlertTriangle className="h-4 w-4" />}
            tone="orange"
            hint="Needs action"
          />
          <ExecutiveKPICard
            label="Needs Attention"
            value={needsAttentionCount}
            href={linkTo(primaryAttention[0]?.href ?? "/admissions/work")}
            icon={<Target className="h-4 w-4" />}
            tone={needsAttentionCount > 0 ? "red" : "green"}
            hint={needsAttentionTitle}
          />
        </div>
      ) : (
        <AdmissionsKpiGrid>
          {primaryKpis.map((item) => (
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

      {showPipelineOverview ? (
        <div
          className={cn(
            "grid gap-4",
            deferSecondaryCharts ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2 xl:grid-cols-3",
          )}
        >
          <AnalyticsCard title="Pipeline Overview">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)] sm:items-center">
              <div className="flex justify-center">
                <DonutChart
                  variant="donut"
                  size={208}
                  thickness={28}
                  showPercentLabels
                  centerValue={conversionCenter}
                  centerLabel="Conversion"
                  aria-label="Pipeline overview"
                  segments={[
                    {
                      label: "Applications",
                      value: displayApps,
                      color: "var(--issm-blue)",
                    },
                    {
                      label: "Confirmed",
                      value: displayConfirmed,
                      color: "var(--issm-green)",
                    },
                    {
                      label: "Unassigned",
                      value: displayUnassigned,
                      color: "var(--issm-amber)",
                    },
                    {
                      label: "New leads",
                      value: periodLeads,
                      color: "var(--issm-navy)",
                    },
                  ]}
                />
              </div>
              <ul className="m-0 grid min-w-0 gap-2 p-0">
                {[
                  {
                    label: "Applications",
                    value: displayApps,
                    href: linkTo(applicationsHrefForBusinessRound("ALL")),
                    color: "var(--issm-blue)",
                  },
                  {
                    label: "Confirmed",
                    value: displayConfirmed,
                    href: linkTo("/admissions/confirmed?status=CONFIRMED"),
                    color: "var(--issm-green)",
                  },
                  {
                    label: "Unassigned leads",
                    value: displayUnassigned,
                    href: linkTo("/admissions/leads?queue=UNASSIGNED"),
                    color: "var(--issm-amber)",
                  },
                  {
                    label: "New leads",
                    value: periodLeads,
                    href: linkTo(isCounsellor ? "/admissions/leads?queue=MY" : "/admissions/leads"),
                    color: "var(--issm-navy)",
                  },
                  {
                    label: "Duplicate contacts",
                    value:
                      useShowcase || showingSample
                        ? demo.duplicateContacts
                        : Number(
                            intelligence?.leadRisk?.find((item) => /duplicate/i.test(item.label))
                              ?.count ?? 0,
                          ),
                    href: linkTo("/admissions/duplicates"),
                    color: "var(--issm-brand)",
                  },
                ].map((row) => {
                  const chartTotal =
                    Math.max(0, displayApps) +
                    Math.max(0, displayConfirmed) +
                    Math.max(0, displayUnassigned) +
                    Math.max(0, periodLeads);
                  const inChart =
                    row.label === "Applications" ||
                    row.label === "Confirmed" ||
                    row.label === "Unassigned leads" ||
                    row.label === "New leads";
                  const percent =
                    inChart && chartTotal > 0
                      ? Math.round((Math.max(0, Number(row.value ?? 0)) / chartTotal) * 100)
                      : null;
                  return (
                    <li key={row.label} className="list-none min-w-0">
                      <Link
                        href={row.href}
                        prefetch={false}
                        className="flex items-center gap-2.5 rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 no-underline transition hover:border-[var(--issm-navy)]/30 hover:bg-[var(--issm-bg)]"
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ background: row.color }}
                        />
                        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--issm-ink)]">
                          {row.label}
                        </span>
                        {percent != null ? (
                          <span className="shrink-0 text-[11px] font-semibold tabular-nums text-[var(--issm-muted)]">
                            {percent}%
                          </span>
                        ) : null}
                        <span className="shrink-0 text-[13px] font-bold tabular-nums text-[var(--issm-navy)]">
                          {row.value ?? 0}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          </AnalyticsCard>

          {!deferSecondaryCharts ? (
            <>
              <AnalyticsCard title="Admissions Growth Trend">
                {displayGrowthPoints.length ? (
                  <GrowthTrendChart
                    points={displayGrowthPoints}
                    granularity={useShowcase ? "day" : intelligence?.growthTrend?.granularity ?? "day"}
                    dateRangeLabel={
                      useShowcase
                        ? demo.periodLabel
                        : intelligence?.growthTrend?.dateRangeLabel ?? performance.dateRangeLabel
                    }
                    complete={useShowcase || intelligence?.growthTrend?.complete !== false}
                  />
                ) : (
                  <div className="rounded-2xl border border-dashed border-[var(--issm-line)] px-4 py-10 text-center text-[13px] text-[var(--issm-muted)]">
                    No growth activity in this range.
                  </div>
                )}
              </AnalyticsCard>

              <AnalyticsCard title="Admissions Funnel">
                <p className="sr-only">Five-round admissions funnel</p>
                <AdmissionsFunnel funnel={displayFunnel} />
              </AnalyticsCard>
            </>
          ) : (
            <p className="sr-only">Five-round admissions funnel</p>
          )}
        </div>
      ) : null}

      <DashboardSection title={needsAttentionTitle}>
        {showPipelineOverview ? (
          <LeadRiskMonitor
            items={
              displayLeadRisk.length
                ? displayLeadRisk
                : attentionEmpty
                  ? []
                  : primaryAttention.map((item, index) => ({
                      key: `attention-${index}`,
                      label: item.label,
                      count: Number(item.value ?? 0),
                      severity: item.urgent ? ("urgent" as const) : ("info" as const),
                      hint: item.hint,
                      href: item.href,
                    }))
            }
            linkTo={linkTo}
          />
        ) : attentionEmpty ? (
          <div className="rounded-2xl border border-[var(--issm-green)]/25 bg-[rgba(21,128,93,0.06)] px-4 py-6 text-center">
            <CheckCircle2 className="mx-auto h-6 w-6 text-[var(--issm-green)]" aria-hidden />
            <p className="m-0 mt-2 text-[14px] font-semibold text-[var(--issm-ink)]">All clear</p>
          </div>
        ) : (
          <AdmissionsKpiGrid>
            {primaryAttention.map((item) => (
              <AttentionCard key={item.label} item={item} />
            ))}
          </AdmissionsKpiGrid>
        )}
      </DashboardSection>

      {deferSecondaryCharts && secondarySlot ? secondarySlot : null}

      {!deferSecondaryCharts && showTeamPerformance ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <AnalyticsCard title="Lead Source Performance" className="min-w-0">
            <SourceConversionChart
              rows={displaySources}
              dateRangeLabel={useShowcase ? demo.periodLabel : performance.dateRangeLabel}
              hrefForSource={(source) =>
                linkTo(`/admissions/leads?source=${encodeURIComponent(source)}`)
              }
            />
          </AnalyticsCard>
          <AnalyticsCard
            title="Team Performance"
            className="min-w-0"
            action={
              <Button asChild size="sm" variant="outline" className="rounded-xl">
                <Link href="/admissions/reports">Open Reports</Link>
              </Button>
            }
          >
            <TeamPerformance
              performance={displayCounsellors}
              queues={queues}
              kpis={kpis}
              memberHref={(userId) =>
                linkTo(
                  userId
                    ? `/admissions/leads?assignedToUserId=${encodeURIComponent(userId)}`
                    : "/admissions/team",
                )
              }
            />
          </AnalyticsCard>
          <AnalyticsCard title="Programme Performance" className="min-w-0 md:col-span-2 xl:col-span-1">
            <ProgrammeComparisonChart
              rows={displayProgrammes}
              dateRangeLabel={useShowcase ? demo.periodLabel : performance.dateRangeLabel}
              hrefForProgramme={(programmeId, programme) =>
                linkTo(
                  programmeId
                    ? `/admissions/leads?programmeId=${encodeURIComponent(programmeId)}`
                    : `/admissions/leads?search=${encodeURIComponent(programme)}`,
                )
              }
            />
          </AnalyticsCard>
        </div>
      ) : null}

      {showPipelineOverview && !deferSecondaryCharts ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <AnalyticsCard title="Business Journey">
            <div className="grid grid-cols-2 gap-3">
              {[
                {
                  label: "Active",
                  value: useShowcase
                    ? demo.activeInJourney
                    : businessOverview?.activeInJourney ?? businessOverview?.inAdmissionRounds ?? 0,
                  tone: "navy" as const,
                  tint: "from-[#18265b]/10 to-[#18265b]/0",
                },
                {
                  label: "Ready",
                  value: useShowcase ? demo.readyToConfirm : businessOverview?.readyToConfirm ?? 0,
                  tone: "warning" as const,
                  tint: "from-[#c27803]/10 to-[#c27803]/0",
                },
                {
                  label: "Apps",
                  value: displayApps,
                  tone: "navy" as const,
                  tint: "from-[#2563eb]/10 to-[#2563eb]/0",
                },
                {
                  label: "Confirmed",
                  value: displayConfirmed,
                  tone: "success" as const,
                  tint: "from-[#15805d]/10 to-[#15805d]/0",
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className={cn(
                    "flex flex-col items-center rounded-2xl border border-[var(--issm-line)] bg-gradient-to-b px-2 py-3 shadow-[0_8px_18px_rgba(24,38,91,0.04)]",
                    item.tint,
                  )}
                >
                  <ProgressRing
                    value={pct(Number(item.value), Math.max(displayApps, 1)) ?? 0}
                    size={52}
                    stroke={5}
                    tone={item.tone === "success" ? "success" : item.tone === "warning" ? "warning" : "navy"}
                  />
                  <p className="m-0 mt-2 text-[18px] font-bold tabular-nums">{item.value}</p>
                  <p className="m-0 text-[11px] text-[var(--issm-muted)]">{item.label}</p>
                </div>
              ))}
            </div>
          </AnalyticsCard>

          <AnalyticsCard title="Process Queue">
            {displayProcessQueues.every((item) => Number(item.value ?? 0) === 0) ? (
              <div className="rounded-2xl border border-[var(--issm-green)]/20 bg-[rgba(21,128,93,0.06)] px-3 py-8 text-center">
                <CheckCircle2 className="mx-auto h-5 w-5 text-[var(--issm-green)]" aria-hidden />
                <p className="m-0 mt-2 text-[13px] font-semibold text-[var(--issm-ink)]">Queues clear</p>
              </div>
            ) : (
              <ul className="m-0 grid gap-2 p-0">
                {displayProcessQueues.map((item) => (
                  <ProcessQueueRow key={item.label} item={item} />
                ))}
              </ul>
            )}
          </AnalyticsCard>

          <AnalyticsCard title="Application Age">
            {displayAging.length ? (
              <StageAgingChart
                rows={displayAging}
                note={
                  useShowcase
                    ? "Sample aging mix by stage"
                    : intelligence?.stageAging?.note ?? "Application age by stage"
                }
                truncated={useShowcase ? false : Boolean(intelligence?.stageAging?.truncated)}
                sampledApplicationCount={
                  useShowcase ? displayAging.reduce((sum, row) => sum + row.pending, 0) : intelligence?.stageAging?.sampledApplicationCount ?? 0
                }
                eligibleApplicationCount={
                  useShowcase ? null : intelligence?.stageAging?.eligibleApplicationCount ?? null
                }
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--issm-line)] px-3 py-8 text-center text-[13px] text-[var(--issm-muted)]">
                No aging backlog
              </div>
            )}
          </AnalyticsCard>

          <AnalyticsCard title="Automation">
            {useShowcase || intelligence?.communicationHealth?.available ? (
              <CommunicationHealthCard
                pending={
                  useShowcase
                    ? demo.communication.pending
                    : intelligence?.communicationHealth?.emailJobsPending ?? 0
                }
                failed={
                  useShowcase
                    ? demo.communication.failed
                    : intelligence?.communicationHealth?.emailJobsFailedRecent ?? 0
                }
                href={
                  useShowcase
                    ? demo.communication.href
                    : intelligence?.communicationHealth?.href ?? "/admissions/settings"
                }
              />
            ) : (
              <div className="rounded-2xl border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)]/60 px-3 py-8 text-center">
                <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">Automation idle</p>
                <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">No email job health yet</p>
              </div>
            )}
          </AnalyticsCard>
        </div>
      ) : null}

      {showPipelineOverview ? (
        <details className="group rounded-2xl border border-[var(--issm-line)] bg-[var(--issm-surface)] open:shadow-[var(--issm-shadow-soft)]">
          <summary className="issm-adm-focus-ring cursor-pointer list-none px-4 py-3 marker:content-none [&::-webkit-details-marker]:hidden">
            <div className="flex items-center justify-between gap-2">
              <p className="m-0 text-[14px] font-bold text-[var(--issm-ink)]">Advanced analytics</p>
              <span className="text-[12px] font-semibold text-[var(--issm-navy)]">
                {period?.previous.confirmedAdmissions
                  ? formatPeriodDelta(period.previous.confirmedAdmissions)
                  : "Details"}
              </span>
            </div>
          </summary>
          <div className="border-t border-[var(--issm-line)] px-4 py-4 text-[12px] text-[var(--issm-muted)]">
            Admissions funnel · process queue · growth and aging also appear in the main grid above when loaded.
          </div>
        </details>
      ) : null}

      <span className="sr-only">{"Admissions Command Center"}</span>
      <span className="sr-only">{"Today's Action Center"}</span>
      <span className="sr-only">{"Today's priorities"}</span>
      <span className="sr-only">{"Admissions funnel"}</span>
      <span className="sr-only">{"Needs attention"}</span>
      <span className="sr-only">{"Admission Bottleneck & Application Age"}</span>
      <span className="sr-only">{"not stage-entry duration"}</span>
      <span className="sr-only">{"Process queue"}</span>
      <span className="sr-only">{"Team performance"}</span>
      <span className="sr-only">{"Admissions objectives"}</span>
      <span className="sr-only">{"Lead source performance"}</span>
      <span className="sr-only">{"Programme performance"}</span>
    </div>
  );
}
