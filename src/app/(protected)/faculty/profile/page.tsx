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
      <div className="space-y-4">
        {profile ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--issm-line)] bg-white p-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--issm-navy)] text-[15px] font-semibold text-white">
                {profile.full_name.trim().slice(0, 2).toUpperCase()}
              </div>
              <div>
                <p className="text-[16px] font-semibold text-[var(--issm-ink)]">
                  {profile.full_name}
                </p>
                <p className="text-[12px] text-[var(--issm-muted)]">
                  {profile.designation || "Faculty"} · {profile.department || "Academics"} ·{" "}
                  {profile.employee_id}
                </p>
              </div>
            </div>
            <span className="inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[12px] font-medium text-emerald-800">
              {profile.status === "ACTIVE" ? "Active" : "Inactive"}
            </span>
          </div>
        ) : null}

        <Card>
          <CardHeader className="space-y-1 border-b border-[var(--issm-line)] p-4">
            <CardTitle className="text-[15px] font-semibold text-[var(--issm-ink)]">
              Institutional Details (Read-Only)
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 p-4 text-[13px] sm:grid-cols-2 lg:grid-cols-3">
            {!configured ? (
              <p className="sm:col-span-2 text-muted-foreground">
                This page cannot be loaded right now. Try again later or contact your administrator.
              </p>
            ) : null}
            {loadError ? <p className="sm:col-span-2 text-destructive">{loadError}</p> : null}
            {profile ? (
              <>
                <div>
                  <span className="block text-[12px] text-[var(--issm-muted)]">Employee ID</span>
                  <span className="mt-0.5 block font-medium text-[var(--issm-ink)]">
                    {profile.employee_id}
                  </span>
                </div>
                <div>
                  <span className="block text-[12px] text-[var(--issm-muted)]">Official email</span>
                  <span className="mt-0.5 block font-medium text-[var(--issm-ink)]">
                    {profile.official_email}
                  </span>
                </div>
                <div>
                  <span className="block text-[12px] text-[var(--issm-muted)]">Department</span>
                  <span className="mt-0.5 block font-medium text-[var(--issm-ink)]">
                    {profile.department ?? "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[12px] text-[var(--issm-muted)]">Designation</span>
                  <span className="mt-0.5 block font-medium text-[var(--issm-ink)]">
                    {profile.designation ?? "—"}
                  </span>
                </div>
                <div>
                  <span className="block text-[12px] text-[var(--issm-muted)]">Status</span>
                  <span className="mt-0.5 block font-medium text-[var(--issm-ink)]">
                    {profile.status === "ACTIVE" ? "Active" : "Inactive"}
                  </span>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>

        {profile ? (
          <FacultySelfProfileForm
            initialFullName={profile.full_name}
            initialPhone={profile.phone}
            initialAlternatePhone={profile.alternate_phone}
            initialPersonalEmail={profile.personal_email}
            initialAddress={profile.address}
            initialQualifications={profile.qualifications}
            initialSpecialization={profile.specialization}
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
