import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FacultyCoordinatorAddPanel } from "@/components/academic/faculty-coordinator-add-panel";
import { Field } from "@/components/academic/fields";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listFacultyCoordinatorCandidates } from "@/server/services/academic-mapping/coordinators";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listCoordinatorScopes } from "@/server/services/academic-mapping/scopes";
import { assignScopeAction } from "@/server/actions/academic-mapping";

export const dynamic = "force-dynamic";

export default async function CoordinatorScopesPage() {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let coordinators: Array<{
    id: string;
    user_id: string;
    users?: { full_name?: string; email?: string } | Array<{ full_name?: string; email?: string }>;
  }> = [];
  let scopes: Array<{
    id: string;
    user_role_id: string;
    programme_id: string | null;
    batch_id: string | null;
    semester_id: string | null;
    section_id: string | null;
  }> = [];
  const options = await listAcademicSelectOptions();
  let candidates: Array<{ id: string; full_name: string; email: string }> = [];

  if (configured) {
    try {
      const result = await listCoordinatorScopes();
      coordinators = result.coordinators as typeof coordinators;
      scopes = result.scopes as typeof scopes;
      candidates = await listFacultyCoordinatorCandidates();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Staff access could not be loaded.";
    }
  }

  const coordinatorByRole = new Map(
    coordinators.map((row) => {
      const user = Array.isArray(row.users) ? row.users[0] : row.users;
      return [row.id, user?.full_name ?? user?.email ?? "Coordinator"] as const;
    }),
  );
  const programmeLabel = new Map(options.programmes.map((row) => [row.id, row.label]));
  const batchLabel = new Map(options.batches.map((row) => [row.id, row.label]));
  const semesterLabel = new Map(options.semesters.map((row) => [row.id, row.label]));
  const sectionLabel = new Map(options.sections.map((row) => [row.id, row.label]));

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">Staff Access</h1>
            <p className="mt-1 text-[13px] font-medium text-[var(--issm-ink)]">Academics team</p>
            <p className="mt-0.5 text-[13px] text-[var(--issm-muted)]">
              Academics Admin creates Faculty Coordinators here, then assigns programme scope. Faculty
              accounts stay under Faculty.
            </p>
          </div>
          <FacultyCoordinatorAddPanel candidates={candidates} />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Assigned access</CardTitle>
          <CardDescription>Current coordinator access by programme, batch, semester and section.</CardDescription>
        </CardHeader>
        <CardContent>
          {!configured ? <p className="text-sm text-muted-foreground">Database is not configured.</p> : null}
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
          {configured && scopes.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">No coordinator access assigned yet.</p>
          ) : null}
          {scopes.length > 0 ? (
            <ul className="space-y-2 text-sm">
              {scopes.map((scope) => (
                <li key={scope.id} className="rounded-md border border-border p-3">
                  <p className="font-medium text-[var(--issm-ink)]">
                    {coordinatorByRole.get(scope.user_role_id) ?? "Coordinator"}
                  </p>
                  <p className="text-[var(--issm-muted)]">
                    {programmeLabel.get(scope.programme_id ?? "") ?? "Programme"}
                    {scope.batch_id
                      ? ` · ${batchLabel.get(scope.batch_id) ?? "Batch"}`
                      : " · All batches"}
                    {scope.semester_id
                      ? ` · ${semesterLabel.get(scope.semester_id) ?? "Semester"}`
                      : " · All semesters"}
                    {scope.section_id
                      ? ` · ${sectionLabel.get(scope.section_id) ?? "Section"}`
                      : ""}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Assign access</CardTitle>
          <CardDescription>Choose a coordinator and the academic area they may manage.</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            action={async (formData) => {
              "use server";
              await assignScopeAction(formData);
            }}
            className="grid gap-3 sm:grid-cols-2"
          >
            <Field name="userRoleId" label="Coordinator">
              <select
                id="userRoleId"
                name="userRoleId"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Select coordinator</option>
                {coordinators.map((row) => {
                  const user = Array.isArray(row.users) ? row.users[0] : row.users;
                  return (
                    <option key={row.id} value={row.id}>
                      {user?.full_name ?? "Coordinator"}
                      {user?.email ? ` (${user.email})` : ""}
                    </option>
                  );
                })}
              </select>
            </Field>
            <Field name="programmeId" label="Programme">
              <select
                id="programmeId"
                name="programmeId"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Select programme</option>
                {options.programmes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="batchId" label="Batch (optional)">
              <select
                id="batchId"
                name="batchId"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All batches in programme</option>
                {options.batches.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="semesterId" label="Semester (optional)">
              <select
                id="semesterId"
                name="semesterId"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All semesters in programme</option>
                {options.semesters.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="sectionId" label="Section (optional)">
              <select
                id="sectionId"
                name="sectionId"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All sections in selected batch/semester</option>
                {options.sections.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Button type="submit">Assign access</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
