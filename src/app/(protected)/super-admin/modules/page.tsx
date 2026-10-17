import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Deep-link preserved: Modules lives under Roles & Permissions. */
export default function GlobalSuperAdminModulesRedirectPage() {
  redirect("/super-admin/roles?tab=modules");
}
