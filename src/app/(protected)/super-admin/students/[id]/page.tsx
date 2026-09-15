import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getStudentById } from "@/server/services/student-management/students";
import { STUDENT_STATUS_LABELS } from "@/types/people";

export const dynamic = "force-dynamic";

export default async function StudentProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let student = null;

  if (configured) {
    try {
      student = await getStudentById(id);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Student profile could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Student profile"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="students" />}
    >
      <div className="space-y-4">
        <Button asChild variant="outline" size="sm">
          <Link href="/academics/super-admin/students">Back to students</Link>
        </Button>
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>Database is not configured</CardTitle>
              <CardDescription>Connect Supabase before viewing live profiles.</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {loadError ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to load profile</CardTitle>
              <CardDescription>{loadError}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {student ? (
          <Card>
            <CardHeader>
              <CardTitle>{student.full_name}</CardTitle>
              <CardDescription>{STUDENT_STATUS_LABELS[student.status]}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <p><span className="text-muted-foreground">Register number</span><br />{student.register_number}</p>
              <p><span className="text-muted-foreground">Official email</span><br />{student.official_email}</p>
              <p><span className="text-muted-foreground">Mobile</span><br />{student.mobile ?? "—"}</p>
              <p><span className="text-muted-foreground">Status</span><br />{student.status}</p>
              <div className="sm:col-span-2">
                <Button asChild variant="outline">
                  <Link href={`/academics/super-admin/students/${student.id}/academic`}>Academic placement</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </DashboardShell>
  );
}
