import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { FacultyTeachingMaterialsWorkspace } from "@/components/academic-teaching-materials/faculty-teaching-materials-workspace";
import { parseTeachingMaterialsListQuery } from "@/lib/academic/teaching-materials-list-query";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadFacultyTeachingMaterialsPage } from "@/server/services/academic-teaching-materials/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyTeachingMaterialsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const query = parseTeachingMaterialsListQuery(params);
  const data = await loadFacultyTeachingMaterialsPage(session, query);

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="Teaching Materials"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <FacultyTeachingMaterialsWorkspace {...data} />
    </AcademicsDeskPageChrome>
  );
}
