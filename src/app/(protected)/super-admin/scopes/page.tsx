import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/academic/fields";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listCoordinatorScopes } from "@/server/services/academic-mapping/scopes";
import { assignScopeAction } from "@/server/actions/academic-mapping";

export const dynamic = "force-dynamic";

export default async function CoordinatorScopesPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let coordinators: Array<{ id: string; user_id: string; users?: { full_name?: string; email?: string } | Array<{ full_name?: string; email?: string }> }> = [];
  let scopes: Array<{ id: string; user_role_id: string; programme_id: string | null; batch_id: string | null; semester_id: string | null; section_id: string | null }> = [];
  const options = await listAcademicSelectOptions();

  if (configured) {
    try {
      const result = await listCoordinatorScopes();
      coordinators = result.coordinators as typeof coordinators;
      scopes = result.scopes as typeof scopes;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Coordinator scopes could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Coordinator scopes"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="scopes" />}
    >
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Assigned scopes</CardTitle>
            <CardDescription>
              Programme-only scope covers all descendants. Section scope is that section only.
              Contradictory hierarchies are rejected.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!configured ? <p className="text-sm text-muted-foreground">Database is not configured.</p> : null}
            {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
            {configured && scopes.length === 0 && !loadError ? (
              <p className="text-sm text-muted-foreground">No coordinator scopes assigned yet.</p>
            ) : null}
            {scopes.length > 0 ? (
              <ul className="space-y-2 text-sm">
                {scopes.map((scope) => (
                  <li key={scope.id} className="rounded-md border border-border p-3">
                    Role {scope.user_role_id.slice(0, 8)} · programme {scope.programme_id?.slice(0, 8)}
                    {scope.batch_id ? ` · batch ${scope.batch_id.slice(0, 8)}` : " · all batches"}
                    {scope.section_id ? ` · section ${scope.section_id.slice(0, 8)}` : ""}
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Assign scope</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              action={async (formData) => {
                "use server";
                await assignScopeAction(formData);
              }}
              className="grid gap-3 sm:grid-cols-2"
            >
              <Field name="userRoleId" label="Coordinator role assignment">
                <select id="userRoleId" name="userRoleId" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Select…</option>
                  {coordinators.map((row) => {
                    const user = Array.isArray(row.users) ? row.users[0] : row.users;
                    return (
                      <option key={row.id} value={row.id}>
                        {user?.full_name ?? row.user_id} ({user?.email ?? "coordinator"})
                      </option>
                    );
                  })}
                </select>
              </Field>
              <Field name="programmeId" label="Programme">
                <select id="programmeId" name="programmeId" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">Select…</option>
                  {options.programmes.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <Field name="batchId" label="Batch (optional)">
                <select id="batchId" name="batchId" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">All batches in programme</option>
                  {options.batches.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <Field name="semesterId" label="Semester (optional)">
                <select id="semesterId" name="semesterId" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">All semesters in programme</option>
                  {options.semesters.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <Field name="sectionId" label="Section (optional)">
                <select id="sectionId" name="sectionId" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                  <option value="">All sections in selected batch/semester</option>
                  {options.sections.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Button type="submit">Assign scope</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
