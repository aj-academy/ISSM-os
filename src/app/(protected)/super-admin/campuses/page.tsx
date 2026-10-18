import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Phase D: Campuses moved under Organization. */
export default function GlobalSuperAdminCampusesRedirectPage() {
  redirect("/super-admin/organization");
}
