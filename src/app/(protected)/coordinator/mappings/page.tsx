import { AssignmentForm } from "@/components/academic-mapping/placement-form";
import { EndAssignmentButton } from "@/components/academic-mapping/end-assignment-button";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { RoleNav } from "@/components/layout/role-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseMappingQuery } from "@/lib/mapping-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listFacultyAssignments } from "@/server/services/academic-mapping/assignments";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";

export const dynamic = "force-dynamic";

export default async function CoordinatorMappingsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const query = parseMappingQuery(await searchParams);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: Record<string, unknown>[] = [];
  const options = await listAcademicSelectOptions();

  if (configured) {
    try {
      const list = await listFacultyAssignments(query);
      items = list.items as Record<string, unknown>[];
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Mappings could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Scoped faculty mappings"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      nav={
        <RoleNav current="mappings" links={coordinatorNavLinks} />
      }
    >
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Assignments in your scope</CardTitle>
            <CardDescription>Create and end mappings only where coordinator scope allows.</CardDescription>
          </CardHeader>
          <CardContent>
            {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
            {configured && items.length === 0 && !loadError ? (
              <p className="text-sm text-muted-foreground">No mappings are visible in your scope.</p>
            ) : null}
            {items.map((row) => (
              <div key={String(row.id)} className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-3 text-sm">
                <p>
                  {String(row.faculty_label ?? "Faculty")} · {nested(row.subjects, "name")} · {nested(row.sections, "name")} · {String(row.status)}
                </p>
                {row.status === "ACTIVE" ? <EndAssignmentButton id={String(row.id)} /> : null}
              </div>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Create in-scope mapping</CardTitle>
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
