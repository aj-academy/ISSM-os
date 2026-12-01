import { AdmissionsProgressLoader } from "@/components/admissions/ui";

/** Bulk upload / lead imports — green progress bar only (no spin). */
export default function AdmissionsImportsLoading() {
  return (
    <AdmissionsProgressLoader
      label="Loading Lead Imports…"
      detail="Preparing bulk upload workspace."
      fullScreen
    />
  );
}
