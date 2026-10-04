import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DRIVES,
  PLACEMENTS_HIRING_JOURNEY,
  PLACEMENTS_OFFERS,
  PLACEMENTS_STUDENTS,
} from "@/lib/placement/paths";
import type { PlacementReportRate } from "@/lib/placement/reports-types";
import type { PlacementStaffSummary } from "@/server/services/placement/dashboard-summary";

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

function formatRate(rate: PlacementReportRate) {
  if (rate === null) return "N/A";
  return `${rate}%`;
}

function Surface({ children }: { children: ReactNode }) {
  return (
    <section className="rounded-[20px] border border-[var(--staff-border)] bg-[var(--staff-white)] px-5 py-5 shadow-[0_8px_24px_rgba(16,42,67,0.04)]">
      {children}
    </section>
  );
}

function RailStat({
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
      className={
        emphasize
          ? "block rounded-[20px] border border-[var(--staff-red)]/15 bg-[var(--staff-red-soft)] px-4 py-4 transition hover:border-[var(--staff-red)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
          : "block rounded-[20px] border border-[var(--staff-border)] bg-[var(--staff-white)] px-4 py-4 shadow-[0_8px_24px_rgba(16,42,67,0.04)] transition hover:border-[var(--staff-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
      }
    >
      <p className="text-xs font-medium text-[var(--staff-muted)]">
        {label}
      </p>
      <p
        className={
          emphasize
            ? "mt-2 text-3xl font-semibold text-[var(--staff-red)]"
            : "mt-2 text-3xl font-semibold text-[var(--staff-blue)]"
        }
      >
        {value}
      </p>
    </Link>
  );
}

function PipelineRow({
  label,
  value,
  hint,
  href,
}: {
  label: string;
  value: number;
  hint?: string;
  href: string;
}) {
  return (
    <li className="border-b border-[var(--staff-border)] last:border-b-0">
      <Link
        href={href}
        className="flex items-center justify-between gap-3 rounded-md py-2.5 transition hover:bg-[var(--staff-page)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
      >
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--staff-navy)]">{label}</p>
          {hint ? <p className="text-[11px] text-[var(--staff-muted)]">{hint}</p> : null}
        </div>
        <p className="shrink-0 text-lg font-semibold text-[var(--staff-blue)]">{value}</p>
      </Link>
    </li>
  );
}

