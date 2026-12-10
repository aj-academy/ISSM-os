import { AdmissionsProgressLoader } from "@/components/admissions/ui";

export default function Loading() {
  return (
    <AdmissionsProgressLoader
      label="Opening dashboard…"
      tone="brand"
      align="center"
      fullScreen
    />
  );
}
