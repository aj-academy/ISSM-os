import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardModuleRoute } from "@/server/authz/guard-route";

export default async function PlacementsDashboardPage() {
  const session = await guardModuleRoute("PLACEMENTS");

  return (
    <DashboardShell
      title="Placements"
      roleLabel="Placements"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      module="PLACEMENTS"
    >
      <p className="text-[var(--issm-muted)]">Placements module is being developed.</p>
      <Link
        href="/"
        className="mt-6 inline-block text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline"
      >
        Back to Module Selection
      </Link>
    </DashboardShell>
  );
}
