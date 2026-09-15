import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { facultyNavLinks } from "@/components/layout/app-nav-links";
import { RoleNav } from "@/components/layout/role-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  let students: Array<{ student_profiles?: { register_number?: string; full_name?: string } | null }> = [];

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
      nav={
        <RoleNav current="classes" links={facultyNavLinks} />
      }
    >
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link href="/academics/faculty/classes">Back to my classes</Link>
        </Button>
        <Card>
          <CardHeader>
            <CardTitle>Students in this assignment</CardTitle>
            <CardDescription>
              Only students with an ACTIVE enrolment matching this class are shown.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}
            {configured && students.length === 0 && !loadError ? (
              <p className="text-sm text-muted-foreground">No students are enrolled in this class yet.</p>
            ) : null}
            <ul className="space-y-2 text-sm">
              {students.map((row, index) => (
                <li key={index} className="rounded-md border border-border p-3">
                  {row.student_profiles?.register_number} · {row.student_profiles?.full_name}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
