import {
  AdmissionsSkeletonPageHeader,
  AdmissionsSkeletonPanel,
  AdmissionsSkeletonStatRow,
} from "@/components/admissions/ui";

/** Dashboard loading — proves shared skeleton primitives without redesigning the page. */
export default function Loading() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading admissions dashboard">
      <AdmissionsSkeletonPageHeader />
      <AdmissionsSkeletonStatRow count={4} />
      <div className="grid gap-4 lg:grid-cols-2">
        <AdmissionsSkeletonPanel />
        <AdmissionsSkeletonPanel />
      </div>
    </div>
  );
}
