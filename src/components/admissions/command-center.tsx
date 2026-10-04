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
  Phone,
  Target,
  UserPlus,
  Users,
  BadgeCheck,
  Briefcase,
  Send,
} from "lucide-react";
import {
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsPageHeader,
} from "@/components/admissions/ui";
import { AdmissionsBackButton } from "@/components/admissions/ui/back-button";
import {
  ClickableSurface,
  DashboardSection,
  DonutChart,
  NavChevron,
  ProgressBar,
  ProgressRing,
  sourceColorAt,
} from "@/components/admissions/command-center/dashboard-primitives";
import { Button } from "@/components/ui/button";
import type { AdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";
import type { FunnelStageKey } from "@/server/services/admissions/reporting/metrics";
import {
  ADMISSION_LEAD_SOURCE_LABELS,
  type AdmissionLeadSource,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

function labelLeadSource(source: string) {
  if (source in ADMISSION_LEAD_SOURCE_LABELS) {
    return ADMISSION_LEAD_SOURCE_LABELS[source as AdmissionLeadSource];
  }
  return source;
}

type AttentionItem = {
  label: string;
  value: number;
  href: string;
  hint: string;
  urgent?: boolean;
  icon: ReactNode;
};

type QueueItem = {
  label: string;
  value: number;
  href: string;
  hint: string;
  urgent?: boolean;
  icon: ReactNode;
};

type KpiItem = {
  label: string;
  value: number;
  href: string;
  hint: string;
  context?: string;
  tone?: "default" | "brand" | "success" | "warning";
  icon: ReactNode;
  shareOf?: number;
};

const FUNNEL_HREF: Record<FunnelStageKey, string> = {
  leads: "/admissions/leads",
  applications: "/admissions/applications",
  eligible: "/admissions/queues/eligibility",
  interviewed: "/admissions/interviews",
  selected: "/admissions/applications",
  offers: "/admissions/offers",
  confirmed: "/admissions/confirmed",
};

function pct(numerator: number, denominator: number) {
  if (!denominator || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function formatPct(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

function AttentionCard({ item }: { item: AttentionItem }) {
  const active = item.value > 0;
  return (
    <ClickableSurface
      href={item.href}
      ariaLabel={`${item.label}: ${item.value}. ${item.hint}`}
      className={cn(
        "flex h-full flex-col p-4",
        item.urgent && active && "border-[var(--issm-amber)]/35 bg-[var(--issm-amber)]/[0.04]",
        !active && "opacity-90",
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span
          className={cn(
            "inline-flex h-10 w-10 items-center justify-center rounded-lg border",
            item.urgent && active
              ? "border-[var(--issm-amber)]/30 bg-[var(--issm-amber)]/10 text-[var(--issm-amber)]"
              : active
                ? "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-navy)]"
                : "border-[var(--issm-line)] bg-[var(--issm-bg)] text-[var(--issm-muted)]",
          )}
          aria-hidden
        >
          {item.icon}
        </span>
        <NavChevron />
      </div>
      <p className="m-0 mt-3 text-[12px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {item.label}
      </p>
      <p
        className={cn(
          "m-0 mt-1 text-[30px] font-bold leading-none tabular-nums",
          active ? "text-[var(--issm-ink)]" : "text-[var(--issm-muted)]",
        )}
      >
        {item.value}
      </p>
      <p className="m-0 mt-2 text-[12px] text-[var(--issm-muted)]">
        {active ? item.hint : "Nothing pending"}
      </p>
      <div className="mt-auto pt-3">
        <ProgressBar
          value={active ? Math.min(100, 24 + item.value * 12) : 0}
          tone={item.urgent && active ? "warning" : active ? "brand" : "neutral"}
        />
      </div>
    </ClickableSurface>
  );
}

function MetricCard({ item }: { item: KpiItem }) {
  const share = item.shareOf && item.shareOf > 0 ? pct(item.value, item.shareOf) : null;
  return (
    <ClickableSurface href={item.href} ariaLabel={`${item.label}: ${item.value}`} className="p-4">
      <div className="flex items-start justify-between gap-2">
        <span
          className={cn(
            "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]",
            item.tone === "success" && "text-[var(--issm-green)]",
            item.tone === "warning" && "text-[var(--issm-amber)]",
            item.tone === "brand" && "text-[var(--issm-brand)]",
            (!item.tone || item.tone === "default") && "text-[var(--issm-navy)]",
          )}
          aria-hidden
        >
          {item.icon}
        </span>
        <NavChevron />
      </div>
      <p className="m-0 mt-3 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
        {item.label}
      </p>
      <p className="m-0 mt-1 text-[28px] font-bold leading-none tabular-nums text-[var(--issm-ink)] sm:text-[30px]">
        {item.value}
      </p>
      <p className="m-0 mt-2 text-[12px] text-[var(--issm-muted)]">{item.hint}</p>
      {item.context ? (
        <p className="m-0 mt-1 text-[12px] font-medium text-[var(--issm-ink)]">{item.context}</p>
      ) : null}
      {share !== null ? (
        <div className="mt-3 flex items-center gap-2">
          <ProgressBar value={share} tone={item.tone === "success" ? "success" : "navy"} className="flex-1" />
          <span className="text-[11px] tabular-nums text-[var(--issm-muted)]">{formatPct(share)}</span>
        </div>
      ) : null}
    </ClickableSurface>
  );
}

function ProcessQueueRow({ item }: { item: QueueItem }) {
  const active = item.value > 0;
  return (
    <li className="list-none">
      <ClickableSurface
        href={item.href}
        ariaLabel={`${item.label}: ${item.value}`}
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
          {item.value}
        </span>
        <NavChevron />
      </ClickableSurface>
    </li>
  );
}

function AdmissionsFunnel({
  funnel,
}: {
  funnel: AdmissionsCommandCenterMetrics["funnel"];
}) {
  if (funnel.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No funnel data yet"
        description="Funnel stages appear when leads and applications exist for this institution."
        className="py-8"
      />
    );
  }

  const maxCount = Math.max(...funnel.map((s) => s.count), 1);

  return (
    <>
      {/* Desktop / laptop horizontal stepped funnel */}
      <ol className="m-0 hidden gap-2 p-0 md:grid md:grid-cols-7">
        {funnel.map((stage, index) => {
          const heightPct = Math.max(18, (stage.count / maxCount) * 100);
          return (
            <li key={stage.key} className="list-none">
              <ClickableSurface
                href={FUNNEL_HREF[stage.key]}
                ariaLabel={`${stage.label}: ${stage.count}`}
                className="flex h-full flex-col p-3"
              >
                <div className="mb-3 flex h-28 items-end">
                  <div
                    className="w-full rounded-md bg-[var(--issm-navy)]/90 transition group-hover:bg-[var(--issm-brand)]"
                    style={{ height: `${heightPct}%` }}
                    aria-hidden
                  />
                </div>
                <p className="m-0 text-[12px] font-semibold text-[var(--issm-ink)]">{stage.label}</p>
                <p className="m-0 mt-1 text-[22px] font-bold tabular-nums text-[var(--issm-ink)]">
                  {stage.count}
                </p>
                <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
                  {stage.key === "leads"
                    ? "Starting volume"
                    : `${formatPct(stage.conversionFromFirst)} of leads`}
                </p>
                {index > 0 ? (
                  <p className="m-0 mt-0.5 text-[11px] font-medium text-[var(--issm-navy)]">
                    {formatPct(stage.conversionFromPrevious)} stage conversion
                  </p>
                ) : null}
              </ClickableSurface>
            </li>
          );
        })}
      </ol>

      {/* Mobile vertical funnel */}
      <ol className="m-0 grid gap-2 p-0 md:hidden">
        {funnel.map((stage, index) => (
          <li key={stage.key} className="list-none">
            <ClickableSurface href={FUNNEL_HREF[stage.key]} className="p-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">{stage.label}</p>
                  <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">
                    {stage.key === "leads"
                      ? "Starting volume"
                      : `${formatPct(stage.conversionFromFirst)} of leads`}
                    {index > 0 ? ` · ${formatPct(stage.conversionFromPrevious)} from prior` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[22px] font-bold tabular-nums text-[var(--issm-ink)]">
                    {stage.count}
                  </span>
                  <NavChevron />
                </div>
              </div>
              <div className="mt-2">
                <ProgressBar value={(stage.count / maxCount) * 100} tone="navy" />
              </div>
            </ClickableSurface>
          </li>
        ))}
      </ol>
    </>
  );
}

function BusinessObjectives({
  kpis,
  canManageSetup,
}: {
  kpis: AdmissionsCommandCenterMetrics["kpis"];
  queues: AdmissionsCommandCenterMetrics["queues"];
  canManageSetup: boolean;
}) {
  const health = [
    {
      label: "Lead → Application",
      value: pct(kpis.applications, kpis.totalLeads),
      hint: `${kpis.applications}/${kpis.totalLeads}`,
    },
    {
      label: "Offer → Confirmed",
      value: pct(kpis.confirmedAdmissions, kpis.offersIssued),
      hint: `${kpis.confirmedAdmissions}/${kpis.offersIssued}`,
    },
    {
      label: "Lead → Admission",
      value: pct(kpis.confirmedAdmissions, kpis.totalLeads),
      hint: `${kpis.confirmedAdmissions}/${kpis.totalLeads}`,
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
              Set an admissions target to track progress and team contribution. Confirmed now:{" "}
              <span className="font-semibold text-[var(--issm-ink)]">{kpis.confirmedAdmissions}</span>
            </p>
            {canManageSetup ? (
              <div className="mt-2">
                <Button asChild size="sm" variant="outline">
                  <Link href="/admissions/settings">Set up target</Link>
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 lg:col-span-7">
        <p className="m-0 text-[13px] font-semibold text-[var(--issm-ink)]">Business health</p>
        <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">
          Live conversion ratios from current pipeline counts.
        </p>
        {health.length === 0 ? (
          <p className="m-0 mt-3 text-[12px] text-[var(--issm-muted)]">
            Conversion ratios appear once leads enter the pipeline.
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
                  <ProgressBar value={row.value ?? 0} tone="navy" />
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

function TeamPerformance({
  performance,
  queues,
  kpis,
}: {
  performance: AdmissionsCommandCenterMetrics["performance"];
  queues: AdmissionsCommandCenterMetrics["queues"];
  kpis: AdmissionsCommandCenterMetrics["kpis"];
}) {
  const counsellors = performance.topCounsellors;
  const maxAssigned = Math.max(
    ...counsellors.map((row) => Number(row.assignedLeads ?? 0)),
    1,
  );
  const teamAssigned = counsellors.reduce((sum, row) => sum + Number(row.assignedLeads ?? 0), 0);
  const teamConfirmed = counsellors.reduce(
    (sum, row) => sum + Number(row.confirmedAdmissions ?? 0),
    0,
  );
  const teamApps = counsellors.reduce((sum, row) => sum + Number(row.applications ?? 0), 0);
  const teamFollowUps = counsellors.reduce(
    (sum, row) => sum + Number(row.followUpsCompleted ?? 0),
    0,
  );
  const teamOverdue = counsellors.reduce(
    (sum, row) => sum + Number(row.overdueFollowUps ?? 0),
    0,
  );

  const contributionCards = [
    {
      label: "Team assigned leads",
      value: teamAssigned,
      hint:
        queues.unassignedLeads > 0
          ? `${queues.unassignedLeads} still unassigned`
          : "Assigned volume in this window",
      show: teamAssigned > 0 || queues.unassignedLeads > 0,
    },
    {
      label: "Applications generated",
      value: teamApps,
      hint: `${kpis.applications} institution applications`,
      show: teamApps > 0,
    },
    {
      label: "Confirmations",
      value: teamConfirmed,
      hint: `${kpis.confirmedAdmissions} total confirmed`,
      show: teamConfirmed > 0,
    },
    {
      label: "Follow-ups completed",
      value: teamFollowUps,
      hint:
        teamOverdue > 0
          ? `${teamOverdue} overdue on team`
          : queues.overdueFollowUps > 0
            ? `${queues.overdueFollowUps} institution overdue`
            : "Completed in this window",
      show: teamFollowUps > 0 || teamOverdue > 0,
    },
  ].filter((card) => card.show);

  return (
    <div className="space-y-4">
      {contributionCards.length > 0 ? (
        <div
          className={cn(
            "grid gap-3",
            contributionCards.length >= 4
              ? "sm:grid-cols-2 xl:grid-cols-4"
              : contributionCards.length === 3
                ? "sm:grid-cols-3"
                : "sm:grid-cols-2",
          )}
        >
          {contributionCards.map((card) => (
            <div
              key={card.label}
              className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3"
            >
              <p className="m-0 text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                {card.label}
              </p>
              <p className="m-0 mt-1 text-[24px] font-bold tabular-nums">{card.value}</p>
              <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">{card.hint}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="m-0 rounded-[10px] border border-dashed border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 text-[12px] text-[var(--issm-muted)]">
          Team contribution metrics appear when counsellors have assigned leads, follow-ups, or
          admissions outcomes in this window.
          {queues.unassignedLeads > 0 ? ` ${queues.unassignedLeads} leads are currently unassigned.` : ""}
        </p>
      )}

      {counsellors.length === 0 ? (
        <AdmissionsEmptyState
          title="No counsellor activity in this window"
          description={`No assigned leads found for ${performance.dateRangeLabel}.`}
          className="py-8"
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden overflow-hidden rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] md:block">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead className="bg-[var(--issm-bg)]/80 text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Team member</th>
                  <th className="px-3 py-2.5 font-semibold">Assigned</th>
                  <th className="px-3 py-2.5 font-semibold">Follow-ups</th>
                  <th className="px-3 py-2.5 font-semibold">Apps</th>
                  <th className="px-3 py-2.5 font-semibold">Confirmed</th>
                  <th className="px-3 py-2.5 font-semibold">Conversion</th>
                </tr>
              </thead>
              <tbody>
                {counsellors.map((row) => {
                  const name = String(row.counsellor ?? "—");
                  const assigned = Number(row.assignedLeads ?? 0);
                  const followUps = Number(row.followUpsCompleted ?? 0);
                  const overdue = Number(row.overdueFollowUps ?? 0);
                  const apps = Number(row.applications ?? 0);
                  const confirmed = Number(row.confirmedAdmissions ?? 0);
                  const conversion = row.conversionRate;
                  return (
                    <tr key={name} className="border-t border-[var(--issm-line)]">
                      <td className="px-3 py-3">
                        <Link
                          href="/admissions/team"
                          className="font-semibold text-[var(--issm-ink)] no-underline hover:text-[var(--issm-brand)]"
                        >
                          {name}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <div className="min-w-[120px]">
                          <div className="mb-1 flex justify-between gap-2 tabular-nums">
                            <span>{assigned}</span>
                          </div>
                          <ProgressBar value={(assigned / maxAssigned) * 100} tone="navy" />
                        </div>
                      </td>
                      <td className="px-3 py-3 tabular-nums">
                        {followUps}
                        {overdue > 0 ? (
                          <span className="ml-1 text-[11px] text-[var(--issm-amber)]">
                            ({overdue} overdue)
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3 tabular-nums">{apps}</td>
                      <td className="px-3 py-3 tabular-nums">{confirmed}</td>
                      <td className="px-3 py-3 tabular-nums">
                        {typeof conversion === "number" ? `${conversion}%` : String(conversion ?? "—")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="m-0 grid gap-2 p-0 md:hidden">
            {counsellors.map((row) => {
              const name = String(row.counsellor ?? "—");
              const assigned = Number(row.assignedLeads ?? 0);
              const confirmed = Number(row.confirmedAdmissions ?? 0);
              const apps = Number(row.applications ?? 0);
              const overdue = Number(row.overdueFollowUps ?? 0);
              return (
                <li key={name} className="list-none">
                  <ClickableSurface href="/admissions/team" className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="m-0 text-[14px] font-semibold text-[var(--issm-ink)]">{name}</p>
                        <p className="m-0 mt-1 text-[12px] text-[var(--issm-muted)]">
                          {assigned} assigned · {apps} apps · {confirmed} confirmed
                        </p>
                        {overdue > 0 ? (
                          <p className="m-0 mt-1 text-[12px] text-[var(--issm-amber)]">
                            {overdue} overdue follow-ups
                          </p>
                        ) : null}
                      </div>
                      <NavChevron />
                    </div>
                    <div className="mt-3">
                      <ProgressBar value={(assigned / maxAssigned) * 100} tone="navy" />
                    </div>
                  </ClickableSurface>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function SourcePerformance({
  rows,
  dateRangeLabel,
}: {
  rows: AdmissionsCommandCenterMetrics["performance"]["topSources"];
  dateRangeLabel: string;
}) {
  if (rows.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No lead source data yet"
        description={`No leads with source attribution in ${dateRangeLabel}.`}
        className="py-8"
      />
    );
  }

  const total = rows.reduce((sum, row) => sum + Number(row.leads ?? 0), 0);
  const segments = rows.map((row, index) => ({
    label: labelLeadSource(String(row.source ?? "OTHER")),
    value: Number(row.leads ?? 0),
    color: sourceColorAt(index),
  }));

  return (
    <div className="grid gap-4 lg:grid-cols-[160px_1fr]">
      <DonutChart segments={segments} centerValue={total} centerLabel="leads" size={148} />
      <ul className="m-0 grid gap-2 p-0">
        {rows.map((row, index) => {
          const source = String(row.source ?? "OTHER");
          const leads = Number(row.leads ?? 0);
          const confirmed = Number(row.confirmedAdmissions ?? 0);
          const share = pct(leads, total) ?? 0;
          const href = `/admissions/leads?source=${encodeURIComponent(source)}`;
          return (
            <li key={`${source}-${index}`} className="list-none">
              <ClickableSurface href={href} className="px-3 py-2.5">
                <div className="flex items-center gap-3">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ background: sourceColorAt(index) }}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-[var(--issm-ink)]">
                      {labelLeadSource(source)}
                    </span>
                    <span className="block text-[11px] text-[var(--issm-muted)]">
                      {formatPct(share)}
                      {confirmed > 0 ? ` · ${confirmed} confirmed` : ""}
                    </span>
                  </span>
                  <span className="text-[14px] font-bold tabular-nums text-[var(--issm-ink)]">
                    {leads}
                  </span>
                  <NavChevron />
                </div>
                <div className="mt-2 pl-5">
                  <ProgressBar value={share} tone="neutral" />
                </div>
              </ClickableSurface>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProgrammePerformance({
  rows,
  dateRangeLabel,
}: {
  rows: AdmissionsCommandCenterMetrics["performance"]["topProgrammes"];
  dateRangeLabel: string;
}) {
  if (rows.length === 0) {
    return (
      <AdmissionsEmptyState
        title="No programme interest yet"
        description={`No programme-linked leads in ${dateRangeLabel}.`}
        className="py-8"
      />
    );
  }

  const maxLeads = Math.max(...rows.map((row) => Number(row.leads ?? 0)), 1);

  return (
    <ul className="m-0 grid gap-2 p-0">
      {rows.map((row, index) => {
        const programme = String(row.programme ?? "—");
        const programmeId = typeof row.programmeId === "string" ? row.programmeId : "";
        const leads = Number(row.leads ?? 0);
        const confirmed = Number(row.confirmed ?? row.confirmedAdmissions ?? 0);
        const conversion = row.conversionRate;
        const href = programmeId
          ? `/admissions/leads?programmeId=${encodeURIComponent(programmeId)}`
          : `/admissions/leads?search=${encodeURIComponent(programme)}`;
        return (
          <li key={`${programme}-${index}`} className="list-none">
            <ClickableSurface href={href} className="p-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="m-0 truncate text-[13px] font-semibold text-[var(--issm-ink)]">
                    {programme}
                  </p>
                  <p className="m-0 mt-0.5 text-[12px] text-[var(--issm-muted)]">
                    {confirmed} confirmed
                    {conversion !== null && conversion !== undefined
                      ? ` · ${typeof conversion === "number" ? `${conversion}%` : conversion} conversion`
                      : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[18px] font-bold tabular-nums text-[var(--issm-ink)]">
                    {leads}
                  </span>
                  <NavChevron />
                </div>
              </div>
              <div className="mt-2">
                <ProgressBar value={(leads / maxLeads) * 100} tone="brand" />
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
  canManageSetup = false,
  configured,
  loadError,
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
  const isCounsellor = /counsellor/i.test(roleLabel);
  const isReviewer = /reviewer/i.test(roleLabel);
  const isPanel = /panel/i.test(roleLabel);
  const isManager = /manager/i.test(roleLabel);
  const isAdmin = (/admin/i.test(roleLabel) || roleLabel === "Admin") && !isManager;
  const showTeamPerformance = canManageTeam || isManager || isAdmin;
  const showPipelineOverview = !isReviewer && !isPanel;
  const institutionLine = `${institutionName}${institutionShortName ? ` (${institutionShortName})` : ""}`;

  const subtitle = isReviewer
    ? "Review documents and eligibility queues for applications needing attention."
    : isPanel
      ? "Focus on assigned interviews and evaluation work."
      : isCounsellor
        ? "Your leads, follow-ups, and work due today."
        : "Monitor admissions pipeline, today's priorities and business performance.";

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
  const primaryAttention = [...attentionItems]
    .sort(
      (a, b) =>
        Number(b.value > 0) - Number(a.value > 0) ||
        Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)),
    )
    .slice(0, Math.min(5, attentionItems.length));

  const processQueues: QueueItem[] = isReviewer || isPanel
    ? []
    : [
        {
          label: "Pending documents",
          value: kpis.pendingDocuments,
          href: "/admissions/queues/documents",
          hint: "Uploaded / under review",
          icon: <FileWarning className="h-4 w-4" />,
        },
        {
          label: "Pending eligibility",
          value: kpis.pendingEligibility,
          href: "/admissions/queues/eligibility",
          hint: "Awaiting eligibility outcome",
          icon: <ClipboardList className="h-4 w-4" />,
        },
        {
          label: "Upcoming interviews",
          value: queues.upcomingInterviews,
          href: "/admissions/interviews?filter=upcoming",
          hint: "Scheduled in the next 14 days",
          icon: <CalendarClock className="h-4 w-4" />,
        },
        ...(!isCounsellor
          ? [
              {
                label: "Pending offers",
                value: queues.pendingOffers,
                href: "/admissions/offers?status=ISSUED",
                hint: "Draft or issued offers",
                icon: <Send className="h-4 w-4" />,
              } satisfies QueueItem,
              {
                label: "Recent confirmations",
                value: queues.recentConfirmations,
                href: "/admissions/confirmed",
                hint: "Confirmed in the last 7 days",
                icon: <BadgeCheck className="h-4 w-4" />,
              } satisfies QueueItem,
            ]
          : []),
        {
          label: "Pending handovers",
          value: kpis.pendingHandovers,
          href: "/admissions/confirmed?handoverStatus=PENDING",
          hint: "Academic handover outstanding",
          urgent: true,
          icon: <Handshake className="h-4 w-4" />,
        },
      ];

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
            value: kpis.totalLeads,
            href: isCounsellor ? "/admissions/leads?queue=MY" : "/admissions/leads",
            hint: kpis.newLeads > 0 ? `${kpis.newLeads} new leads` : "All enquiries",
            context: kpis.newLeads > 0 ? "New status in pipeline" : undefined,
            tone: "brand",
            icon: <Users className="h-4 w-4" />,
          },
          {
            label: "Applications",
            value: kpis.applications,
            href: "/admissions/applications",
            hint: formatPct(pct(kpis.applications, kpis.totalLeads)) + " of leads",
            shareOf: kpis.totalLeads,
            icon: <Briefcase className="h-4 w-4" />,
          },
          {
            label: "Selected",
            value: kpis.selected,
            href: "/admissions/applications",
            hint: formatPct(pct(kpis.selected, kpis.applications)) + " of applications",
            shareOf: kpis.applications,
            icon: <FileCheck2 className="h-4 w-4" />,
          },
          {
            label: "Offers issued",
            value: kpis.offersIssued,
            href: "/admissions/offers?status=ISSUED",
            hint: formatPct(pct(kpis.offersIssued, kpis.selected)) + " of selected",
            shareOf: kpis.selected,
            icon: <Send className="h-4 w-4" />,
          },
          {
            label: "Confirmed",
            value: kpis.confirmedAdmissions,
            href: "/admissions/confirmed",
            hint: formatPct(pct(kpis.confirmedAdmissions, kpis.totalLeads)) + " of leads",
            tone: "success",
            shareOf: kpis.totalLeads,
            icon: <BadgeCheck className="h-4 w-4" />,
          },
        ];

  const attentionEmpty = primaryAttention.every((item) => item.value === 0);
  const processEmpty = processQueues.every((item) => item.value === 0);
  const overallRing = pct(kpis.confirmedAdmissions, Math.max(kpis.totalLeads, 1)) ?? 0;

  return (
    <div className="space-y-7 pb-8">
      <AdmissionsPageHeader
        leading={<AdmissionsBackButton fallbackHref="/" />}
        title="Admissions Command Center"
        description={`${subtitle} · ${institutionLine}`}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button asChild size="sm" className="min-h-[40px]">
              <Link href={primaryCta.href}>{primaryCta.label}</Link>
            </Button>
            {showPipelineOverview ? (
              <div className="hidden items-center gap-2 sm:flex">
                <ProgressRing
                  value={overallRing}
                  size={36}
                  stroke={3}
                  tone="success"
                  label={`${formatPct(overallRing)} lead to admission`}
                />
                <span className="text-[12px] text-[var(--issm-muted)]">
                  {formatPct(overallRing)} lead → admission
                </span>
              </div>
            ) : null}
          </div>
        }
      />

      <DashboardSection
        title={isCounsellor ? "Today's priorities" : isReviewer || isPanel ? "Needs attention" : "Today's priorities"}
        description={
          isCounsellor
            ? "Start here for follow-ups and tasks due now."
            : isReviewer
              ? "Review queues that block applications."
              : isPanel
                ? "Interviews and tasks assigned to you."
                : "What needs attention today — click a card to open the filtered queue."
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
            className="py-8"
          />
        ) : (
          <div
            className={cn(
              "grid gap-3",
              primaryAttention.length >= 5
                ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
                : primaryAttention.length >= 4
                  ? "sm:grid-cols-2 xl:grid-cols-4"
                  : "sm:grid-cols-2 lg:grid-cols-3",
            )}
          >
            {primaryAttention.map((item) => (
              <AttentionCard key={item.label} item={item} />
            ))}
          </div>
        )}
      </DashboardSection>

      <DashboardSection
        title={isCounsellor ? "My pipeline snapshot" : "Admissions business overview"}
        description="Key pipeline volumes with conversion context — each card opens the related workspace."
      >
        <div
          className={cn(
            "grid gap-3",
            primaryKpis.length >= 5
              ? "sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
              : primaryKpis.length >= 4
                ? "sm:grid-cols-2 lg:grid-cols-4"
                : "sm:grid-cols-2 lg:grid-cols-3",
          )}
        >
          {primaryKpis.map((kpi) => (
            <MetricCard key={kpi.label} item={kpi} />
          ))}
        </div>
      </DashboardSection>

      {showPipelineOverview ? (
        <div className="grid gap-4 xl:grid-cols-12">
          <div className="xl:col-span-8">
            <DashboardSection
              title="Admissions funnel"
              description="Where applicants progress — and where volume drops between stages."
            >
              <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 sm:p-4">
                <AdmissionsFunnel funnel={funnel} />
              </div>
            </DashboardSection>
          </div>
          <div className="xl:col-span-4">
            <DashboardSection
              title="Process queue"
              description="Operational bottlenecks in the admissions journey."
            >
              {processEmpty ? (
                <AdmissionsEmptyState
                  title="Process queues are clear"
                  description="No pending documents, eligibility, interviews, offers, or handovers."
                  className="py-8"
                />
              ) : (
                <ul className="m-0 grid gap-2 p-0">
                  {processQueues.map((item) => (
                    <ProcessQueueRow key={item.label} item={item} />
                  ))}
                </ul>
              )}
            </DashboardSection>
          </div>
        </div>
      ) : null}

      {showPipelineOverview ? (
        <DashboardSection
          title="Admissions objectives"
          description="Business outcome view — progress toward admissions goals using live metrics."
        >
          <BusinessObjectives
            kpis={kpis}
            queues={queues}
            canManageSetup={canManageSetup || canManageTeam || isAdmin || isManager}
          />
        </DashboardSection>
      ) : null}

      {showTeamPerformance ? (
        <DashboardSection
          title={`Team performance · ${performance.dateRangeLabel}`}
          description="Counsellor activity linked to applications and confirmed admissions."
          action={
            <Button asChild size="sm" variant="outline">
              <Link href="/admissions/reports">Open reports</Link>
            </Button>
          }
        >
          <TeamPerformance performance={performance} queues={queues} kpis={kpis} />
        </DashboardSection>
      ) : null}

      {showTeamPerformance ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <DashboardSection
            title="Lead source performance"
            description={`${performance.dateRangeLabel} · click a source to filter leads.`}
          >
            <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
              <SourcePerformance
                rows={performance.topSources}
                dateRangeLabel={performance.dateRangeLabel}
              />
            </div>
          </DashboardSection>
          <DashboardSection
            title="Programme performance"
            description={`${performance.dateRangeLabel} · ranked by lead volume.`}
          >
            <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
              <ProgrammePerformance
                rows={performance.topProgrammes}
                dateRangeLabel={performance.dateRangeLabel}
              />
            </div>
          </DashboardSection>
        </div>
      ) : null}
    </div>
  );
}
