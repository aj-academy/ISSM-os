import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsLeadsLoading() {
  return (
    <AdmissionsPageSkeleton
      label="Loading Lead Command Desk"
      showStats={false}
      showTable
    />
  );
}
