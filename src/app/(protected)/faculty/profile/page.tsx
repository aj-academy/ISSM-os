import { DashboardShell } from "@/components/layout/dashboard-shell";
import { facultyNavLinks } from "@/components/layout/app-nav-links";
import { RoleNav } from "@/components/layout/role-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getOwnFacultyProfile } from "@/server/services/faculty-management/faculty";

export const dynamic = "force-dynamic";

export default async function FacultyOwnProfilePage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let profile = null;

  if (configured) {
    try {
      profile = await getOwnFacultyProfile();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your profile could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My profile"
      roleLabel="Faculty"
      userName={session.user.full_name}
      nav={
        <RoleNav current="profile" links={facultyNavLinks} />
      }
    >
      <Card>
        <CardHeader>
          <CardTitle>Faculty identity</CardTitle>
          <CardDescription>
            Employee ID, role, status, and institution cannot be edited here.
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
              <p><span className="text-muted-foreground">Employee ID</span><br />{profile.employee_id}</p>
              <p><span className="text-muted-foreground">Name</span><br />{profile.full_name}</p>
              <p><span className="text-muted-foreground">Official email</span><br />{profile.official_email}</p>
              <p><span className="text-muted-foreground">Phone</span><br />{profile.phone ?? "—"}</p>
              <p><span className="text-muted-foreground">Department</span><br />{profile.department ?? "—"}</p>
              <p><span className="text-muted-foreground">Designation</span><br />{profile.designation ?? "—"}</p>
              <p><span className="text-muted-foreground">Status</span><br />{profile.status === "ACTIVE" ? "Active" : "Inactive"}</p>
              <p className="sm:col-span-2 rounded-md border border-dashed border-border p-3 text-muted-foreground">
                Class mapping not assigned yet.
              </p>
            </>
          ) : null}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
