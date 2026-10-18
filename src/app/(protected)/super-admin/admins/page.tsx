import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Module Administration is integrated into Users → Module Admins. Preserve bookmarks. */
export default function GlobalSuperAdminAdminsRedirectPage() {
  redirect("/super-admin/users?category=module-admins");
}
