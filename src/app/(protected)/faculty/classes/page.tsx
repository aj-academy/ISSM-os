import { redirect } from "next/navigation";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/**
 * Obsolete Faculty Classes list — Timetable is the canonical class entry point
 * (select class → Class Finished → attendance). Keep route for bookmarks/deep links.
 */
export default async function FacultyClassesRedirectPage() {
  await guardRoleRoute(["FACULTY"]);
  redirect(academicsPath("/academics/faculty/timetable"));
}
