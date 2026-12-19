import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { StudentTeachingMaterialsWorkspace } from "@/components/academic-teaching-materials/student-teaching-materials-workspace";
import { parseTeachingMaterialsListQuery } from "@/lib/academic/teaching-materials-list-query";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentTeachingMaterialsPage } from "@/server/services/academic-teaching-materials/workspace";

export const dynamic = "force-dynamic";

export default async function StudentTeachingMaterialsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, params] = await Promise.all([guardRoleRoute(["STUDENT"]), searchParams]);
  const query = parseTeachingMaterialsListQuery(params);
  const data = await loadStudentTeachingMaterialsPage(session, query);

  return (
    <AcademicsDeskPageChrome
      title="Teaching Materials"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
    >
      <StudentTeachingMaterialsWorkspace {...data} />
    </AcademicsDeskPageChrome>
  );
}
