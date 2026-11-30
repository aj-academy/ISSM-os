import type { ReactNode } from "react";
import { IssmSpinner } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

function Block({ className }: { className?: string }) {
  return <div className={cn("issm-adm-skeleton", className)} aria-hidden />;
}

function LoadingTitle({ title }: { title: string }) {
  return (
    <div className="flex items-center gap-2">
      <IssmSpinner />
      <h1 className="m-0 text-xl font-semibold text-[var(--issm-ink)]">{title}</h1>
    </div>
  );
}

/** Page-shaped list skeleton: title, actions, filters, table — not a blank text loader. */
export function OpsListPageSkeleton({
  title = "Loading",
  rows = 8,
  className,
}: {
  title?: string;
  rows?: number;
  className?: string;
}) {
  return (
    <div
      className={cn("space-y-4", className)}
      role="status"
      aria-busy="true"
      aria-label={title}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-2">
          <LoadingTitle title={title} />
          <Block className="h-3 w-48" />
        </div>
        <div className="flex gap-2">
          <Block className="h-9 w-24" />
          <Block className="h-9 w-28" />
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <Block className="h-9 w-64 max-w-full" />
        <Block className="h-9 w-36" />
      </div>
      <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <div className="flex gap-4 border-b border-zinc-200 bg-zinc-50 px-3 py-2.5">
          <Block className="h-3 w-16" />
          <Block className="h-3 w-28" />
          <Block className="h-3 w-20" />
          <Block className="ml-auto h-3 w-14" />
        </div>
        <ul className="m-0 list-none p-0">
          {Array.from({ length: rows }).map((_, index) => (
            <li
              key={index}
              className="flex items-center gap-4 border-t border-zinc-100 px-3 py-3 first:border-t-0"
            >
              <Block className="h-3 w-28" />
              <Block className="issm-adm-skeleton-soft h-3 w-40" />
              <Block className="issm-adm-skeleton-soft h-3 w-20" />
              <Block className="ml-auto h-3 w-12" />
            </li>
          ))}
        </ul>
      </div>
      <span className="sr-only">{title}</span>
    </div>
  );
}

export function OpsDashboardSkeleton({
  title = "Loading dashboard",
  cards = 4,
  className,
}: {
  title?: string;
  cards?: number;
  className?: string;
}) {
  return (
    <div
      className={cn("space-y-4", className)}
      role="status"
      aria-busy="true"
      aria-label={title}
    >
        <div className="space-y-2">
        <LoadingTitle title={title} />
        <Block className="h-3 w-56" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: cards }).map((_, index) => (
          <div
            key={index}
            className="rounded-lg border border-zinc-200 bg-white p-3"
          >
            <Block className="issm-adm-skeleton-soft h-2.5 w-20" />
            <Block className="mt-3 h-7 w-14" />
          </div>
        ))}
      </div>
      <div className="issm-adm-skeleton h-48 rounded-lg border border-[var(--issm-line)]" />
      <span className="sr-only">{title}</span>
    </div>
  );
}

export function OpsReportSkeleton({
  title = "Loading report",
  className,
}: {
  title?: string;
  className?: string;
}) {
  return (
    <div
      className={cn("space-y-4", className)}
      role="status"
      aria-busy="true"
      aria-label={title}
    >
        <div className="space-y-2">
        <LoadingTitle title={title} />
        <Block className="h-3 w-64" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Block className="h-9 w-40" />
        <Block className="h-9 w-40" />
        <Block className="h-9 w-28" />
      </div>
      <div className="issm-adm-skeleton h-64 rounded-lg border border-[var(--issm-line)]" />
      <span className="sr-only">{title}</span>
    </div>
  );
}

export function OpsSkeletonFrame({
  children,
  label = "Loading",
  className,
}: {
  children: ReactNode;
  label?: string;
  className?: string;
}) {
  return (
    <div className={className} role="status" aria-busy="true" aria-label={label}>
      {children}
      <span className="sr-only">{label}</span>
    </div>
  );
}
