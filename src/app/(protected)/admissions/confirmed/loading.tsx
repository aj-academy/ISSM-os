import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsConfirmedLoading() {
  return (
    <AdmissionsPageSkeleton label="Loading Confirmed" showStats={false} showTable />
  );
}
