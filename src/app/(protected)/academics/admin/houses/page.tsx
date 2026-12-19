import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Canonical Houses workspace is Academic Setup tab=houses. */
export default function AcademicsAdminHousesRedirectPage() {
  redirect("/academics/admin/academic?tab=houses");
}
