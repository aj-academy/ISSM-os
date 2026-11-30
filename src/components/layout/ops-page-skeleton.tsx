import type { ReactNode } from "react";
import { IssmLoader } from "@/components/ux/issm-loader";
import { cn } from "@/lib/utils";

/** Turn a route title into the Lead Desk label style. */
export function circularLoaderLabel(title: string): string {
  const trimmed = title.trim();
  if (!trimmed) return "Loading…";
  const withEllipsis = trimmed.endsWith("…") ? trimmed : trimmed.replace(/\.\.\.$/, "…");
  if (/^loading\b/i.test(withEllipsis)) {
    return withEllipsis.endsWith("…") ? withEllipsis : `${withEllipsis}…`;
  }
  return `Loading ${withEllipsis}…`;
}

function RouteCircularLoader({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  return (
    <IssmLoader
      variant="section"
      label={circularLoaderLabel(title)}
      className={cn("min-h-[28rem]", className)}
    />
  );
}

export function OpsListPageSkeleton({
  title = "Loading",
  className,
}: {
  title?: string;
  rows?: number;
  className?: string;
}) {
  return <RouteCircularLoader title={title} className={className} />;
}

export function OpsDashboardSkeleton({
  title = "Loading dashboard",
  className,
}: {
  title?: string;
  cards?: number;
  className?: string;
}) {
  return <RouteCircularLoader title={title} className={className} />;
}

export function OpsReportSkeleton({
  title = "Loading report",
  className,
}: {
  title?: string;
  className?: string;
}) {
  return <RouteCircularLoader title={title} className={className} />;
}

export function OpsSkeletonFrame({
  label = "Loading",
  className,
}: {
  children?: ReactNode;
  label?: string;
  className?: string;
}) {
  return <RouteCircularLoader title={label} className={className} />;
}
