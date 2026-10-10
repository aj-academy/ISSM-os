"use client";

import Link from "next/link";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { PlacementDriveStatusBadge } from "@/components/placement/placement-status-badge";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DRIVES,
  PLACEMENTS_OFFERS,
  PLACEMENTS_STUDENTS,
} from "@/lib/placement/paths";
import type { PlacementReportRate } from "@/lib/placement/reports-types";
import type {
  PlacementStaffDashboard,
  PlacementStaffSummary,
} from "@/server/services/placement/dashboard-summary";
import { cn } from "@/lib/utils";

const PALETTE = {
  red: "#E31E24",
  blue: "#173B67",
  navy: "#102A43",
  white: "#FFFFFF",
  page: "#F6F8FB",
  blueSoft: "#EAF2F8",
  redSoft: "#FDEBEC",
  border: "#E5E7EB",
  muted: "#64748B",
} as const;

const paletteStyle = {
  "--staff-red": PALETTE.red,
  "--staff-blue": PALETTE.blue,
  "--staff-navy": PALETTE.navy,
  "--staff-white": PALETTE.white,
  "--staff-page": PALETTE.page,
  "--staff-blue-soft": PALETTE.blueSoft,
  "--staff-red-soft": PALETTE.redSoft,
  "--staff-border": PALETTE.border,
  "--staff-muted": PALETTE.muted,
} as CSSProperties;

const COMPANY_VISIBLE = 8;

function formatRate(rate: PlacementReportRate) {
  if (rate === null) return "N/A";
  return `${rate}%`;
}

function formatShortDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function Surface({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[16px] border border-[var(--staff-border)] bg-[var(--staff-white)] px-4 py-4 shadow-[0_4px_16px_rgba(16,42,67,0.04)] sm:px-5",
        className,
      )}
    >
      {children}
    </section>
  );
}

function SectionTitle({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-[var(--staff-blue)]">{title}</h3>
        {description ? (
          <p className="mt-0.5 text-xs text-[var(--staff-muted)]">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

function MetricCard({
  label,
  value,
  href,
  emphasize = false,
}: {
  label: string;
  value: number;
  href: string;
  emphasize?: boolean;
}) {
  return (
    <Link
      href={href}
      className={cn(
        "block rounded-[14px] border px-3.5 py-3 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]",
        emphasize
          ? "border-[var(--staff-red)]/20 bg-[var(--staff-red-soft)] hover:border-[var(--staff-red)]"
          : "border-[var(--staff-border)] bg-[var(--staff-white)] hover:border-[var(--staff-blue)]",
      )}
    >
      <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--staff-muted)]">
        {label}
      </p>
      <p
        className={cn(
          "mt-1.5 text-2xl font-semibold tabular-nums",
          emphasize ? "text-[var(--staff-red)]" : "text-[var(--staff-blue)]",
        )}
      >
        {value}
      </p>
    </Link>
  );
}

function FunnelStage({
  label,
  value,
  max,
  href,
  hint,
}: {
  label: string;
  value: number;
  max: number;
  href: string;
  hint?: string;
}) {
  const width = max > 0 ? Math.max(6, Math.round((value / max) * 100)) : 6;
  return (
    <li>
      <Link
        href={href}
        className="block rounded-md px-1 py-1.5 transition hover:bg-[var(--staff-page)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--staff-navy)]">{label}</p>
            {hint ? <p className="text-[11px] text-[var(--staff-muted)]">{hint}</p> : null}
          </div>
          <p className="shrink-0 text-base font-semibold tabular-nums text-[var(--staff-blue)]">
            {value}
          </p>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--staff-page)]">
          <div
            className="h-full rounded-full bg-[var(--staff-blue)]"
            style={{ width: `${width}%` }}
          />
        </div>
      </Link>
    </li>
  );
}

