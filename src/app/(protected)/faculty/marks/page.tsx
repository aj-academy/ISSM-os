import { MarksHubView } from "@/components/academic-marks/marks-hub-view";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import type { MarksBucket } from "@/lib/academic/marks-ui";
import { facultyMarksSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyMarksPage({
  searchParams,
}: {
  searchParams: Promise<{ bucket?: string }>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const data = await loadMarksListPage(session, "FACULTY");
  const { bucket } = await searchParams;
  const normalized: MarksBucket | null =
    bucket === "assessment"
      ? "mba"
      : bucket === "internal" || bucket === "pgpm" || bucket === "mba"
        ? bucket
        : null;

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="Marks"
      backFallbackHref={academicsPath("/academics/faculty")}
      subnavItems={facultyMarksSubnav()}
      subnavAriaLabel="Marks"
    >
      <MarksHubView {...data} bucket={normalized} />
    </AcademicsDeskPageChrome>
  );
}
