import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PlacementAcademicReadinessTable } from "@/components/academic/placement-academic-readiness-table";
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
    <div className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Placement Data</h1>
        <p className="mt-1 text-[13px] text-[var(--issm-muted)]">
          Academics is the source of truth. This page shows which student academic records are complete
          for the Placement module to read — it does not copy students into a second database.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Academic readiness for Placement</CardTitle>
          <CardDescription>
            {configured
              ? `${readyCount} of ${rows.length} active enrolments are complete.`
              : "Connect Supabase to review readiness."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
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
        </CardContent>
      </Card>
    </div>
  );
}
