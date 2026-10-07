import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Deep-link preserved: Permissions lives under Roles & Permissions. */
export default function GlobalSuperAdminPermissionsRedirectPage() {
  redirect("/super-admin/roles?tab=permissions");
}
