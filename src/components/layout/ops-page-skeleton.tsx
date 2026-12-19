import type { ReactNode } from "react";
import { AcademicsRouteLoading } from "@/components/academics/desk/academics-route-loading";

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

/**
 * Academics ops route skeletons — Admissions brand progress bar
 * (same lifecycle as AdmissionsProgressLoader on route transitions).
 */
export function OpsListPageSkeleton({
  title = "Loading",
  className,
}: {
  title?: string;
  rows?: number;
  className?: string;
}) {
  return <AcademicsRouteLoading title={title} className={className} />;
}

export function OpsDashboardSkeleton({
  title = "Loading dashboard",
  className,
}: {
  title?: string;
  cards?: number;
  className?: string;
}) {
  return <AcademicsRouteLoading title={title} className={className} />;
}

export function OpsReportSkeleton({
  title = "Loading report",
  className,
}: {
  title?: string;
  className?: string;
}) {
  return <AcademicsRouteLoading title={title} className={className} />;
}

export function OpsSkeletonFrame({
  label = "Loading",
  className,
}: {
  children?: ReactNode;
  label?: string;
  className?: string;
}) {
  return <AcademicsRouteLoading title={label} className={className} />;
}
