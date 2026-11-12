import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Responsive KPI strip — 2 → 3 → 4 → 6 columns across Prompt 02 breakpoints. */
export function AdmissionsKpiGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("issm-adm-kpi-grid", className)}>{children}</div>;
}

/** Responsive two-column form layout that collapses cleanly on phones. */
export function AdmissionsFormGrid({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn("issm-adm-form-grid", className)}>{children}</div>;
}
