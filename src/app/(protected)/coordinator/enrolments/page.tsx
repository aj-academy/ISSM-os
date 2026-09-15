import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { RoleNav } from "@/components/layout/role-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listScopedEnrolments } from "@/server/services/academic-mapping/enrolments";

export const dynamic = "force-dynamic";

export default async function CoordinatorEnrolmentsPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rows: Record<string, unknown>[] = [];

  if (configured) {
    try {
      rows = (await listScopedEnrolments()) as Record<string, unknown>[];
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Enrolments could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Scoped enrolments"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      nav={
        <RoleNav current="enrolments" links={coordinatorNavLinks} />
      }
    >
      <Card>
        <CardHeader>
          <CardTitle>Students in your academic scope</CardTitle>
          <CardDescription>RLS and server checks both limit this list. Programme B is not visible.</CardDescription>
        </CardHeader>
        <CardContent>
          {!configured ? <p className="text-sm text-muted-foreground">Database is not configured.</p> : null}
          {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
          {configured && rows.length === 0 && !loadError ? (
            <p className="text-sm text-muted-foreground">No enrolments are visible in your scope.</p>
          ) : null}
          {rows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Student</th>
                    <th className="py-2 pr-3 font-medium">Placement</th>
                    <th className="py-2 font-medium">Open</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const student = row.student_profiles as { register_number?: string; full_name?: string } | null;
                    return (
                      <tr key={String(row.id)} className="border-b border-border/70">
                        <td className="py-3 pr-3">
                          {student?.register_number} · {student?.full_name}
                        </td>
                        <td className="py-3 pr-3">
                          {nameOf(row.programmes)} / {nameOf(row.batches)} / {nameOf(row.sections)}
                        </td>
                        <td className="py-3">
                          <Link className="text-primary underline" href={`/academics/coordinator/students/${String(row.student_profile_id)}`}>
                            Academic
                          </Link>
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

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}
