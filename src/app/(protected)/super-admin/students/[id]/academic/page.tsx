import Link from "next/link";
import { EnrolmentForm } from "@/components/academic-mapping/placement-form";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listStudentEnrolments } from "@/server/services/academic-mapping/enrolments";
import { getStudentById } from "@/server/services/student-management/students";

export const dynamic = "force-dynamic";

export default async function StudentAcademicPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let student = null;
  let enrolments: Record<string, unknown>[] = [];
  let options = await listAcademicSelectOptions().catch(() => null);

  if (configured) {
    try {
      student = await getStudentById(id);
      enrolments = (await listStudentEnrolments(id)) as Record<string, unknown>[];
      options = options ?? (await listAcademicSelectOptions());
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Academic placement could not be loaded.";
    }
  }

  const current = enrolments.find((row) => row.status === "ACTIVE");

  return (
    <DashboardShell
      title="Student academic placement"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="students" />}
    >
      <div className="space-y-6">
        <Button asChild variant="outline" size="sm">
          <Link href={`/academics/super-admin/students/${id}`}>Back to profile</Link>
        </Button>
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>Database is not configured</CardTitle>
              <CardDescription>Connect Supabase and apply the Phase 5 migration before assigning placements.</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {loadError ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to load</CardTitle>
              <CardDescription>{loadError}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {student ? (
          <Card>
            <CardHeader>
              <CardTitle>{student.full_name}</CardTitle>
              <CardDescription>{student.register_number}</CardDescription>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">
              {current ? (
                <CurrentPlacement row={current} />
              ) : (
                <p>No active enrolment. Assign initial academic placement using master IDs only.</p>
              )}
            </CardContent>
          </Card>
        ) : null}

        {configured && student && options ? (
          <Card>
            <CardHeader>
              <CardTitle>{current ? "Progress student" : "Assign initial enrolment"}</CardTitle>
              <CardDescription>
                {current
                  ? "Confirm the new programme, batch, semester, and section. The current enrolment is closed, not overwritten."
                  : "Uses Phase 3 masters. Free-text programme names are not accepted."}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <EnrolmentForm
                studentProfileId={student.id}
                mode={current ? "progress" : "assign"}
                options={options}
              />
            </CardContent>
          </Card>
        ) : null}

        <Card>
          <CardHeader>
            <CardTitle>Academic history</CardTitle>
            <CardDescription>Closed enrolments stay queryable. History cannot be edited or deleted.</CardDescription>
          </CardHeader>
          <CardContent>
            {enrolments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No academic history yet.</p>
            ) : (
              <HistoryTable rows={enrolments} />
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}

function CurrentPlacement({ row }: { row: Record<string, unknown> }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <p>Programme: {label(row.programmes)}</p>
      <p>Batch: {label(row.batches)}</p>
      <p>Semester: {label(row.semesters)}</p>
      <p>Section: {label(row.sections)}</p>
      <p>From {String(row.effective_from)}</p>
    </div>
  );
}

function HistoryTable({ rows }: { rows: Record<string, unknown>[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-left text-sm">
        <thead>
          <tr className="border-b border-border text-muted-foreground">
            <th className="py-2 pr-3 font-medium">Programme</th>
            <th className="py-2 pr-3 font-medium">Batch</th>
            <th className="py-2 pr-3 font-medium">Semester</th>
            <th className="py-2 pr-3 font-medium">Section</th>
            <th className="py-2 pr-3 font-medium">Dates</th>
            <th className="py-2 font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row.id)} className="border-b border-border/70">
              <td className="py-3 pr-3">{label(row.programmes)}</td>
              <td className="py-3 pr-3">{label(row.batches)}</td>
              <td className="py-3 pr-3">{label(row.semesters)}</td>
              <td className="py-3 pr-3">{label(row.sections)}</td>
              <td className="py-3 pr-3">
                {String(row.effective_from)}
                {row.effective_to ? ` → ${String(row.effective_to)}` : ""}
              </td>
              <td className="py-3">{String(row.status)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function label(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    const row = value as { code?: string; name?: string };
    return row.code ? `${row.code} — ${row.name}` : String(row.name);
  }
  return "—";
}
