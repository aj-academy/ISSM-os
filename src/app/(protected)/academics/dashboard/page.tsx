import { redirect } from "next/navigation";
import { guardAcademicRoleRoute } from "@/server/authz/guard-route";
import { pickAcademicLandingPath } from "@/lib/modules/paths";

export default async function AcademicsDashboardPage() {
  const session = await guardAcademicRoleRoute([
    "SUPER_ADMIN",
    "FACULTY_COORDINATOR",
    "FACULTY",
    "STUDENT",
  ]);
  redirect(pickAcademicLandingPath(session.roles));
}
