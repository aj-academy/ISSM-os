import { MarksReportsWorkspace } from "@/components/academic-marks/marks-reports-workspace";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksReportsPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function AdminMarksReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const data = await loadMarksReportsPage(session, "ACADEMIC_ADMIN", await searchParams);

  return (
      <MarksReportsWorkspace {...data} />
  );
}
