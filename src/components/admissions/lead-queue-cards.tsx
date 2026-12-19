import { LeadDeskQueueCountsPublisher } from "@/components/admissions/lead-desk-queue-counts-sync";
import type { LeadQueueCounts } from "./leads-workspace";
import { IssmSpinner } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

export const toneBorder: Record<string, string> = {
  default: "border-l-[var(--issm-navy)]",
  brand: "border-l-[var(--issm-brand)]",
  success: "border-l-[var(--issm-green)]",
  warning: "border-l-[var(--issm-amber)]",
  danger: "border-l-[var(--issm-danger)]",
  info: "border-l-[var(--issm-blue)]",
};

/** Match Admissions sidebar selected chip: brand-soft bg + brand-dark text. */
const badgeFilledPink =
  "border-[var(--issm-brand)]/25 bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)]";
const badgeActivePink =
  "border-[var(--issm-brand)] bg-[var(--issm-brand-soft)] text-[var(--issm-brand-dark)] ring-2 ring-[var(--issm-brand)]/25 ring-offset-1";
const badgeToneClass: Record<string, string> = {
  default: badgeActivePink,
  brand: badgeActivePink,
  success: badgeActivePink,
  warning: badgeActivePink,
  danger: badgeActivePink,
  info: badgeActivePink,
};

const badgeIdleClass: Record<string, string> = {
  default: badgeFilledPink,
  brand: badgeFilledPink,
  success: badgeFilledPink,
  warning: badgeFilledPink,
  danger: badgeFilledPink,
  info: badgeFilledPink,
};

export const summaryCardDefinitions = [
  {
    key: "ALL",
    label: "Total Leads",
    hint: "All enquiries",
    tone: "default" as const,
  },
  {
    key: "MY",
    label: "My Leads",
    hint: "Assigned to you",
    tone: "brand" as const,
  },
  {
    key: "UNASSIGNED",
    label: "Unassigned",
    hint: "Needs assignment",
    tone: "warning" as const,
  },
  {
    key: "NEEDS_FOLLOW_UP",
    label: "Needs Follow-up",
    hint: "Due today",
    tone: "info" as const,
  },
  {
    key: "OVERDUE",
    label: "Overdue",
    hint: "Follow-up required",
    tone: "danger" as const,
  },
  {
    key: "CONVERTED",
    label: "Converted",
    hint: "Applications created",
    tone: "success" as const,
  },
];

/** @deprecated Prefer onQueueSelect; kept for callers/tests that still import it. */
export function buildQueueHref(
  searchParams: Record<string, string | string[] | undefined>,
  queueKey: string,
) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(searchParams)) {
    if (v === undefined || v === null || k === "page" || k === "queue") continue;
    if (Array.isArray(v)) {
      v.forEach((item) => params.append(k, item));
    } else {
      params.set(k, v);
    }
  }
  if (queueKey && queueKey !== "ALL") {
    params.set("queue", queueKey);
  }
  const qs = params.toString();
  return qs ? `/admissions/leads?${qs}` : "/admissions/leads";
}

export function LeadQueueSummaryCards({
  queueCounts,
  queueCountsUnavailable = false,
  activeQueue,
  filtersActive = false,
  searchParams: _searchParams,
  onQueueSelect,
  canManageLeadOps = true,
}: {
  queueCounts: LeadQueueCounts;
  queueCountsUnavailable?: boolean;
  activeQueue?: string;
  /** When true, badge totals reflect the active Lead Desk filters (not all-time). */
  filtersActive?: boolean;
  /** Retained for streamed page wiring. */
  searchParams?: Record<string, string | string[] | undefined>;
  /** Server-side queue filter — same eligibility as badge counts. */
  onQueueSelect?: (queueKey: string) => void;
  canManageLeadOps?: boolean;
}) {
  const visibleCards = summaryCardDefinitions
    .filter((card) => canManageLeadOps || card.key !== "UNASSIGNED")
    .map((card) =>
      !canManageLeadOps && card.key === "ALL"
        ? { ...card, label: "My Assigned Leads", hint: "Your portfolio" }
        : card,
    );

  return (
    <div
      className="flex flex-wrap items-center justify-start gap-1.5"
      data-testid="lead-queue-cards"
      aria-label={filtersActive ? "Filtered lead queue totals" : "Lead queue totals"}
      role="group"
    >
      <LeadDeskQueueCountsPublisher
        counts={queueCounts}
        unavailable={queueCountsUnavailable}
      />
      {filtersActive ? (
        <span
          className="inline-flex items-center rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-bg)] px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]"
          title="Badge counts match the current date range and filters"
          data-testid="lead-queue-filtered-badge"
        >
          Filtered
        </span>
      ) : null}
      {visibleCards.map((card) => {
        const active = (activeQueue || "ALL") === card.key;
        const count = queueCounts[card.key as keyof LeadQueueCounts] ?? 0;
        const label = filtersActive
          ? `${card.hint} (within current filters)`
          : card.hint;
        const className = cn(
          "inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 text-[11px] font-semibold",
          active ? badgeToneClass[card.tone] : badgeIdleClass[card.tone],
          onQueueSelect ? "cursor-pointer" : "cursor-default",
        );
        if (onQueueSelect) {
          return (
            <button
              key={card.key}
              type="button"
              title={label}
              aria-pressed={active}
              aria-label={`Filter ${card.label}`}
              data-testid={`lead-queue-badge-${card.key}`}
              className={className}
              onClick={() => onQueueSelect(card.key)}
            >
              <span>{card.label}</span>
              <span className="tabular-nums">
                {queueCountsUnavailable ? "—" : count}
              </span>
            </button>
          );
        }
        return (
          <span key={card.key} title={label} className={className}>
            <span>{card.label}</span>
            <span className="tabular-nums">
              {queueCountsUnavailable ? "—" : count}
            </span>
          </span>
        );
      })}
    </div>
  );
}

export function LeadQueueSummaryCardsSkeleton({
  activeQueue,
}: {
  activeQueue?: string;
}) {
  return (
    <div
      className="flex flex-wrap items-center justify-start gap-1.5"
      data-testid="lead-queue-skeleton"
      aria-label="Loading lead queue totals"
    >
      {summaryCardDefinitions.map((card) => {
        const active = (activeQueue || "ALL") === card.key;
        return (
          <div
            key={card.key}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-1 text-[11px] font-semibold",
              active ? badgeToneClass[card.tone] : badgeIdleClass[card.tone],
            )}
          >
            <span>{card.label}</span>
            <IssmSpinner className="size-3 border-2 text-current" />
          </div>
        );
      })}
    </div>
  );
}
