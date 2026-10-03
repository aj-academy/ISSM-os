import { StudentResultsListView } from "@/components/academic-marks/student-results-views";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentResultsListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function StudentResultsPage() {
  const session = await guardRoleRoute(["STUDENT"]);
  const data = await loadStudentResultsListPage(session);

  return (
    <>

      <StudentResultsListView {...data} />
    
    </>
  );
}
