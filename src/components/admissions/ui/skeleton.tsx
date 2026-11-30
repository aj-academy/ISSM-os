import type { ReactNode } from "react";
import { IssmSpinner } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("issm-adm-skeleton", className)} aria-hidden />;
}

/** Single skeleton bar/block. */
export function AdmissionsSkeleton({ className }: { className?: string }) {
  return <SkeletonBlock className={className} />;
}

export function AdmissionsSkeletonPageHeader({ className }: { className?: string }) {
  return (
    <div className={cn("mb-5 space-y-2 border-b border-[var(--issm-line)] pb-3", className)}>
      <div className="flex items-center gap-2">
        <IssmSpinner />
        <SkeletonBlock className="h-5 w-48" />
      </div>
      <SkeletonBlock className="issm-adm-skeleton-soft h-3 w-72 max-w-full" />
    </div>
  );
}

export function AdmissionsSkeletonStatRow({
  count = 4,
  className,
}: {
  count?: number;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-3 sm:grid-cols-2 lg:grid-cols-4", className)}>
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] px-3 py-3 shadow-[var(--issm-shadow-soft)]"
        >
          <SkeletonBlock className="issm-adm-skeleton-soft h-2.5 w-20" />
          <SkeletonBlock className="mt-3 h-6 w-14" />
        </div>
      ))}
    </div>
  );
}

export function AdmissionsSkeletonTable({
  rows = 6,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] shadow-[var(--issm-shadow-soft)]",
        className,
      )}
    >
      <div className="border-b border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2">
        <div className="flex gap-4">
          <SkeletonBlock className="h-3 w-16" />
          <SkeletonBlock className="h-3 w-24" />
          <SkeletonBlock className="h-3 w-20" />
          <SkeletonBlock className="ml-auto h-3 w-14" />
        </div>
      </div>
      <ul className="m-0 list-none space-y-0 p-0">
        {Array.from({ length: rows }).map((_, index) => (
          <li
            key={index}
            className="flex items-center gap-4 border-t border-[var(--issm-line)] px-3 py-2.5 first:border-t-0"
          >
            <SkeletonBlock className="h-3 w-28" />
            <SkeletonBlock className="issm-adm-skeleton-soft h-3 w-20" />
            <SkeletonBlock className="issm-adm-skeleton-soft h-3 w-16" />
            <SkeletonBlock className="ml-auto h-3 w-12" />
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AdmissionsSkeletonPanel({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4 shadow-[var(--issm-shadow-soft)]",
        className,
      )}
    >
      <SkeletonBlock className="h-4 w-40" />
      <SkeletonBlock className="issm-adm-skeleton-soft mt-3 h-3 w-full" />
      <SkeletonBlock className="issm-adm-skeleton-soft mt-2 h-3 w-4/5 max-w-md" />
      <SkeletonBlock className="mt-4 h-24 w-full" />
    </div>
  );
}

/** Route-level admissions loading composition (layout-stable, no fake content). */
export function AdmissionsPageSkeleton({
  showStats = true,
  showTable = true,
  showPanel = false,
  className,
  label = "Loading Admissions",
}: {
  showStats?: boolean;
  showTable?: boolean;
  showPanel?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <div
      className={cn("space-y-5", className)}
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      <AdmissionsSkeletonPageHeader />
      {showStats ? <AdmissionsSkeletonStatRow /> : null}
      {showPanel ? <AdmissionsSkeletonPanel /> : null}
      {showTable ? <AdmissionsSkeletonTable /> : null}
      <span className="sr-only">{label}</span>
    </div>
  );
}

export function AdmissionsSkeletonList({
  rows = 4,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <ul className={cn("m-0 space-y-2 p-0", className)}>
      {Array.from({ length: rows }).map((_, index) => (
        <li
          key={index}
          className="flex list-none items-center justify-between gap-3 rounded border border-[var(--issm-line)] px-3 py-2"
        >
          <SkeletonBlock className="h-3 w-40" />
          <SkeletonBlock className="issm-adm-skeleton-soft h-3 w-10" />
        </li>
      ))}
    </ul>
  );
}

/** Escape hatch for custom skeleton layouts. */
export function AdmissionsSkeletonFrame({
  children,
  className,
  label = "Loading",
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <div className={className} role="status" aria-busy="true" aria-label={label}>
      {children}
      <span className="sr-only">{label}</span>
    </div>
  );
}
