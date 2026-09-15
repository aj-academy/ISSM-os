import Link from "next/link";
import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseMappingQuery } from "@/lib/mapping-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listFacultyAssignments } from "@/server/services/academic-mapping/assignments";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { EndAssignmentButton } from "@/components/academic-mapping/end-assignment-button";

export const dynamic = "force-dynamic";

export default async function FacultyMappingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const params = await searchParams;
  const query = parseMappingQuery(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: Record<string, unknown>[] = [];
  let total = 0;
  const options = await listAcademicSelectOptions();

  if (configured) {
    try {
      const list = await listFacultyAssignments(query);
      items = list.items as Record<string, unknown>[];
      total = list.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Mappings could not be loaded.";
    }
  }

  const pageCount = Math.max(1, Math.ceil(total / query.pageSize));

  return (
    <DashboardShell
      title="Faculty-class mappings"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="mappings" />}
    >
      <div className="space-y-6">
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>Database is not configured</CardTitle>
              <CardDescription>Faculty assignments are security data. Connect Supabase before creating them.</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {loadError ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to load mappings</CardTitle>
              <CardDescription>{loadError}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Active and historical assignments</CardTitle>
            <CardDescription>Server-side filters. Ending an assignment keeps the history row.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form className="grid gap-3 md:grid-cols-4">
              <select name="status" defaultValue={query.status} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                <option value="ACTIVE">Active</option>
                <option value="ENDED">Ended</option>
                <option value="ALL">All</option>
              </select>
              <select name="programmeId" defaultValue={query.programmeId ?? ""} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                <option value="">All programmes</option>
                {options.programmes.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
              <select name="facultyProfileId" defaultValue={query.facultyProfileId ?? ""} className="h-10 rounded-md border border-input bg-background px-3 text-sm">
                <option value="">All faculty</option>
                {options.faculty.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
              <Button type="submit" variant="secondary">Apply filters</Button>
            </form>

            {configured && items.length === 0 && !loadError ? (
              <p className="text-sm text-muted-foreground">No faculty assignments match this filter.</p>
            ) : null}

            {items.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[860px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Faculty</th>
                      <th className="py-2 pr-3 font-medium">Subject</th>
                      <th className="py-2 pr-3 font-medium">Class</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                      <th className="py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row) => (
                      <tr key={String(row.id)} className="border-b border-border/70">
                        <td className="py-3 pr-3">{String(row.faculty_label ?? "Faculty")}</td>
                        <td className="py-3 pr-3">{nested(row.subjects, "name")}</td>
                        <td className="py-3 pr-3">
                          {nested(row.programmes, "name")} / {nested(row.batches, "name")} / {nested(row.sections, "name")}
                        </td>
                        <td className="py-3 pr-3">{String(row.status)}</td>
                        <td className="py-3">
                          {row.status === "ACTIVE" ? <EndAssignmentButton id={String(row.id)} /> : "History kept"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="flex justify-between text-sm text-muted-foreground">
              <p>{total} record{total === 1 ? "" : "s"} · page {query.page} of {pageCount}</p>
              <div className="flex gap-2">
                <Button asChild size="sm" variant="outline" disabled={query.page <= 1}>
                  <Link href={`/academics/super-admin/mappings?page=${Math.max(1, query.page - 1)}&status=${query.status}`}>Previous</Link>
                </Button>
                <Button asChild size="sm" variant="outline" disabled={query.page >= pageCount}>
                  <Link href={`/academics/super-admin/mappings?page=${query.page + 1}&status=${query.status}`}>Next</Link>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Create mapping</CardTitle>
            <CardDescription>Archived masters cannot be selected. Inactive faculty cannot receive new assignments.</CardDescription>
          </CardHeader>
          <CardContent>
            <AssignmentForm options={options} />
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}

function nested(value: unknown, key: string) {
  if (value && typeof value === "object" && key in value) {
    return String((value as Record<string, unknown>)[key] ?? "—");
  }
  return "—";
}
