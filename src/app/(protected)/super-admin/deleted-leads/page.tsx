import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Earlier Super Admin bookmark. The working screen is Trash & Recovery. */
export default function GlobalSuperAdminDeletedLeadsPage() {
  redirect("/super-admin/data-protection/trash");
}
