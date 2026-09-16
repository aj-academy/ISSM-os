import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardModuleRoute } from "@/server/authz/guard-route";

export default async function AdmissionsDashboardPage() {
  const session = await guardModuleRoute("ADMISSIONS");

  return (
    <DashboardShell
      title="Admissions"
      roleLabel="Admissions"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      module="ADMISSIONS"
      pageSubtitle="Admission Command Center"
    >
      <p className="text-[var(--issm-muted)]">Admissions module is being developed.</p>
      <Link
        href="/"
        className="mt-6 inline-block text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline"
      >
        Back to Module Selection
      </Link>
    </DashboardShell>
  );
}
