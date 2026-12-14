"use client";

import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const FIELD_LABEL_GREY = "#f3f4f6";

export function AcademicsDeskInlineField({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "flex min-h-10 min-w-[14rem] w-full items-stretch overflow-visible rounded-[2px] border border-[var(--issm-line)] bg-white sm:flex-1 sm:min-w-[16rem]",
        className,
      )}
    >
      <span
        className="inline-flex shrink-0 items-center gap-1.5 rounded-l-[2px] border-r border-[var(--issm-line)] px-2.5 text-[11px] font-semibold text-[var(--issm-muted)]"
        style={{ backgroundColor: FIELD_LABEL_GREY }}
      >
        {label}
        <span aria-hidden className="font-normal text-[var(--issm-line)]">
          |
        </span>
      </span>
      <div className="min-w-0 flex-1 overflow-visible bg-white">{children}</div>
    </div>
  );
}

/** Match Lead Desk / IssmDataTable control font. */
export const academicsDeskSelectClass =
  "lead-desk-select h-10 w-full min-w-[11rem] cursor-pointer appearance-none rounded-[2px] border-0 bg-transparent bg-[length:12px] bg-[right_0.55rem_center] bg-no-repeat px-2.5 pr-7 font-sans text-[0.875rem] font-medium leading-normal text-[var(--issm-ink)] outline-none [text-overflow:clip] [background-image:url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 viewBox=%220 0 24 24%22 fill=%22none%22 stroke=%22%236b7280%22 stroke-width=%222.5%22%3E%3Cpath d=%22m6 9 6 6 6-6%22/%3E%3C/svg%3E')]";

export type AcademicsDeskFilterOption = { value: string; label: string };

/**
 * Compact horizontal filter toolbar matching Lead Desk date-range bar chrome.
 * Wire only filters the underlying query already supports.
 */
export function AcademicsDeskFilterBar({
  fields,
  busy = false,
  onGo,
  filtersSlot = null,
  className,
}: {
  fields: ReactNode;
  busy?: boolean;
  onGo?: () => void;
  filtersSlot?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "lead-desk-date-range flex flex-col gap-2 rounded-[2px] border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-2.5 sm:flex-row sm:flex-wrap sm:items-center",
        className,
      )}
      data-testid="academics-desk-filter-bar"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        {fields}
      </div>
      <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
        {onGo ? (
          <Button
            type="button"
            size="compact"
            disabled={busy}
            onClick={onGo}
            className="h-10 min-w-[4.5rem] rounded-[2px]"
          >
            Go
          </Button>
        ) : null}
        {filtersSlot ? (
          <div className="flex min-w-0 flex-1 sm:flex-none [&_button]:h-10">{filtersSlot}</div>
        ) : null}
      </div>
    </div>
  );
}
