import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Canonical Mentors workspace is Academic Setup tab=mentors. */
export default function AcademicsAdminMentorsRedirectPage() {
  redirect("/academics/admin/academic?tab=mentors");
}
