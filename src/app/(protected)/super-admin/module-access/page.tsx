import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Module Access is integrated into Users. Preserve bookmarks. */
export default function GlobalSuperAdminModuleAccessRedirectPage() {
  redirect("/super-admin/users?category=all");
}
