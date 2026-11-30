import { AdmissionsProgressLoader } from "@/components/admissions/ui";

/**
 * Dashboard load — pink progress bar aligned to the top (no middle jump).
 */
export default function Loading() {
  return (
    <div className="issm-adm-dashboard-frame">
      <AdmissionsProgressLoader
        label="Loading admissions dashboard…"
        detail="Pipeline KPIs and charts are preparing."
        tone="brand"
        align="center"
        fullScreen
      />
    </div>
  );
}
