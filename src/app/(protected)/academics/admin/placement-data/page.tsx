import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { PlacementAcademicReadinessTable } from "@/components/academic/placement-academic-readiness-table";
import { adminPlacementSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listPlacementAcademicReadiness,
  type PlacementAcademicReadinessRow,
} from "@/server/services/academic-mapping/placement-readiness";

export const dynamic = "force-dynamic";

export default async function PlacementDataPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: PlacementAcademicReadinessRow[] = [];

  if (configured) {
    try {
      rows = await listPlacementAcademicReadiness();
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Placement academic data could not be loaded.";
    }
  }

  const readyCount = rows.filter((row) => row.placementDataStatus === "Ready").length;

  return (
    <AcademicsDeskPageChrome
      title="Placement Data"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminPlacementSubnav()}
      subnavAriaLabel="Placement"
    >
      <div className="space-y-4">
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Academics is the source of truth. This page shows which student academic records are complete
          for the Placement module to read — it does not copy students into a second database.
        </p>

        <AcademicsDeskKpiChips
          items={[
            { key: "ready", label: "Ready", value: configured ? readyCount : null },
            { key: "total", label: "Enrolments", value: configured ? rows.length : null },
          ]}
          unavailable={!configured}
          ariaLabel="Placement readiness counts"
        />

        {!configured ? (
          <p className="text-sm text-muted-foreground">Database is not configured.</p>
        ) : null}
        {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
        {configured && !loadError && rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No active student enrolments yet. Assign programme, batch, semester and section first.
          </p>
        ) : null}
        {rows.length > 0 ? <PlacementAcademicReadinessTable rows={rows} /> : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
