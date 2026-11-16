import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsCounsellingLoading() {
  return (
    <AdmissionsPageSkeleton label="Loading Counselling" showStats={false} showTable />
  );
}
