import { OpsDashboardSkeleton } from "@/components/layout/ops-page-skeleton";

/** Content-slot skeleton only — persistent Super Admin shell stays mounted. */
export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading Super Admin">
      <OpsDashboardSkeleton title="Super Admin" />
    </div>
  );
}
