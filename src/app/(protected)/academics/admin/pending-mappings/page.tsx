import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listPendingImportMappings } from "@/server/services/academic-mapping/pending-mapping";
import { ApplyPendingButton } from "@/components/academic-mapping/apply-pending-button";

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

  return (
      <div className="space-y-3">
        <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
          <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Assignments</h1>
          <p className="text-[13px] text-[var(--issm-muted)]">
            Pending academic placements from student imports waiting to be applied.
          </p>
        </div>
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-muted-foreground">No pending academic mappings.</p>
        ) : null}
        {rows.length > 0 ? (
          <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
            <table className="academic-table min-w-[720px]">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Resolved placement</th>
                  <th className="academic-col-actions w-[120px]">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const identity = row.normalized_payload?.identity;
                  const mapping = row.normalized_payload?.pendingAcademicMapping;
                  return (
                    <tr key={row.id}>
                      <td>
                        {identity?.registerNumber} · {identity?.fullName ?? "—"}
                      </td>
                      <td className="max-w-[360px] truncate">
                        {mapping?.programmeCode} / {mapping?.batchName} / {mapping?.semesterName} /{" "}
                        {mapping?.sectionName}
                      </td>
                      <td className="academic-col-actions">
                        <ApplyPendingButton rowId={row.id} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
  );
}
