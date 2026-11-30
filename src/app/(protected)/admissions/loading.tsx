import { AdmissionsLoadingState } from "@/components/admissions/ui";

/**
 * Main-content-only loading for Admissions routes.
 * The persistent admissions layout keeps the sidebar mounted.
 * Centered red spinner — no card/skeleton chrome.
 */
export default function AdmissionsLoading() {
  return <AdmissionsLoadingState label="Loading admissions…" fullScreen />;
}
