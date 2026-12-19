import { redirect } from "next/navigation";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function FacultyDocumentsPage() {
  await guardRoleRoute(["FACULTY"]);
  redirect(academicsPath("/academics/faculty/teaching-materials"));
}
