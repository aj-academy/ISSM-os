import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { EnrolmentForm } from "@/components/academic-mapping/placement-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { listStudentEnrolments } from "@/server/services/academic-mapping/enrolments";
import { getManagedStudentProfile } from "@/server/services/student-management/students";

export const dynamic = "force-dynamic";

export default async function CoordinatorStudentAcademicPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let student = null;
  let enrolments: Record<string, unknown>[] = [];
  const options = await listAcademicSelectOptions();

  if (configured) {
    try {
      student = await getManagedStudentProfile(id);
      enrolments = (await listStudentEnrolments(id)) as Record<string, unknown>[];
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "This student is outside your scope.";
    }
  }

  const current = enrolments.find((row) => row.status === "ACTIVE");

  return (
    <AcademicsDeskPageChrome
      title={student?.full_name ?? "Student enrolment"}
      backFallbackHref={academicsPath("/academics/coordinator/enrolments")}
    >
      {/* Nested enrolment: no students subnav on this route, so keep a parent return. */}
      <AcademicBackLink
        href={academicsPath("/academics/coordinator/enrolments")}
        label="Back to Students"
      />
      {loadError ? (
        <Card>
          <CardHeader>
            <CardTitle>Unable to load</CardTitle>
            <CardDescription>{loadError}</CardDescription>
          </CardHeader>
        </Card>
      ) : null}
      {student ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>{student.full_name}</CardTitle>
              <CardDescription>{student.register_number}</CardDescription>
            </CardHeader>
          </Card>
          {options ? (
            <Card>
              <CardHeader>
                <CardTitle>
                  {current ? "Progress inside your scope" : "Assign enrolment inside your scope"}
                </CardTitle>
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
        </div>
      ) : null}
    </AcademicsDeskPageChrome>
  );
}
