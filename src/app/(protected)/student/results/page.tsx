import { StudentResultsListView } from "@/components/academic-marks/student-results-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { studentResultsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentResultsListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function StudentResultsPage() {
  const session = await guardRoleRoute(["STUDENT"]);
  const data = await loadStudentResultsListPage(session);

  return (
    <AcademicsDeskPageChrome
      title="Results"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
      subnavItems={studentResultsSubnav()}
      subnavAriaLabel="Results"
    >
      <StudentResultsListView {...data} />
    </AcademicsDeskPageChrome>
  );
}
