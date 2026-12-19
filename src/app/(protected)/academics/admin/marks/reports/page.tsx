import { MarksReportsWorkspace } from "@/components/academic-marks/marks-reports-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { adminMarksSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadMarksReportsPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function AdminMarksReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const [data, deskAuth] = await Promise.all([
    loadMarksReportsPage(session, "ACADEMIC_ADMIN", await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Marks Reports"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminMarksSubnav()}
      subnavAriaLabel="Marks"
    >
      <MarksReportsWorkspace {...data} deskAuthKey={deskAuth.authKey} />
    </AcademicsDeskPageChrome>
  );
}
