import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getFacultyById } from "@/server/services/faculty-management/faculty";

export const dynamic = "force-dynamic";

export default async function FacultyProfileAdminPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let faculty = null;

  if (configured) {
    try {
      faculty = await getFacultyById(id);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Faculty profile could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title={faculty?.full_name ?? "Faculty profile"}
      backFallbackHref={academicsPath("/academics/admin/faculty")}
    >
      <div className="space-y-4">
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
        {faculty ? (
          <Card>
            <CardHeader>
              <CardTitle>{faculty.full_name}</CardTitle>
              <CardDescription>{faculty.status === "ACTIVE" ? "Active" : "Inactive"}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <p>
                <span className="text-muted-foreground">Employee ID</span>
                <br />
                {faculty.employee_id}
              </p>
              <p>
                <span className="text-muted-foreground">Official email</span>
                <br />
                {faculty.official_email}
              </p>
              <p>
                <span className="text-muted-foreground">Phone</span>
                <br />
                {faculty.phone ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Department</span>
                <br />
                {faculty.department ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Designation</span>
                <br />
                {faculty.designation ?? "—"}
              </p>
              <p className="sm:col-span-2 text-muted-foreground">Class mapping not assigned yet.</p>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
