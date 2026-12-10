import { MarksWorkspaceView } from "@/components/academic-marks/marks-workspace-view";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { ADMIN_MARKS_PATH } from "@/lib/academic/marks-ui";
import { adminMarksSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksDetailPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function AdminMarksDetailPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const { assessmentId } = await params;
  const data = await loadMarksDetailPage(session, "ACADEMIC_ADMIN", assessmentId);

  if (data.loadError || !data.assessment) {
    return (
      <AcademicsDeskPageChrome
        title="Marks"
        backFallbackHref={academicsPath("/academics/admin")}
        subnavItems={adminMarksSubnav()}
        subnavAriaLabel="Marks"
      >
        <div className="space-y-3">
          <AcademicBackLink href={ADMIN_MARKS_PATH} label="Back to Marks" />
          <p role="alert" className="text-[13px] text-destructive">
            {data.loadError ?? "Assessment not found."}
          </p>
        </div>
      </AcademicsDeskPageChrome>
    );
  }

  return (
    <AcademicsDeskPageChrome
      title="Marks"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminMarksSubnav()}
      subnavAriaLabel="Marks"
    >
      <MarksWorkspaceView
        role={data.role}
        assessment={data.assessment}
        roster={data.roster}
        materialized={data.materialized}
        corrections={data.corrections}
      />
    </AcademicsDeskPageChrome>
  );
}
