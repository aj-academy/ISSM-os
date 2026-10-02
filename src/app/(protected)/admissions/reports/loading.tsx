import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsReportsLoading() {
  return (
    <AdmissionsPageSkeleton
      label="Loading Admissions Reports"
      showStats
      showTable
    />
  );
}
