import { MarksReportsWorkspace } from "@/components/academic-marks/marks-reports-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksReportsPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorMarksReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadMarksReportsPage(session, "FACULTY_COORDINATOR", await searchParams);

  return (
    <>

      <MarksReportsWorkspace {...data} />
    
    </>
  );
}
