import { AdmissionsLoadingState } from "@/components/admissions/ui";

/**
 * Dashboard content loading — shared red spinner (sidebar stays via admissions layout).
 */
export default function Loading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-4 py-10" aria-busy="true">
      <AdmissionsLoadingState label="Loading Dashboard…" className="min-h-[28rem]" />
    </div>
  );
}
