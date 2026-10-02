import { MarksListView } from "@/components/academic-marks/marks-list-view";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksListPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function AdminMarksPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const data = await loadMarksListPage(session, "ACADEMIC_ADMIN");

  return (
      <MarksListView {...data} />
  );
}
