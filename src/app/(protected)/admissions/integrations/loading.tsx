import { AdmissionsPageSkeleton } from "@/components/admissions/ui";

export default function AdmissionsIntegrationsLoading() {
  return (
    <AdmissionsPageSkeleton label="Loading Integrations" showStats={false} showTable={false} />
  );
}
