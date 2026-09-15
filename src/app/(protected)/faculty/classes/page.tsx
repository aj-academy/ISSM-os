import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { facultyNavLinks } from "@/components/layout/app-nav-links";
import { RoleNav } from "@/components/layout/role-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listOwnFacultyAssignmentsLabeled } from "@/server/services/academic-mapping/assignments";

export const dynamic = "force-dynamic";

export default async function FacultyClassesPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: Record<string, unknown>[] = [];

  if (configured) {
    try {
      rows = (await listOwnFacultyAssignmentsLabeled()) as Record<string, unknown>[];
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your classes could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My classes"
      roleLabel="Faculty"
      userName={session.user.full_name}
      nav={<RoleNav current="classes" links={facultyNavLinks} />}
    >
      <Card>
        <CardHeader>
          <CardTitle>Active assignments</CardTitle>
          <CardDescription>
            These come only from ACTIVE faculty_assignments. This is not a timetable.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {!configured ? <p className="text-sm text-muted-foreground">Database is not configured.</p> : null}
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
          {configured && rows.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">Class mapping not assigned yet.</p>
          ) : null}
          {rows.map((row) => (
            <Link
              key={String(row.id)}
              href={`/academics/faculty/classes/${String(row.id)}`}
              className="block rounded-md border border-border p-3 text-sm hover:bg-secondary"
            >
              <p className="font-medium">{nameOf(row.subjects)}</p>
              <p className="text-muted-foreground">
                {nameOf(row.programmes)} · {nameOf(row.batches)} · {nameOf(row.semesters)} · {nameOf(row.sections)}
              </p>
            </Link>
          ))}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}
