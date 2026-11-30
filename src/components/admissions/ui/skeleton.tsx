import type { ReactNode } from "react";
import { AdmissionsLoadingState } from "@/components/admissions/ui/empty-state";
import { cn } from "@/lib/utils";

function Circular({ label, className }: { label: string; className?: string }) {
  return <AdmissionsLoadingState label={label} className={cn("min-h-[28rem]", className)} />;
}

/** @deprecated Use AdmissionsLoadingState. Renders the Lead Desk circular loader. */
export function AdmissionsSkeleton({ className }: { className?: string }) {
  return <Circular label="Loading…" className={cn("min-h-0", className)} />;
}

export function AdmissionsSkeletonPageHeader({ className }: { className?: string }) {
  return <Circular label="Loading…" className={className} />;
}

export function AdmissionsSkeletonStatRow({ className }: { count?: number; className?: string }) {
  return <Circular label="Loading…" className={className} />;
}

export function AdmissionsSkeletonTable({ className }: { rows?: number; className?: string }) {
  return <Circular label="Loading…" className={className} />;
}

export function AdmissionsSkeletonPanel({ className }: { className?: string }) {
  return <Circular label="Loading…" className={className} />;
}

export function AdmissionsPageSkeleton({
  className,
  label = "Loading Admissions",
}: {
  showStats?: boolean;
  showTable?: boolean;
  showPanel?: boolean;
  className?: string;
  label?: string;
}) {
  const text = label.endsWith("…") || label.endsWith("...") ? label.replace(/\.\.\.$/, "…") : `${label}…`;
  return <AdmissionsLoadingState label={text} className={cn("min-h-[28rem]", className)} />;
}

export function AdmissionsSkeletonList({ className }: { rows?: number; className?: string }) {
  return <Circular label="Loading…" className={className} />;
}

export function AdmissionsSkeletonFrame({
  className,
  label = "Loading",
}: {
  children?: ReactNode;
  className?: string;
  label?: string;
}) {
  const text = label.endsWith("…") ? label : `${label}…`;
  return <AdmissionsLoadingState label={text} className={cn("min-h-[28rem]", className)} />;
}
