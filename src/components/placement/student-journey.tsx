"use client";

import Link from "next/link";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { PlacementEmptyState } from "@/components/placement/placement-ui";
import { Button } from "@/components/ui/button";
import {
  PLACEMENTS_MY_ASSESSMENTS,
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_SELECTION_STATUS,
} from "@/lib/placement/paths";
import { cn } from "@/lib/utils";
import {
  PLACEMENT_ASSESSMENT_OUTCOME_LABELS,
  type PlacementAssessmentOutcome,
} from "@/types/placement";

export const STUDENT_JOURNEY_LINKS = [
  { href: PLACEMENTS_MY_DRIVES, label: "My drives", key: "my-drives" },
  { href: PLACEMENTS_MY_ASSESSMENTS, label: "My assessments", key: "my-assessments" },
  {
    href: PLACEMENTS_MY_SELECTION_STATUS,
    label: "My selection status",
    key: "my-selection-status",
  },
] as const;

export type StudentJourneyKey = (typeof STUDENT_JOURNEY_LINKS)[number]["key"];

export function StudentJourneyNav({ current }: { current?: StudentJourneyKey }) {
  return (
    <nav aria-label="Student placement journey" className="flex flex-wrap gap-2">
      {STUDENT_JOURNEY_LINKS.map((item) => {
        const active = item.key === current;
        return (
          <Link
            key={item.key}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "inline-flex h-8 items-center rounded-md border px-3 text-[13px] font-semibold",
              active
                ? "border-[var(--issm-brand)]/30 bg-[var(--issm-brand)]/10 text-[var(--issm-brand-dark)]"
                : "border-[var(--issm-line)] bg-white text-[var(--issm-navy)] hover:bg-[var(--issm-bg)]",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function StudentPageIntro({ children }: { children: ReactNode }) {
  return <p className="text-sm text-[var(--issm-muted)]">{children}</p>;
}

export function formatStudentDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function StudentMetaList({
  items,
}: {
  items: Array<{ label: string; value: ReactNode }>;
}) {
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-[11px] font-medium uppercase tracking-wide text-[var(--issm-muted)]">
            {item.label}
          </dt>
          <dd className="mt-0.5 break-words text-sm text-[var(--issm-navy)]">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function studentAssessmentOutcomeLabel(
  published: boolean,
  outcome: PlacementAssessmentOutcome | null,
) {
  if (!published || !outcome || outcome === "RESULT_PENDING") return "Pending";
  return PLACEMENT_ASSESSMENT_OUTCOME_LABELS[outcome] ?? outcome;
}

export function StudentConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  pending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  pending?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="w-[calc(100%-2rem)] max-w-[440px] rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-white p-0 shadow-[var(--issm-shadow)] backdrop:bg-black/30"
      onClose={onClose}
    >
      <div className="px-5 py-4">
        <h2 id={titleId} className="text-lg font-semibold text-[var(--issm-navy)]">
          {title}
        </h2>
        <p id={descriptionId} className="mt-1 text-sm text-[var(--issm-muted)]">
          {description}
        </p>
      </div>
      <div className="flex justify-end gap-2 px-5 pb-4">
        <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" size="sm" disabled={pending} onClick={onConfirm}>
          {pending ? "Saving..." : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}

export function StudentSurface({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-[var(--issm-radius)] border border-[var(--issm-line)] bg-white px-4 py-4 sm:px-5",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function StudentEmptyCopy({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return <PlacementEmptyState title={title} description={description} />;
}
