import { AdmissionsProgressLoader } from "@/components/admissions/ui";

/** Import batch detail — green progress bar only (no spin). */
export default function AdmissionsImportBatchLoading() {
  return (
    <AdmissionsProgressLoader
      label="Loading import batch…"
      detail="Fetching validation and import progress."
      fullScreen
    />
  );
}
