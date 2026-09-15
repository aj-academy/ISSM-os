import { DashboardShell } from "@/components/layout/dashboard-shell";
import { studentNavLinks } from "@/components/layout/app-nav-links";
import { RoleNav } from "@/components/layout/role-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listOwnStudentEnrolments } from "@/server/services/academic-mapping/enrolments";
import { getOwnStudentProfile } from "@/server/services/student-management/students";
import { STUDENT_STATUS_LABELS } from "@/types/people";

export const dynamic = "force-dynamic";

export default async function StudentOwnProfilePage() {
  const session = await guardRoleRoute(["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let profile = null;
  let enrolments: Record<string, unknown>[] = [];

  if (configured) {
    try {
      profile = await getOwnStudentProfile();
      enrolments = (await listOwnStudentEnrolments()) as Record<string, unknown>[];
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your profile could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My profile"
      roleLabel="Student"
      userName={session.user.full_name}
      nav={
        <RoleNav current="profile" links={studentNavLinks} />
      }
    >
      <Card>
        <CardHeader>
          <CardTitle>Student identity</CardTitle>
          <CardDescription>
            This page uses your signed-in session. Profile IDs from the browser are not trusted.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
          {!configured ? (
            <p className="sm:col-span-2 text-muted-foreground">
              Database is not configured. Your profile will appear here after Supabase is connected.
            </p>
          ) : null}
          {loadError ? <p className="sm:col-span-2 text-destructive">{loadError}</p> : null}
          {profile ? (
            <>
              <p><span className="text-muted-foreground">Register number</span><br />{profile.register_number}</p>
              <p><span className="text-muted-foreground">Name</span><br />{profile.full_name}</p>
              <p><span className="text-muted-foreground">Official email</span><br />{profile.official_email}</p>
              <p><span className="text-muted-foreground">Mobile</span><br />{profile.mobile ?? "—"}</p>
              <p><span className="text-muted-foreground">Status</span><br />{STUDENT_STATUS_LABELS[profile.status]}</p>
              <div className="sm:col-span-2 rounded-md border border-dashed border-border p-3">
                {(() => {
                  const current = enrolments.find((row) => row.status === "ACTIVE");
                  if (!current) {
                    return <p className="text-muted-foreground">No active academic placement yet.</p>;
                  }
                  return (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <p>Programme: {nameOf(current.programmes)}</p>
                      <p>Batch: {nameOf(current.batches)}</p>
                      <p>Semester: {nameOf(current.semesters)}</p>
                      <p>Section: {nameOf(current.sections)}</p>
                      <p className="sm:col-span-2 text-muted-foreground">Students cannot edit academic placement.</p>
                    </div>
                  );
                })()}
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>
      {enrolments.some((row) => row.status === "CLOSED") ? (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>Previous placements</CardTitle>
            <CardDescription>History is read-only.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {enrolments
              .filter((row) => row.status === "CLOSED")
              .map((row) => (
                <p key={String(row.id)}>
                  {nameOf(row.programmes)} / {nameOf(row.batches)} / {nameOf(row.semesters)} / {nameOf(row.sections)} ({String(row.effective_from)}
                  {row.effective_to ? ` → ${String(row.effective_to)}` : ""})
                </p>
              ))}
          </CardContent>
        </Card>
      ) : null}
    </DashboardShell>
  );
}

function nameOf(value: unknown) {
  if (value && typeof value === "object" && "name" in value) {
    return String((value as { name?: string }).name);
  }
  return "—";
}
