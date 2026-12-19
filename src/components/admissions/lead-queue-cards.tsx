import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Inbox,
  UserRound,
  Users,
} from "lucide-react";
import type { LeadQueueCounts } from "./leads-workspace";

export const toneBorder: Record<string, string> = {
  default: "border-l-[var(--issm-navy)]",
  brand: "border-l-[var(--issm-brand)]",
  success: "border-l-[var(--issm-green)]",
  warning: "border-l-[var(--issm-amber)]",
  danger: "border-l-[var(--issm-danger)]",
};

export const summaryCardDefinitions = [
  {
    key: "ALL",
    label: "Total Leads",
    hint: "All enquiries",
    icon: Inbox,
    tone: "default" as const,
  },
  {
    key: "MY",
    label: "My Leads",
    hint: "Assigned to you",
    icon: UserRound,
    tone: "brand" as const,
  },
  {
    key: "UNASSIGNED",
    label: "Unassigned",
    hint: "Needs assignment",
    icon: Users,
    tone: "warning" as const,
  },
  {
    key: "NEEDS_FOLLOW_UP",
    label: "Needs Follow-up",
    hint: "Due today",
    icon: Clock3,
    tone: "info" as const,
  },
  {
    key: "OVERDUE",
    label: "Overdue",
    hint: "Follow-up required",
    icon: AlertTriangle,
    tone: "danger" as const,
  },
  {
    key: "CONVERTED",
    label: "Converted",
    hint: "Applications created",
    icon: CheckCircle2,
    tone: "success" as const,
  },
];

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
  searchParams,
  canManageLeadOps = true,
}: {
  queueCounts: LeadQueueCounts;
  queueCountsUnavailable?: boolean;
  activeQueue?: string;
  searchParams: Record<string, string | string[] | undefined>;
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
      className={
        canManageLeadOps
          ? "grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6"
          : "grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5"
      }
      data-testid="lead-queue-cards"
    >
      {visibleCards.map((card) => {
        const Icon = card.icon;
        const active = (activeQueue || "ALL") === card.key;
        const count = queueCounts[card.key as keyof LeadQueueCounts] ?? 0;
        return (
          <Link
            key={card.key}
            href={buildQueueHref(searchParams, card.key)}
            className={
              active
                ? `block rounded-lg border border-[var(--issm-brand)]/40 border-l-4 bg-[var(--issm-brand-soft)] px-3 py-3 no-underline ${toneBorder[card.tone]}`
                : `block rounded-lg border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] px-3 py-3 no-underline transition hover:border-[var(--issm-brand)]/35 ${toneBorder[card.tone]}`
            }
          >
            <div className="flex items-start justify-between gap-2">
              <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                {card.label}
              </p>
              <Icon className="h-3.5 w-3.5 text-[var(--issm-muted)]" aria-hidden />
            </div>
            <p className="m-0 mt-1 text-xl font-bold tabular-nums text-[var(--issm-ink)]">
              {queueCountsUnavailable ? "—" : count}
            </p>
            <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
              {queueCountsUnavailable ? "Counts unavailable — retry" : card.hint}
            </p>
          </Link>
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
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6" data-testid="lead-queue-skeleton">
      {summaryCardDefinitions.map((card) => {
        const Icon = card.icon;
        const active = (activeQueue || "ALL") === card.key;
        return (
          <div
            key={card.key}
            className={
              active
                ? `block rounded-lg border border-[var(--issm-brand)]/40 border-l-4 bg-[var(--issm-brand-soft)] px-3 py-3 ${toneBorder[card.tone]}`
                : `block rounded-lg border border-[var(--issm-line)] border-l-4 bg-[var(--issm-surface)] px-3 py-3 ${toneBorder[card.tone]}`
            }
          >
            <div className="flex items-start justify-between gap-2">
              <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                {card.label}
              </p>
              <Icon className="h-3.5 w-3.5 text-[var(--issm-muted)]" aria-hidden />
            </div>
            <div className="mt-1.5 h-6 w-12 animate-pulse rounded bg-[var(--issm-line)]/50" />
            <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
              {card.hint}
            </p>
          </div>
        );
      })}
    </div>
  );
}
