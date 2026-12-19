import { MarksReportsWorkspace } from "@/components/academic-marks/marks-reports-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { facultyMarksSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadMarksReportsPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyMarksReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const [data, deskAuth] = await Promise.all([
    loadMarksReportsPage(session, "FACULTY", await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "FACULTY" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="Marks Reports"
      backFallbackHref={academicsPath("/academics/faculty")}
      subnavItems={facultyMarksSubnav()}
      subnavAriaLabel="Marks"
    >
      <MarksReportsWorkspace {...data} deskAuthKey={deskAuth.authKey} />
    </AcademicsDeskPageChrome>
  );
}
