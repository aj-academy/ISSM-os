import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function AdminAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const data = await loadAssessmentReportsPage(session, "ACADEMIC_ADMIN", await searchParams);

  return (
      <AssessmentReportsWorkspace role="ACADEMIC_ADMIN" {...data} />
  );
}
