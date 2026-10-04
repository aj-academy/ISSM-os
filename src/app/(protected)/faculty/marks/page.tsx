import { MarksListView } from "@/components/academic-marks/marks-list-view";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function FacultyMarksPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const data = await loadMarksListPage(session, "FACULTY");

  return (
    <>

      <MarksListView {...data} />
    
    </>
  );
}
