import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsMyWorkLoading() {
  return (
    <AdmissionsPageSkeleton
      label="Loading My Work"
      showStats={false}
      showTable
    />
  );
}
