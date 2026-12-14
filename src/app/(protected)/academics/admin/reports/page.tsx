import { AcademicReportsHub } from "@/components/academics/reports/academic-reports-hub";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAcademicReportsHubData } from "@/server/services/academics/reports-hub";

export const dynamic = "force-dynamic";

export default async function AdminAcademicReportsPage() {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const data = await loadAcademicReportsHubData("ADMIN");
  return <AcademicReportsHub data={data} />;
}
