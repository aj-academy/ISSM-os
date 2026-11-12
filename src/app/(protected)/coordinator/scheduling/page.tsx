import { AcademicSchedulingPageView } from "@/components/academic-scheduling/academic-scheduling-page";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAcademicSchedulingWorkspace } from "@/server/services/academic-scheduling/load-workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorSchedulingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const data = await loadAcademicSchedulingWorkspace(params);
  return <AcademicSchedulingPageView basePath="/academics/coordinator/scheduling" data={data} />;
}
