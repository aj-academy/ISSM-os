import { AcademicReportsHub } from "@/components/academics/reports/academic-reports-hub";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAcademicReportsHubData } from "@/server/services/academics/reports-hub";

export const dynamic = "force-dynamic";

export default async function CoordinatorAcademicReportsPage() {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadAcademicReportsHubData("COORDINATOR");
  return <AcademicReportsHub data={data} />;
}
