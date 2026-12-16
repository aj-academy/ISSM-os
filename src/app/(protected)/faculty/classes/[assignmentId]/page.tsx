import { redirect } from "next/navigation";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/**
 * Obsolete Faculty class-detail workspace — redirects to Timetable.
 * Teaching assignments, roster auth helpers, and attendance services remain elsewhere.
 */
export default async function FacultyClassDetailRedirectPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  await guardRoleRoute(["FACULTY"]);
  await params;
  redirect(academicsPath("/academics/faculty/timetable"));
}
