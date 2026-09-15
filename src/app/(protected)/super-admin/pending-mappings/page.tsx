import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="pending" />}
    >
      <Card>
        <CardHeader>
          <CardTitle>Imported students with pending placement</CardTitle>
          <CardDescription>
            Phase 4 stored validated academic columns as pending mapping. Apply one row at a time
            after reviewing the resolved masters. Applying twice does not create a second enrolment.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!configured ? (
            <p className="text-sm text-muted-foreground">Database is not configured.</p>
          ) : null}
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
          {configured && rows.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">No pending academic mappings.</p>
          ) : null}
          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Student</th>
                    <th className="py-2 pr-3 font-medium">Resolved placement</th>
                    <th className="py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const identity = row.normalized_payload?.identity;
                    const mapping = row.normalized_payload?.pendingAcademicMapping;
                    return (
                      <tr key={row.id} className="border-b border-border/70">
                        <td className="py-3 pr-3">
                          {identity?.registerNumber} · {identity?.fullName ?? "—"}
                        </td>
                        <td className="py-3 pr-3">
                          {mapping?.programmeCode} / {mapping?.batchName} / {mapping?.semesterName} /{" "}
                          {mapping?.sectionName}
                        </td>
                        <td className="py-3">
                          <ApplyPendingButton rowId={row.id} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
