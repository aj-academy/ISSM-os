import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { PLACEMENTS_COMPANIES, PLACEMENTS_DRIVES } from "@/lib/placement/paths";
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

function ratio(part: number, total: number) {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((part / total) * 100)));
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
  emphasize = false,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
}) {
  return (
    <div
      className={
        emphasize
          ? "rounded-[20px] border border-[var(--staff-red)]/15 bg-[var(--staff-red-soft)] px-4 py-4"
          : "rounded-[20px] border border-[var(--staff-border)] bg-[var(--staff-white)] px-4 py-4 shadow-[0_8px_24px_rgba(16,42,67,0.04)]"
      }
    >
      <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--staff-muted)]">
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
    </div>
  );
}

export function PlacementStaffSummaryCards({
  summary,
  variant,
}: {
  summary: PlacementStaffSummary;
  variant: "head" | "coordinator";
}) {
  const driveTotal =
    summary.drivesOpen +
    summary.drivesInProgress +
    summary.drivesRegistrationClosed +
    summary.drivesDraft;
  const needsAttention = summary.drivesOpen > 0 || summary.drivesInProgress > 0;
  const heroTitle =
    summary.drivesOpen > 0
      ? summary.drivesOpen === 1
        ? "1 open drive needs attention"
        : `${summary.drivesOpen} open drives need attention`
      : summary.drivesInProgress > 0
        ? `${summary.drivesInProgress} drive${summary.drivesInProgress === 1 ? "" : "s"} in progress`
        : summary.drivesDraft > 0
          ? `${summary.drivesDraft} draft drive${summary.drivesDraft === 1 ? "" : "s"} ready to prepare`
          : "Placement operations at a glance";
  const heroCta =
    summary.drivesInProgress > 0 && summary.drivesOpen === 0
      ? { href: `${PLACEMENTS_DRIVES}?status=IN_PROGRESS`, label: "View active drives" }
      : { href: PLACEMENTS_DRIVES, label: "View drives" };

  const progress = [
    {
      label: "Active companies",
      value: ratio(summary.companyActive, summary.companyTotal),
      detail:
        summary.companyTotal > 0
          ? `${summary.companyActive} of ${summary.companyTotal}`
          : "None yet",
    },
    {
      label: "Open drives",
      value: ratio(summary.drivesOpen, driveTotal),
      detail: driveTotal > 0 ? `${summary.drivesOpen} of ${driveTotal}` : "None yet",
    },
    {
      label: "In progress",
      value: ratio(summary.drivesInProgress, driveTotal),
      detail: driveTotal > 0 ? `${summary.drivesInProgress} of ${driveTotal}` : "None yet",
    },
  ];

  const comparison = [
    { label: "Open", value: summary.drivesOpen },
    { label: "In progress", value: summary.drivesInProgress },
    { label: "Closed", value: summary.drivesRegistrationClosed },
    { label: "Draft", value: summary.drivesDraft },
  ];
  const comparisonMax = Math.max(1, ...comparison.map((item) => item.value));

  return (
    <div className="space-y-5 text-[var(--staff-navy)]" style={paletteStyle}>
      <div>
        <h2 className="text-lg font-semibold text-[var(--staff-blue)]">Overview</h2>
        <p className="mt-1 text-sm text-[var(--staff-muted)]">
          Current companies and drive lifecycle counts for this institution
          {variant === "coordinator" ? ", ready for coordinator follow-up." : "."}
        </p>
      </div>

      {summary.loadError ? (
        <p className="text-sm text-[var(--staff-red)]" role="alert">
          {summary.loadError}
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_260px]">
        <section className="relative overflow-hidden rounded-[20px] bg-[var(--staff-navy)] px-5 py-6 text-[var(--staff-white)] sm:px-7 sm:py-7">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-2/5 bg-[radial-gradient(circle_at_70%_40%,rgba(234,242,248,0.18),transparent_62%)]"
          />
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--staff-blue-soft)]">
            Placement operations
          </p>
          <h3 className="relative mt-2 max-w-xl text-2xl font-semibold tracking-tight sm:text-[28px]">
            {heroTitle}
          </h3>
          <p className="relative mt-2 max-w-lg text-sm text-[var(--staff-blue-soft)]">
            {needsAttention
              ? "Review open and in-progress drives to keep the institution pipeline moving."
              : "Company and drive counts stay here so you can open the next workspace quickly."}
          </p>
          <div className="relative mt-5">
            <Link
              href={heroCta.href}
              className="inline-flex h-10 items-center rounded-full bg-[var(--staff-red)] px-5 text-sm font-semibold text-[var(--staff-white)] hover:opacity-90"
            >
              {heroCta.label}
            </Link>
          </div>
        </section>

        <div className="grid grid-cols-3 gap-3 xl:grid-cols-1">
          <RailStat label="Companies" value={summary.companyTotal} />
          <RailStat label="Active companies" value={summary.companyActive} />
          <RailStat
            label="Open drives"
            value={summary.drivesOpen}
            emphasize={summary.drivesOpen > 0}
          />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Surface>
          <h3 className="text-sm font-semibold text-[var(--staff-blue)]">Pipeline progress</h3>
          <ul className="mt-5 space-y-4">
            {progress.map((item) => (
              <li key={item.label}>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-medium text-[var(--staff-navy)]">{item.label}</span>
                  <span className="text-[var(--staff-muted)]">{item.detail}</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-[var(--staff-blue-soft)]">
                  <div
                    className="h-full rounded-full bg-[var(--staff-blue)]"
                    style={{ width: `${item.value}%` }}
                  />
                </div>
              </li>
            ))}
          </ul>
        </Surface>

        <Surface>
          <h3 className="text-sm font-semibold text-[var(--staff-blue)]">Drive lifecycle</h3>
          <div className="mt-5 flex items-end gap-3">
            {comparison.map((item) => (
              <div key={item.label} className="flex min-w-0 flex-1 flex-col items-center gap-2">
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
              </div>
            ))}
          </div>
        </Surface>
      </div>

      <Surface>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--staff-blue)]">Workspaces</h3>
            <p className="mt-1 text-sm text-[var(--staff-muted)]">
              Open the same company and drive lists this dashboard is counted from.
            </p>
          </div>
        </div>
        <ul className="mt-5 grid gap-3 sm:grid-cols-3">
          <li className="rounded-[16px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-4 py-4">
            <p className="text-sm font-semibold text-[var(--staff-navy)]">Companies</p>
            <p className="mt-1 text-xs text-[var(--staff-muted)]">
              {summary.companyActive} active of {summary.companyTotal}
            </p>
            <Link
              href={PLACEMENTS_COMPANIES}
              className="mt-3 inline-flex text-xs font-semibold text-[var(--staff-red)] hover:underline"
            >
              View companies
            </Link>
          </li>
          <li className="rounded-[16px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-4 py-4">
            <p className="text-sm font-semibold text-[var(--staff-navy)]">All drives</p>
            <p className="mt-1 text-xs text-[var(--staff-muted)]">
              {driveTotal} in the current lifecycle
            </p>
            <Link
              href={PLACEMENTS_DRIVES}
              className="mt-3 inline-flex text-xs font-semibold text-[var(--staff-red)] hover:underline"
            >
              View drives
            </Link>
          </li>
          <li className="rounded-[16px] border border-[var(--staff-border)] bg-[var(--staff-page)] px-4 py-4">
            <p className="text-sm font-semibold text-[var(--staff-navy)]">Active drives</p>
            <p className="mt-1 text-xs text-[var(--staff-muted)]">
              {summary.drivesInProgress} in progress
            </p>
            <Link
              href={`${PLACEMENTS_DRIVES}?status=IN_PROGRESS`}
              className="mt-3 inline-flex text-xs font-semibold text-[var(--staff-red)] hover:underline"
            >
              View active drives
            </Link>
          </li>
        </ul>
      </Surface>
    </div>
  );
}
