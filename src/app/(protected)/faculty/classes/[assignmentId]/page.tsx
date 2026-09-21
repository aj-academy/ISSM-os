import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Button } from "@/components/ui/button";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveStudentsForAssignment } from "@/server/authz/academic-access";

export const dynamic = "force-dynamic";

export default async function FacultyClassStudentsPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const { assignmentId } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let students: Array<{ student_profiles?: { register_number?: string; full_name?: string } | null }> =
    [];

  if (configured) {
    try {
      const result = await resolveStudentsForAssignment(assignmentId);
      students = result.students as typeof students;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "This class is not available.";
    }
  }

  return (
    <DashboardShell
      title="Class students"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="classes"
    >
      <div className="space-y-3">
        <Button asChild variant="outline" size="compact">
          <Link href="/academics/faculty/classes">Back to my classes</Link>
        </Button>
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && students.length === 0 && !loadError ? (
          <p className="py-6 text-muted-foreground">No students are enrolled in this class yet.</p>
        ) : null}
        {students.length > 0 ? (
          <div className="academic-table-wrap scrollbar-hidden">
            <table className="academic-table min-w-[480px]">
              <thead>
                <tr>
                  <th>Register no.</th>
                  <th>Name</th>
                </tr>
              </thead>
              <tbody>
                {students.map((row, index) => (
                  <tr key={index}>
                    <td>{row.student_profiles?.register_number ?? "—"}</td>
                    <td>{row.student_profiles?.full_name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </DashboardShell>
  );
}
