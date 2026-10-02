import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsApplicationsLoading() {
  return (
    <AdmissionsPageSkeleton
      label="Loading Applications"
      showStats={false}
      showTable
    />
  );
}
