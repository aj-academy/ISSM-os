import { AcademicSchedulingPageView } from "@/components/academic-scheduling/academic-scheduling-page";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAcademicSchedulingWorkspace } from "@/server/services/academic-scheduling/load-workspace";

export const dynamic = "force-dynamic";

export default async function AcademicsAdminSchedulingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const params = await searchParams;
  const data = await loadAcademicSchedulingWorkspace(params);
  return <AcademicSchedulingPageView basePath="/academics/admin/scheduling" data={data} />;
}
