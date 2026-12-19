"use client";

import { ArrowRightLeft, Clock3, UserCheck, UserMinus } from "lucide-react";
import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import {
  ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS,
  type AdmissionLeadAssignmentEvent,
} from "@/types/admissions";
import { cn } from "@/lib/utils";

type LeadAssignmentChainProps = {
  events: AdmissionLeadAssignmentEvent[];
  currentOwnerName?: string | null;
  currentOwnerId?: string | null;
  timeZone?: string | null;
  compact?: boolean;
};

/**
 * Chronological (oldest -> newest) ownership & reassignment chain for a single lead.
 * Kept visually and semantically distinct from call outcomes.
 */
export function LeadAssignmentChain({
  events,
  currentOwnerName,
  currentOwnerId,
  timeZone = null,
  compact = false,
}: LeadAssignmentChainProps) {
  const ownershipEvents = events
    .filter(
      (event) =>
        event.event_type === "LEAD_ASSIGNED" ||
        event.event_type === "LEAD_REASSIGNED" ||
        event.event_type === "ASSIGNMENT_ENGINE_APPLIED",
    )
    .sort((a, b) => {
      const diff = new Date(a.performed_at).getTime() - new Date(b.performed_at).getTime();
      return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });

  if (ownershipEvents.length === 0) {
    return (
      <div
        className="rounded-lg border border-dashed border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-3 py-2.5 text-xs text-[var(--issm-muted)]"
        data-testid="lead-assignment-chain-empty"
      >
        {currentOwnerId ? (
          <p className="m-0">
            Currently assigned to{" "}
            <span className="font-semibold text-[var(--issm-ink)]">
              {currentOwnerName ?? "assigned counsellor"}
            </span>
            . Historical assignment audit records are not available for this lead (it may predate
            assignment history tracking).
          </p>
        ) : (
          <p className="m-0">No assignment or reassignment events recorded yet.</p>
        )}
      </div>
    );
  }

  return (
    <ol
      className={cn("m-0 list-none p-0", compact ? "space-y-2" : "space-y-2.5")}
      data-testid="lead-assignment-chain"
    >
      {ownershipEvents.map((event, index) => {
        const isReassignment =
          event.event_type === "LEAD_REASSIGNED" || Boolean(event.previous_owner_user_id);
        const isUnassigned = !event.new_owner_user_id;
        const isOriginal = index === 0 && !isReassignment && !isUnassigned;

        const prevLabel =
          event.previous_owner_name?.trim() ||
          (event.previous_owner_user_id ? "Previous counsellor" : null);
        const nextLabel =
          event.new_owner_name?.trim() ||
          (event.new_owner_user_id ? "Assigned counsellor" : "Unassigned");
        const actorLabel =
          event.performed_by_name?.trim() ||
          (event.performed_by ? "Admissions staff" : "System");

        const badgeLabel = isReassignment
          ? "Reassigned"
          : isUnassigned
            ? "Unassigned"
            : isOriginal
              ? "Original Assignment"
              : "Assigned";

        const badgeClass = isReassignment
          ? "bg-amber-100 text-amber-900"
          : isUnassigned
            ? "bg-slate-100 text-slate-700"
            : "bg-blue-100 text-blue-900";

        const Icon = isReassignment
          ? ArrowRightLeft
          : isUnassigned
            ? UserMinus
            : UserCheck;

        return (
          <li
            key={event.id}
            className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 text-xs"
            data-testid="lead-assignment-chain-item"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                    badgeClass,
                  )}
                >
                  <Icon className="h-3 w-3" aria-hidden />
                  {badgeLabel}
                </span>
                <span className="font-semibold text-[var(--issm-ink)]">
                  {isReassignment && prevLabel ? (
                    <>
                      {prevLabel} <span className="text-[var(--issm-muted)]">→</span> {nextLabel}
                    </>
                  ) : isUnassigned ? (
                    prevLabel ? `Cleared from ${prevLabel}` : "Owner cleared"
                  ) : (
                    `Assigned to ${nextLabel}`
                  )}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--issm-muted)]">
                <Clock3 className="h-3 w-3" aria-hidden />
                {formatAdmissionDateTime(event.performed_at, timeZone)}
              </span>
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--issm-muted)]">
              <span>
                By: <strong className="font-medium text-[var(--issm-ink)]">{actorLabel}</strong>
              </span>
              {event.assignment_mode ? (
                <span>Mode: {ADMISSION_LEAD_ASSIGNMENT_MODE_LABELS[event.assignment_mode]}</span>
              ) : null}
            </div>

            {event.reason ? (
              <p className="m-0 mt-1.5 text-[11px] text-[var(--issm-ink)]">
                <span className="font-semibold text-[var(--issm-muted)]">Reason: </span>
                {event.reason}
              </p>
            ) : null}
            {event.admin_remarks ? (
              <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
                <span className="font-semibold">Remarks: </span>
                {event.admin_remarks}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
