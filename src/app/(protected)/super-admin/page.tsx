import { redirect } from "next/navigation";

export default function GlobalSuperAdminIndexPage() {
  redirect("/super-admin/dashboard");
}
