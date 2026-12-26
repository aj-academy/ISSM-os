import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { PendingMappingsDeskTable } from "@/components/academics/desk/pending-mappings-desk-table";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listPendingImportMappings } from "@/server/services/academic-mapping/pending-mapping";

export const dynamic = "force-dynamic";

export default async function PendingMappingsPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: Awaited<ReturnType<typeof listPendingImportMappings>> = [];

  if (configured) {
    try {
      rows = await listPendingImportMappings();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Pending mappings could not be loaded.";
    }
  }

  const deskRows = rows.map((row) => {
    const identity = row.normalized_payload?.identity;
    const mapping = row.normalized_payload?.pendingAcademicMapping;
    return {
      id: row.id,
      studentLabel: `${identity?.registerNumber ?? "—"} · ${identity?.fullName ?? "—"}`,
      placementLabel: [
        mapping?.programmeCode,
        mapping?.batchName,
        mapping?.semesterName,
        mapping?.sectionName,
      ]
        .filter(Boolean)
        .join(" / "),
    };
  });

  return (
    <AcademicsDeskPageChrome
      title="Pending Mappings"
      backFallbackHref={academicsPath("/academics/admin")}
    >
      <div className="space-y-3">
        <p className="m-0 text-[13px] text-[var(--issm-muted)]">
          Pending academic placements from student imports waiting to be applied.
        </p>

        <AcademicsDeskKpiChips
          items={[{ key: "pending", label: "Pending", value: configured ? rows.length : null }]}
          unavailable={!configured}
          ariaLabel="Pending mapping counts"
        />

        {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && !loadError ? <PendingMappingsDeskTable rows={deskRows} /> : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
