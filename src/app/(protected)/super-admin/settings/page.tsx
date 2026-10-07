import { redirect } from "next/navigation";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/**
 * No supported platform settings engine in this release.
 * Route kept so bookmarks do not 404; Settings is removed from navigation.
 */
export default async function GlobalSuperAdminSettingsPage() {
  await guardGlobalSuperAdminRoute();
  redirect("/super-admin/dashboard");
}
