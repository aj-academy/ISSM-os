import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadFacultyAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const { access: _access, ...data } = await loadFacultyAssessmentReportsPage(
    session,
    await searchParams,
  );

  return (
    <>

      <AssessmentReportsWorkspace role="FACULTY" {...data} />
    
    </>
  );
}
