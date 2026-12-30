import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { StudentAcademicRecordView } from "@/components/academic/student-academic-record-view";
import { EnrolmentForm } from "@/components/academic-mapping/placement-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";
import { loadStudentCompleteRecord } from "@/server/services/student-management/student-workspace";

export const dynamic = "force-dynamic";

export default async function StudentAcademicPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let record = null;
  let options = null;

  if (configured) {
    try {
      const [loadedRecord, loadedOptions] = await Promise.all([
        loadStudentCompleteRecord(id),
        listAcademicSelectOptions().catch(() => null),
      ]);
      record = loadedRecord;
      options = loadedOptions;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Academic details could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title={record?.student.full_name ?? "Academic placement"}
      backFallbackHref={academicsPath(`/academics/admin/students/${id}`)}
    >
      <div className="space-y-6">
        {/* Nested academic record: return to the student profile, which is not in the sidebar. */}
        <AcademicBackLink
          href={academicsPath(`/academics/admin/students/${id}`)}
          label="Back to Student"
        />
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>This page is unavailable</CardTitle>
              <CardDescription>This page cannot be loaded right now. Try again later or contact your administrator.</CardDescription>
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

        {record ? <StudentAcademicRecordView record={record} /> : null}

        {configured && record && options ? (
          <Card>
            <CardHeader className="p-4 pb-2">
              <CardTitle className="text-[16px]">
                {record.currentEnrolment ? "Progress / Update Enrolment" : "Assign Initial Enrolment"}
              </CardTitle>
              <CardDescription className="text-[12px]">
                {record.currentEnrolment
                  ? "Confirm the new programme, batch, semester, and section. The current enrolment is closed, not overwritten."
                  : "Assign programme, batch, semester, and section below from academic masters."}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-4 pt-2">
              <EnrolmentForm
                studentProfileId={record.student.id}
                mode={record.currentEnrolment ? "progress" : "assign"}
                options={options}
              />
            </CardContent>
          </Card>
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
