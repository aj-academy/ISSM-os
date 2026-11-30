import { AdmissionsLoadingState } from "@/components/admissions/ui";

export default function AdmissionsLeadsLoading() {
  return (
    <div aria-busy="true">
      <AdmissionsLoadingState label="Loading Lead Desk…" className="min-h-[28rem]" />
    </div>
  );
}
