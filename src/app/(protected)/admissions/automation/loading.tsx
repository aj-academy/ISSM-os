import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsAutomationLoading() {
  return (
    <AdmissionsPageSkeleton label="Loading Automation" showStats={false} showTable={false} />
  );
}
