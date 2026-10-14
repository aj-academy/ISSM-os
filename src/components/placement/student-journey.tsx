"use client";

import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";
import { PlacementEmptyState } from "@/components/placement/placement-ui";
import { Button } from "@/components/ui/button";
import {
  PLACEMENTS_MY_DRIVES,
  PLACEMENTS_MY_OFFERS,
  PLACEMENTS_MY_SELECTION_STATUS,
} from "@/lib/placement/paths";
import { cn } from "@/lib/utils";
import {
  PLACEMENT_ASSESSMENT_OUTCOME_LABELS,
  type PlacementAssessmentOutcome,
} from "@/types/placement";

/** ISSM/AJ student-journey palette. Scoped — does not change globals.css. */
export const STUDENT_PALETTE = {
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

export const studentPaletteStyle = {
  "--student-red": STUDENT_PALETTE.red,
  "--student-blue": STUDENT_PALETTE.blue,
  "--student-navy": STUDENT_PALETTE.navy,
  "--student-white": STUDENT_PALETTE.white,
  "--student-page": STUDENT_PALETTE.page,
  "--student-blue-soft": STUDENT_PALETTE.blueSoft,
  "--student-red-soft": STUDENT_PALETTE.redSoft,
  "--student-border": STUDENT_PALETTE.border,
  "--student-muted": STUDENT_PALETTE.muted,
} as CSSProperties;

export const STUDENT_JOURNEY_LINKS = [
  { href: PLACEMENTS_MY_DRIVES, label: "Opportunities", key: "my-drives" },
  {
    href: PLACEMENTS_MY_SELECTION_STATUS,
    label: "My Placement Journey",
    key: "my-selection-status",
  },
  { href: PLACEMENTS_MY_OFFERS, label: "Offers", key: "my-offers" },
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
              "inline-flex h-8 items-center rounded-full border px-3.5 text-[13px] font-semibold",
              active
                ? "border-[var(--student-red)] bg-[var(--student-red-soft)] text-[var(--student-red)]"
                : "border-[var(--student-border)] bg-[var(--student-white)] text-[var(--student-navy)] hover:bg-[var(--student-blue-soft)]",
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
  return <p className="text-sm text-[var(--student-muted)]">{children}</p>;
}

export function formatStudentDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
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
  items: Array<{ label: string; value: ReactNode; icon?: LucideIcon }>;
}) {
  return (
    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <div key={item.label} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--student-muted)]">
              {Icon ? <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden /> : null}
              {item.label}
            </dt>
            <dd className="mt-0.5 break-words text-sm text-[var(--student-navy)]">{item.value}</dd>
          </div>
        );
      })}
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
      className="m-auto w-[min(calc(100vw-1.5rem),480px)] max-h-[min(90dvh,560px)] overflow-hidden rounded-[16px] border border-[var(--student-border)] bg-[var(--student-white)] p-0 shadow-[0_16px_40px_rgba(16,42,67,0.12)] backdrop:bg-[var(--student-navy)]/30 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]"
      onClose={onClose}
    >
      <div className="flex max-h-[min(90dvh,560px)] flex-col">
        <div className="shrink-0 border-b border-[var(--student-border)] px-5 pb-3 pt-4">
          <h2 id={titleId} className="text-lg font-semibold text-[var(--student-navy)]">
            {title}
          </h2>
          <p id={descriptionId} className="mt-1 text-sm leading-relaxed text-[var(--student-muted)]">
            {description}
          </p>
        </div>
        <div className="flex shrink-0 justify-end gap-2 border-t border-[var(--student-border)] px-5 py-3">
          <Button type="button" size="sm" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" size="sm" disabled={pending} onClick={onConfirm}>
            {pending ? "Saving..." : confirmLabel}
          </Button>
        </div>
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
        "rounded-[20px] border border-[var(--student-border)] bg-[var(--student-white)] px-5 py-5 shadow-[0_8px_24px_rgba(16,42,67,0.04)]",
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

export function StudentPaletteScope({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("text-[var(--student-navy)]", className)} style={studentPaletteStyle}>
      {children}
    </div>
  );
}

export function StudentChip({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: "neutral" | "blue" | "red";
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-tight",
        tone === "blue" &&
          "border-[var(--student-blue)]/15 bg-[var(--student-blue-soft)] text-[var(--student-blue)]",
        tone === "red" &&
          "border-[var(--student-red)]/20 bg-[var(--student-red-soft)] text-[var(--student-red)]",
        tone === "neutral" &&
          "border-[var(--student-border)] bg-[var(--student-white)] text-[var(--student-navy)]",
      )}
    >
      {label}
    </span>
  );
}
