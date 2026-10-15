import { redirect } from "next/navigation";

/**
 * No settings surface in this release. The Super Admin layout already
 * requires a Global Super Admin, so this leaf only redirects.
 */
export default function GlobalSuperAdminSettingsPage() {
  redirect("/super-admin/dashboard");
}
