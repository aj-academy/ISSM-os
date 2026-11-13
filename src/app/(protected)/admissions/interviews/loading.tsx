import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsInterviewsLoading() {
  return (
    <AdmissionsPageSkeleton label="Loading Interviews" showStats={false} showTable />
  );
}
