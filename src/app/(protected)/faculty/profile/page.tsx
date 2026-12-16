import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { academicsPath } from "@/lib/modules/paths";
import { FacultySelfProfileForm } from "@/components/people/faculty-self-profile-form";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getOwnFacultyProfile } from "@/server/services/faculty-management/faculty";

export const dynamic = "force-dynamic";

export default async function FacultyOwnProfilePage() {
  await guardRoleRoute(["FACULTY"]);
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
    <AcademicsDeskPageChrome
      showBack={false}
      title="Profile"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <Card>
        <CardHeader className="space-y-1 p-4 pb-2">
          <CardTitle className="text-base">Faculty identity</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 p-4 pt-0 sm:grid-cols-2">
          {!configured ? (
            <p className="sm:col-span-2 text-muted-foreground">
              Database is not configured. Your profile will appear after Supabase is connected.
            </p>
          ) : null}
          {loadError ? <p className="sm:col-span-2 text-destructive">{loadError}</p> : null}
          {profile ? (
            <>
              <p>
                <span className="text-muted-foreground">Employee ID</span>
                <br />
                {profile.employee_id}
              </p>
              <p>
                <span className="text-muted-foreground">Name</span>
                <br />
                {profile.full_name}
              </p>
              <p>
                <span className="text-muted-foreground">Official email</span>
                <br />
                {profile.official_email}
              </p>
              <p>
                <span className="text-muted-foreground">Phone</span>
                <br />
                {profile.phone ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Department</span>
                <br />
                {profile.department ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Designation</span>
                <br />
                {profile.designation ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Status</span>
                <br />
                {profile.status === "ACTIVE" ? "Active" : "Inactive"}
              </p>
            </>
          ) : null}
        </CardContent>
      </Card>

      {profile ? (
        <div className="mt-4">
          <FacultySelfProfileForm
            initialFullName={profile.full_name}
            initialPhone={profile.phone}
            initialAlternatePhone={profile.alternate_phone}
            initialPersonalEmail={profile.personal_email}
            initialAddress={profile.address}
            initialQualifications={profile.qualifications}
            initialSpecialization={profile.specialization}
          />
        </div>
      ) : null}
    </AcademicsDeskPageChrome>
  );
}
