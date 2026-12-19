import { AdmissionsRoutePending } from "@/components/admissions/ui";

/**
 * Soft main-content pending for Admissions soft-nav.
 * Sidebar stays mounted; avoid a blank full-viewport spinner.
 */
export default function AdmissionsLoading() {
  return <AdmissionsRoutePending label="Opening…" />;
}