export function PlacementStaffSummaryCards({
  summary,
  variant: _variant,
}: {
  summary: PlacementStaffSummary;
  variant: "head" | "coordinator";
}) {
  const driveLifecycleTotal =
    summary.drivesOpen +
    summary.drivesInProgress +
    summary.drivesRegistrationClosed +
    summary.drivesDraft;
  const heroCta =
    summary.drivesInProgress > 0 && summary.drivesOpen === 0
      ? { href: `${PLACEMENTS_DRIVES}?status=IN_PROGRESS`, label: "View active drives" }
      : summary.drivesOpen > 0
        ? { href: `${PLACEMENTS_DRIVES}?status=OPEN`, label: "View drives" }
        : { href: PLACEMENTS_DRIVES, label: "View drives" };

  const comparison = [
    { label: "Open", value: summary.drivesOpen, href: `${PLACEMENTS_DRIVES}?status=OPEN` },
    { label: "In progress", value: summary.drivesInProgress, href: `${PLACEMENTS_DRIVES}?status=IN_PROGRESS` },
    { label: "Closed", value: summary.drivesRegistrationClosed, href: `${PLACEMENTS_DRIVES}?status=REGISTRATION_CLOSED` },
    { label: "Draft", value: summary.drivesDraft, href: `${PLACEMENTS_DRIVES}?status=DRAFT` },
  ];
  const comparisonMax = Math.max(1, ...comparison.map((item) => item.value));

  const rates = [
    { label: "Registration participation", value: summary.rates.registrationParticipationRate },
    { label: "Attendance participation", value: summary.rates.attendanceParticipationRate },
    { label: "Final selection conversion", value: summary.rates.finalSelectionConversionRate },
    { label: "Offer acceptance", value: summary.rates.offerAcceptanceRate },
    { label: "Joining conversion", value: summary.rates.joiningConversionRate },
  ];

  return (
    <div className="space-y-5 text-[var(--staff-navy)]" style={paletteStyle}>
      <div>
        <h2 className="text-lg font-semibold text-[var(--staff-blue)]">Overview</h2>
      </div>

      {summary.loadError ? (
        <p className="text-sm text-[var(--staff-red)]" role="alert">
          {summary.loadError}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_260px]">
        <Link
          href={heroCta.href}
          className="relative block overflow-hidden rounded-[20px] bg-[var(--staff-navy)] px-5 py-6 text-[var(--staff-white)] transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-red)] sm:px-7 sm:py-7"
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-2/5 bg-[radial-gradient(circle_at_70%_40%,rgba(234,242,248,0.18),transparent_62%)]"
          />
          <p className="text-xs font-medium text-[var(--staff-blue-soft)]">Placement operations</p>
          <h3 className="relative mt-2 max-w-xl text-2xl font-semibold tracking-tight sm:text-[28px]">
            {summary.drivesOpen} open
          </h3>
          <div className="relative mt-5">
            <span className="inline-flex h-10 items-center rounded-full bg-[var(--staff-red)] px-5 text-sm font-semibold text-[var(--staff-white)]">
              {heroCta.label}
            </span>
          </div>
        </Link>

        <div className="grid grid-cols-3 gap-3 xl:grid-cols-1">
          <RailStat label="Companies" value={summary.companyTotal} href={`${PLACEMENTS_COMPANIES}?status=ALL`} />
          <RailStat label="Active companies" value={summary.companyActive} href={`${PLACEMENTS_COMPANIES}?status=ACTIVE`} />
          <RailStat
            label="Drives"
            value={summary.drivesTotal}
            href={PLACEMENTS_DRIVES}
            emphasize={summary.drivesOpen > 0}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Surface>
          <h3 className="text-sm font-semibold text-[var(--staff-blue)]">Placement Pipeline</h3>
          <p className="mt-1 text-xs text-[var(--staff-muted)]">
            Counts of students in drives. Offers and joining count records.
          </p>
          <ul className="mt-3">
            <PipelineRow label="Eligible" value={summary.eligibleParticipation} hint="Students in drives" href={PLACEMENTS_STUDENTS} />
            <PipelineRow label="Registered" value={summary.registeredParticipation} hint="Students in drives" href={PLACEMENTS_STUDENTS} />
            <PipelineRow label="Present" value={summary.presentParticipation} hint="Students in drives" href={PLACEMENTS_STUDENTS} />
            <PipelineRow label="Final selected" value={summary.finalSelectedParticipation} hint="Students in drives" href={PLACEMENTS_HIRING_JOURNEY} />
            <PipelineRow label="Offers issued" value={summary.offersIssued} hint="Issued offers" href={PLACEMENTS_OFFERS} />
            <PipelineRow label="Accepted" value={summary.acceptedOffers} hint="Offer rows" href={PLACEMENTS_OFFERS} />
            <PipelineRow label="Joined" value={summary.joined} hint="Joining rows" href={PLACEMENTS_OFFERS} />
          </ul>
          <ul className="mt-4 space-y-2 border-t border-[var(--staff-border)] pt-4">
            {rates.map((item) => (
              <li
                key={item.label}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <span className="text-[var(--staff-muted)]">{item.label}</span>
                <span className="font-semibold text-[var(--staff-navy)]">
                  {formatRate(item.value)}
                </span>
              </li>
            ))}
          </ul>
        </Surface>

        <Surface>
          <h3 className="text-sm font-semibold text-[var(--staff-blue)]">Drive lifecycle</h3>
          <div className="mt-5 flex items-end gap-3">
            {comparison.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                className="flex min-w-0 flex-1 flex-col items-center gap-2 rounded-[14px] transition hover:bg-[var(--staff-page)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
              >
                <div className="flex h-28 w-full items-end justify-center rounded-[14px] bg-[var(--staff-page)] px-2 pb-2">
                  <div
                    className="w-7 rounded-t-md bg-[var(--staff-blue)]"
                    style={{ height: `${Math.max(8, (item.value / comparisonMax) * 88)}px` }}
                  />
                </div>
                <p className="text-lg font-semibold text-[var(--staff-navy)]">{item.value}</p>
                <p className="text-center text-[11px] font-medium text-[var(--staff-muted)]">
                  {item.label}
                </p>
              </Link>
            ))}
          </div>
        </Surface>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Surface>
          <h3 className="text-sm font-semibold text-[var(--staff-blue)]">Joining outcomes</h3>
          <p className="mt-1 text-xs text-[var(--staff-muted)]">
            Joining rows are distinct from accepted offers. Unique Students Joined is labelled
            separately.
          </p>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <RailStat label="Awaiting joining" value={summary.awaitingJoining} href={PLACEMENTS_OFFERS} />
            <RailStat label="Joined" value={summary.joined} href={PLACEMENTS_OFFERS} />
            <RailStat label="Not joined" value={summary.notJoined} href={PLACEMENTS_OFFERS} />
          </div>
          <dl className="mt-4 space-y-2 border-t border-[var(--staff-border)] pt-4 text-sm">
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

        <Surface>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-[var(--staff-blue)]">Workspaces</h3>
              <p className="mt-1 text-sm text-[var(--staff-muted)]">
                Open the same company and drive lists this dashboard is counted from.
              </p>
            </div>
          </div>
          <ul className="mt-5 grid gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
            <li>
              <Link
                href={PLACEMENTS_COMPANIES}
                className="block rounded-[16px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-4 py-4 transition hover:border-[var(--staff-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
              >
                <p className="text-sm font-semibold text-[var(--staff-navy)]">Companies</p>
                <p className="mt-1 text-xs text-[var(--staff-muted)]">
                  {summary.companyActive} active of {summary.companyTotal}
                </p>
                <span className="mt-3 inline-flex text-xs font-semibold text-[var(--staff-red)]">View companies</span>
              </Link>
            </li>
            <li>
              <Link
                href={PLACEMENTS_DRIVES}
                className="block rounded-[16px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-4 py-4 transition hover:border-[var(--staff-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
              >
                <p className="text-sm font-semibold text-[var(--staff-navy)]">All drives</p>
                <p className="mt-1 text-xs text-[var(--staff-muted)]">
                  {summary.drivesTotal} total · {driveLifecycleTotal} in tracked statuses
                </p>
                <span className="mt-3 inline-flex text-xs font-semibold text-[var(--staff-red)]">View drives</span>
              </Link>
            </li>
            <li>
              <Link
                href={`${PLACEMENTS_DRIVES}?status=IN_PROGRESS`}
                className="block rounded-[16px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-4 py-4 transition hover:border-[var(--staff-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--staff-blue)]"
              >
                <p className="text-sm font-semibold text-[var(--staff-navy)]">Active drives</p>
                <p className="mt-1 text-xs text-[var(--staff-muted)]">
                  {summary.drivesInProgress} in progress
                </p>
                <span className="mt-3 inline-flex text-xs font-semibold text-[var(--staff-red)]">View active drives</span>
              </Link>
            </li>
          </ul>
        </Surface>
      </div>
    </div>
  );
}
