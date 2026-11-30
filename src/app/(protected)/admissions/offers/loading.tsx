import { AdmissionsLoadingState } from "@/components/admissions/ui";

export default function AdmissionsOffersLoading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-4 py-10">
      <AdmissionsLoadingState label="Loading offers…" />
    </div>
  );
}
