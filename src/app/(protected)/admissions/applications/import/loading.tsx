import { AdmissionsProgressLoader } from "@/components/admissions/ui";

/** Application bulk import — green progress bar only (no spin). */
export default function ApplicationsImportLoading() {
  return (
    <AdmissionsProgressLoader
      label="Loading application import…"
      detail="Preparing bulk upload workspace."
      fullScreen
    />
  );
}
