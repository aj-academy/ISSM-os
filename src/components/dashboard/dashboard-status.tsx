import { OpsDashboardSkeleton } from "@/components/layout/ops-page-skeleton";

/** Shared fallback replacing blank “Loading...” text screens. */
export function DashboardLoading({ label }: { label: string }) {
  return <OpsDashboardSkeleton title={label.replace(/\.\.\.$/, "") || "Loading"} />;
}

export function DashboardError({ message }: { message: string }) {
  return <p className="text-sm text-destructive">{message}</p>;
}

export function DashboardUnconfigured() {
  return <p className="text-sm text-muted-foreground">Database is not configured.</p>;
}
