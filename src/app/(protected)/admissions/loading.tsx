import { AdmissionsLoadingState } from "@/components/admissions/ui";

/**
 * Main-content-only loading for Admissions routes.
 * The persistent admissions layout keeps the sidebar mounted.
 */
export default function AdmissionsLoading() {
  return <AdmissionsLoadingState label="Loading admissions…" className="min-h-[28rem]" />;
}
