import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { ADMIN_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentListPage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function AdminAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const data = await loadAssessmentListPage(session, "ACADEMIC_ADMIN", await searchParams);

  return (
      <AssessmentListView role="ACADEMIC_ADMIN" basePath={ADMIN_ASSESSMENTS_PATH} {...data} />
  );
}