export function PlacementStaffSummaryCards({
  dashboard,
  summary: summaryProp,
  variant: _variant,
}: {
  dashboard?: PlacementStaffDashboard;
  /** @deprecated Prefer `dashboard`; kept for older call sites/tests. */
  summary?: PlacementStaffSummary;
  variant: "head" | "coordinator";
}) {
  const summary = dashboard?.summary ?? summaryProp ?? {
    companyTotal: 0,
    companyActive: 0,
    drivesTotal: 0,
    drivesOpen: 0,
    drivesInProgress: 0,
    drivesRegistrationClosed: 0,
    drivesDraft: 0,
    drivesCompleted: 0,
    drivesCancelled: 0,
    eligibleParticipation: 0,
    registeredParticipation: 0,
    presentParticipation: 0,
    finalSelectedParticipation: 0,
    notCleared: 0,
    pendingResults: 0,
    offersIssued: 0,
    offerLettersReceived: 0,
    acceptedOffers: 0,
    awaitingJoining: 0,
    joined: 0,
    notJoined: 0,
    uniqueStudentsWithAcceptedOffers: 0,
    uniqueStudentsJoined: 0,
    rates: {
      offerAcceptanceRate: null,
      joiningConversionRate: null,
      uniqueStudentJoiningRate: null,
      registrationParticipationRate: null,
      attendanceParticipationRate: null,
      finalSelectionConversionRate: null,
    },
  };

  const activeHiring = dashboard?.activeHiring ?? [];
  const upcoming = dashboard?.upcoming ?? [];
  const needsAttention = dashboard?.needsAttention ?? [];

  const [companyQuery, setCompanyQuery] = useState("");
  const [companyFilter, setCompanyFilter] = useState<"ACTIVE" | "ALL">("ACTIVE");

  const filteredCompanies = useMemo(() => {
    const rows = dashboard?.companies ?? [];
    const q = companyQuery.trim().toLowerCase();
    return rows.filter((row) => {
      if (companyFilter === "ACTIVE" && row.companyStatus !== "ACTIVE") return false;
      if (!q) return true;
      return row.companyName.toLowerCase().includes(q);
    });
  }, [dashboard?.companies, companyFilter, companyQuery]);

  const visibleCompanies = filteredCompanies.slice(0, COMPANY_VISIBLE);

  const pipeline = [
    {
      label: "Candidates",
      value: summary.eligibleParticipation,
      href: PLACEMENTS_STUDENTS,
      hint: "Eligible students in drives",
    },
    {
      label: "Participating",
      value: summary.registeredParticipation,
      href: PLACEMENTS_STUDENTS,
      hint: "Registered students in drives",
    },
    {
      label: "Present",
      value: summary.presentParticipation,
      href: PLACEMENTS_STUDENTS,
      hint: "Attendance marked present",
    },
    {
      label: "Final Cleared",
      value: summary.finalSelectedParticipation,
      href: PLACEMENTS_DRIVES,
      hint: "Positive final result (SELECTED)",
    },
    {
      label: "Offers issued",
      value: summary.offersIssued,
      href: PLACEMENTS_OFFERS,
      hint: "Issued offers",
    },
    {
      label: "Accepted",
      value: summary.acceptedOffers,
      href: PLACEMENTS_OFFERS,
      hint: "Offer rows",
    },
    {
      label: "Joined",
      value: summary.joined,
      href: PLACEMENTS_OFFERS,
      hint: "Joining rows",
    },
  ];
  const pipelineMax = Math.max(1, ...pipeline.map((item) => item.value));

  const lifecycle = [
    { label: "Draft", value: summary.drivesDraft, href: `${PLACEMENTS_DRIVES}?status=DRAFT` },
    { label: "Open", value: summary.drivesOpen, href: `${PLACEMENTS_DRIVES}?status=OPEN` },
    {
      label: "Registration closed",
      value: summary.drivesRegistrationClosed,
      href: `${PLACEMENTS_DRIVES}?status=REGISTRATION_CLOSED`,
    },
    {
      label: "In progress",
      value: summary.drivesInProgress,
      href: `${PLACEMENTS_DRIVES}?status=IN_PROGRESS`,
    },
    {
      label: "Completed",
      value: summary.drivesCompleted,
      href: `${PLACEMENTS_DRIVES}?status=COMPLETED`,
    },
    {
      label: "Cancelled",
      value: summary.drivesCancelled,
      href: `${PLACEMENTS_DRIVES}?status=CANCELLED`,
    },
  ];
  const lifecycleMax = Math.max(1, ...lifecycle.map((item) => item.value));

  const rates = [
    { label: "Registration participation", value: summary.rates.registrationParticipationRate },
    { label: "Attendance participation", value: summary.rates.attendanceParticipationRate },
    { label: "Final selection conversion", value: summary.rates.finalSelectionConversionRate },
    { label: "Offer acceptance", value: summary.rates.offerAcceptanceRate },
    { label: "Joining conversion", value: summary.rates.joiningConversionRate },
  ];

  return (
    <div className="space-y-4 text-[var(--staff-navy)]" style={paletteStyle}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-[var(--staff-blue)]">Placement Dashboard</h2>
          <p className="mt-0.5 text-xs text-[var(--staff-muted)]">
            Monitor recruitment outcomes, offers, joining, and placements.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={
              summary.drivesOpen > 0
                ? `${PLACEMENTS_DRIVES}?status=OPEN`
                : summary.drivesInProgress > 0
                  ? `${PLACEMENTS_DRIVES}?status=IN_PROGRESS`
                  : PLACEMENTS_DRIVES
            }
            className="inline-flex h-9 items-center rounded-full bg-[var(--staff-red)] px-4 text-xs font-semibold text-[var(--staff-white)] transition hover:opacity-95"
          >
            View drives
          </Link>
          <Link
            href={`${PLACEMENTS_COMPANIES}?status=ALL`}
            className="inline-flex h-9 items-center rounded-full border border-[var(--staff-border)] bg-[var(--staff-white)] px-4 text-xs font-semibold text-[var(--staff-navy)] transition hover:border-[var(--staff-blue)]"
          >
            View companies
          </Link>
          <Link
            href={`${PLACEMENTS_DRIVES}?status=IN_PROGRESS`}
            className="inline-flex h-9 items-center rounded-full border border-[var(--staff-border)] bg-[var(--staff-page)] px-4 text-xs font-semibold text-[var(--staff-navy)] transition hover:border-[var(--staff-blue)]"
          >
            View active drives
          </Link>
        </div>
      </div>

      {summary.loadError ? (
        <p className="text-sm text-[var(--staff-red)]" role="alert">
          {summary.loadError}
        </p>
      ) : null}

      {/* Top 8 summary cards — 4 per row desktop, 2 tablet, 2 mobile */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard
          label="Total Participating"
          value={summary.registeredParticipation}
          href={PLACEMENTS_STUDENTS}
        />
        <MetricCard
          label="Cleared Students"
          value={summary.finalSelectedParticipation}
          href={PLACEMENTS_DRIVES}
          emphasize={summary.finalSelectedParticipation > 0}
        />
        <MetricCard
          label="Not Cleared"
          value={summary.notCleared}
          href={PLACEMENTS_DRIVES}
        />
        <MetricCard
          label="Pending Results"
          value={summary.pendingResults}
          href={PLACEMENTS_DRIVES}
        />
        <MetricCard
          label="Offer Letters Received"
          value={summary.offerLettersReceived}
          href={PLACEMENTS_OFFERS}
        />
        <MetricCard
          label="Offers Accepted"
          value={summary.acceptedOffers}
          href={PLACEMENTS_OFFERS}
          emphasize={summary.acceptedOffers > 0}
        />
        <MetricCard
          label="Awaiting Joining"
          value={summary.awaitingJoining}
          href={PLACEMENTS_OFFERS}
        />
        <MetricCard
          label="Students Joined"
          value={summary.joined}
          href={PLACEMENTS_OFFERS}
          emphasize={summary.joined > 0}
        />
      </div>

      <Surface>
        <SectionTitle
          title="Company Overview"
          description="Live company records with drive and pipeline counts."
          action={
            <Link
              href={`${PLACEMENTS_COMPANIES}?status=${companyFilter}`}
              className="text-xs font-semibold text-[var(--staff-red)]"
            >
              View All Companies
            </Link>
          }
        />
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <label className="sr-only" htmlFor="dashboard-company-search">
            Search Companies
          </label>
          <input
            id="dashboard-company-search"
            value={companyQuery}
            onChange={(event) => setCompanyQuery(event.target.value)}
            placeholder="Search Companies"
            className="h-9 w-full rounded-[10px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-3 text-sm text-[var(--staff-navy)] outline-none focus:border-[var(--staff-blue)] sm:max-w-xs"
          />
          <div className="inline-flex rounded-[10px] border border-[var(--staff-border)] p-0.5">
            <button
              type="button"
              onClick={() => setCompanyFilter("ACTIVE")}
              className={cn(
                "h-8 rounded-[8px] px-3 text-xs font-semibold",
                companyFilter === "ACTIVE"
                  ? "bg-[var(--staff-blue)] text-[var(--staff-white)]"
                  : "text-[var(--staff-muted)]",
              )}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => setCompanyFilter("ALL")}
              className={cn(
                "h-8 rounded-[8px] px-3 text-xs font-semibold",
                companyFilter === "ALL"
                  ? "bg-[var(--staff-blue)] text-[var(--staff-white)]"
                  : "text-[var(--staff-muted)]",
              )}
            >
              All
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-[720px] w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--staff-border)] text-[11px] uppercase tracking-[0.04em] text-[var(--staff-muted)]">
                <th className="px-2 py-2 font-medium">Company</th>
                <th className="px-2 py-2 font-medium">Requirements / Drives</th>
                <th className="px-2 py-2 font-medium">Active Drives</th>
                <th className="px-2 py-2 font-medium">Candidates</th>
                <th className="px-2 py-2 font-medium">Participating</th>
                <th className="px-2 py-2 font-medium">Final Cleared</th>
                <th className="px-2 py-2 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleCompanies.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-2 py-6 text-sm text-[var(--staff-muted)]">
                    No companies match the current filters.
                  </td>
                </tr>
              ) : (
                visibleCompanies.map((row) => (
                  <tr
                    key={row.companyId}
                    className="border-b border-[var(--staff-border)] last:border-b-0"
                  >
                    <td className="px-2 py-2.5">
                      <Link
                        href={row.href}
                        className="font-medium text-[var(--staff-blue)] hover:underline"
                      >
                        {row.companyName}
                      </Link>
                    </td>
                    <td className="px-2 py-2.5 tabular-nums text-[var(--staff-navy)]">
                      {row.driveCount}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums text-[var(--staff-navy)]">
                      {row.activeDriveCount}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums text-[var(--staff-navy)]">
                      {row.candidates}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums text-[var(--staff-navy)]">
                      {row.participating}
                    </td>
                    <td className="px-2 py-2.5 tabular-nums text-[var(--staff-navy)]">
                      {row.finalCleared}
                    </td>
                    <td className="px-2 py-2.5">
                      <Link
                        href={row.href}
                        className="text-xs font-semibold text-[var(--staff-red)]"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {filteredCompanies.length > COMPANY_VISIBLE ? (
          <p className="mt-2 text-xs text-[var(--staff-muted)]">
            Showing {COMPANY_VISIBLE} of {filteredCompanies.length}. Use View All Companies for the
            full list.
          </p>
        ) : null}
      </Surface>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Surface>
          <SectionTitle
            title="Recruitment Pipeline"
            description="Counts of students in drives. Offers and joining count records."
          />
          <ul className="space-y-1">
            {pipeline.map((item) => (
              <FunnelStage
                key={item.label}
                label={item.label}
                value={item.value}
                max={pipelineMax}
                href={item.href}
                hint={item.hint}
              />
            ))}
          </ul>
          <ul className="mt-4 space-y-2 border-t border-[var(--staff-border)] pt-3">
            {rates.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-[var(--staff-muted)]">{item.label}</span>
                <span className="font-semibold text-[var(--staff-navy)]">
                  {formatRate(item.value)}
                </span>
              </li>
            ))}
          </ul>
        </Surface>

        <div className="space-y-4">
          <Surface>
            <SectionTitle
              title="Needs Attention"
              description="Actionable items derived from current drive records."
            />
            {needsAttention.length === 0 ? (
              <p className="text-sm text-[var(--staff-muted)]">
                No operational blockers from current records.
              </p>
            ) : (
              <ul className="space-y-2">
                {needsAttention.map((item) => (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      className="flex items-start justify-between gap-3 rounded-[12px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-3 py-2.5 transition hover:border-[var(--staff-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[var(--staff-navy)]">{item.label}</p>
                        <p className="text-xs text-[var(--staff-muted)]">{item.detail}</p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-[var(--staff-red)]">
                        Open
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Surface>

          <Surface>
            <SectionTitle title="Upcoming Recruitment" />
            {upcoming.length === 0 ? (
              <p className="text-sm text-[var(--staff-muted)]">No upcoming recruitment dates.</p>
            ) : (
              <ul className="space-y-2">
                {upcoming.map((item) => (
                  <li key={`${item.driveId}-${item.activityLabel}-${item.activityAt}`}>
                    <Link
                      href={item.href}
                      className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-[12px] px-1 py-1.5 transition hover:bg-[var(--staff-page)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-[var(--staff-navy)]">
                          {item.companyName}
                        </p>
                        <p className="truncate text-xs text-[var(--staff-muted)]">
                          {item.role} · {item.activityLabel}
                        </p>
                      </div>
                      <p className="shrink-0 text-xs font-semibold text-[var(--staff-blue)]">
                        {formatShortDate(item.activityAt)}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Surface>
        </div>
      </div>

      <Surface>
        <SectionTitle
          title="Active Hiring"
          description="Drives currently OPEN or IN_PROGRESS."
          action={
            <Link
              href={`${PLACEMENTS_DRIVES}?status=IN_PROGRESS`}
              className="text-xs font-semibold text-[var(--staff-red)]"
            >
              View active drives
            </Link>
          }
        />
        {activeHiring.length === 0 ? (
          <p className="text-sm text-[var(--staff-muted)]">No open or in-progress drives.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[640px] w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--staff-border)] text-[11px] uppercase tracking-[0.04em] text-[var(--staff-muted)]">
                  <th className="px-2 py-2 font-medium">Company</th>
                  <th className="px-2 py-2 font-medium">Role</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">Participating</th>
                  <th className="px-2 py-2 font-medium">Next activity</th>
                </tr>
              </thead>
              <tbody>
                {activeHiring.map((row) => (
                  <tr
                    key={row.driveId}
                    className="border-b border-[var(--staff-border)] last:border-b-0"
                  >
                    <td className="px-2 py-2.5">
                      <Link
                        href={row.href}
                        className="font-medium text-[var(--staff-blue)] hover:underline"
                      >
                        {row.companyName}
                      </Link>
                    </td>
                    <td className="px-2 py-2.5 text-[var(--staff-navy)]">{row.role}</td>
                    <td className="px-2 py-2.5">
                      <PlacementDriveStatusBadge status={row.status} />
                    </td>
                    <td className="px-2 py-2.5 tabular-nums text-[var(--staff-navy)]">
                      {row.participating}
                    </td>
                    <td className="px-2 py-2.5 text-[var(--staff-muted)]">
                      {row.nextActivityLabel
                        ? `${row.nextActivityLabel} · ${formatShortDate(row.nextActivityAt)}`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      <div className="grid gap-4 lg:grid-cols-2">
        <Surface>
          <SectionTitle title="Drive Lifecycle" />
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {lifecycle.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="rounded-[12px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-2 py-2.5 text-center transition hover:border-[var(--staff-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
              >
                <div className="mx-auto mb-2 flex h-10 items-end justify-center">
                  <div
                    className="w-4 rounded-t-sm bg-[var(--staff-blue)]"
                    style={{
                      height: `${Math.max(6, (item.value / lifecycleMax) * 36)}px`,
                    }}
                  />
                </div>
                <p className="text-base font-semibold tabular-nums text-[var(--staff-navy)]">
                  {item.value}
                </p>
                <p className="mt-0.5 text-[10px] font-medium leading-tight text-[var(--staff-muted)]">
                  {item.label}
                </p>
              </Link>
            ))}
          </div>
        </Surface>

        <Surface>
          <SectionTitle
            title="Joining outcomes"
            description="Joining rows are distinct from accepted offers. Unique Students Joined is labelled separately."
          />
          <div className="grid grid-cols-3 gap-3">
            <MetricCard
              label="Awaiting joining"
              value={summary.awaitingJoining}
              href={PLACEMENTS_OFFERS}
            />
            <MetricCard label="Joined" value={summary.joined} href={PLACEMENTS_OFFERS} />
            <MetricCard label="Not joined" value={summary.notJoined} href={PLACEMENTS_OFFERS} />
          </div>
          <dl className="mt-4 space-y-2 border-t border-[var(--staff-border)] pt-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[var(--staff-muted)]">Unique students with accepted offers</dt>
              <dd className="font-semibold text-[var(--staff-navy)]">
                {summary.uniqueStudentsWithAcceptedOffers}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[var(--staff-muted)]">Unique students joined</dt>
              <dd className="font-semibold text-[var(--staff-navy)]">
                {summary.uniqueStudentsJoined}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[var(--staff-muted)]">Unique student joining rate</dt>
              <dd className="font-semibold text-[var(--staff-navy)]">
                {formatRate(summary.rates.uniqueStudentJoiningRate)}
              </dd>
            </div>
          </dl>
        </Surface>
      </div>
    </div>
  );
}
