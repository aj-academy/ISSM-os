import { AdmissionsLoadingState } from "@/components/admissions/ui";

/**
 * Main-content-only loading for Admissions routes.
 * The persistent admissions layout keeps the sidebar mounted.
 * Shared red spinner — no card/skeleton chrome behind it.
 */
export default function AdmissionsLoading() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center px-4 py-10">
      <AdmissionsLoadingState label="Loading admissions…" />
    </div>
  );
}
