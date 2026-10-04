import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsApplicationDetailLoading() {
  return (
    <AdmissionsPageSkeleton
      label="Loading application workspace"
      showStats
      showTable={false}
      showPanel
    />
  );
}
