import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAssessmentReportsPage(session, "FACULTY_COORDINATOR", await searchParams);

  return (
    <>

      <AssessmentReportsWorkspace role="FACULTY_COORDINATOR" {...data} />
    
    </>
  );
}
