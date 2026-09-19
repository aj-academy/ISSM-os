import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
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
      sidebarCurrent="enrolments"
    >
      <div className="space-y-3 text-sm">
        <div className="space-y-1">
          <h2 className="academic-section-title">Students in your academic scope</h2>
          <p className="text-sm text-muted-foreground">
            RLS and server checks both limit this list. Programme B is not visible.
          </p>
        </div>
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && rows.length === 0 && !loadError ? (
          <p className="py-6 text-muted-foreground">No enrolments are visible in your scope.</p>
        ) : null}
        {rows.length > 0 ? (
          <div className="academic-table-wrap scrollbar-hidden">
            <table className="academic-table min-w-[640px]">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Placement</th>
                  <th className="academic-col-actions w-[120px]">Open</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const student = row.student_profiles as
                    | { register_number?: string; full_name?: string }
                    | null;
                  return (
                    <tr key={String(row.id)}>
                      <td>
                        {student?.register_number} · {student?.full_name}
                      </td>
                      <td className="max-w-[320px] truncate">
                        {nameOf(row.programmes)} / {nameOf(row.batches)} / {nameOf(row.sections)}
                      </td>
                      <td className="academic-col-actions">
                        <Button asChild size="row" variant="outline">
                          <Link
                            href={`/academics/coordinator/students/${String(row.student_profile_id)}`}
                          >
                            Academic
                          </Link>
                        </Button>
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

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}
