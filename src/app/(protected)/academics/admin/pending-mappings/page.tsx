import { DashboardShell } from "@/components/layout/dashboard-shell";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listPendingImportMappings } from "@/server/services/academic-mapping/pending-mapping";
import { ApplyPendingButton } from "@/components/academic-mapping/apply-pending-button";

export const dynamic = "force-dynamic";

export default async function PendingMappingsPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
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
    <DashboardShell
      title="Pending academic mappings"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="pending"
    >
      <div className="space-y-3 text-sm">
        <div className="space-y-1">
          <h2 className="academic-section-title">Imported students with pending placement</h2>
          <p className="text-sm text-muted-foreground">
            Apply one row at a time after reviewing the resolved masters. Applying twice does not
            create a second enrolment.
          </p>
        </div>
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-muted-foreground">No pending academic mappings.</p>
        ) : null}
        {rows.length > 0 ? (
          <div className="academic-table-wrap scrollbar-hidden">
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
    </DashboardShell>
  );
}
