import { AdmissionsLoadingState, AdmissionsPageSkeleton } from "@/components/admissions/ui";

/**
 * Main-content-only loading for Admissions routes.
 * The persistent admissions layout keeps the sidebar mounted.
 */
export default function AdmissionsLoading() {
  return (
    <div className="relative min-h-[50vh]">
      <div className="pointer-events-none opacity-40" aria-hidden>
        <AdmissionsPageSkeleton label="Loading admissions" showStats showTable={false} showPanel />
      </div>
      <div className="absolute inset-0 flex items-center justify-center p-6">
        <AdmissionsLoadingState label="Loading admissions..." className="w-full max-w-sm shadow-sm" />
      </div>
    </div>
  );
}
