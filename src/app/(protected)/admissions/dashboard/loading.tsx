import {
  AdmissionsSkeletonPageHeader,
  AdmissionsSkeletonPanel,
  AdmissionsSkeletonStatRow,
} from "@/components/admissions/ui";

/**
 * Dashboard content skeleton — sidebar remains via admissions layout.
 */
export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading admissions dashboard">
      <AdmissionsSkeletonPageHeader />
      <AdmissionsSkeletonStatRow count={4} />
      <AdmissionsSkeletonStatRow count={5} className="lg:grid-cols-5" />
      <div className="grid gap-4 xl:grid-cols-12">
        <div className="xl:col-span-8">
          <AdmissionsSkeletonPanel />
        </div>
        <div className="xl:col-span-4">
          <AdmissionsSkeletonPanel />
        </div>
      </div>
      <AdmissionsSkeletonPanel />
      <span className="sr-only">Loading admissions dashboard</span>
    </div>
  );
}
