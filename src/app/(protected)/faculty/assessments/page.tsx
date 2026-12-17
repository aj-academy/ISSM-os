import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { facultyAccessNotice, facultyAssignmentsOf } from "@/lib/academic/assessment-faculty";
import { FACULTY_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { facultyAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadFacultyAssessmentListPage } from "@/server/services/academic-assessments/faculty-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const [{ access, ...data }, deskAuth] = await Promise.all([
    loadFacultyAssessmentListPage(session, await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "FACULTY" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="Assessments"
      backFallbackHref={academicsPath("/academics/faculty")}
      subnavItems={facultyAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentListView
        role="FACULTY"
        basePath={FACULTY_ASSESSMENTS_PATH}
        canCreate={access?.state === "READY"}
        facultyAssignments={facultyAssignmentsOf(access)}
        accessNotice={facultyAccessNotice(access)}
        deskAuthKey={deskAuth.authKey}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
