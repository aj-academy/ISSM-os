import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/**
 * Persistent Super Admin chrome (Academics Admin pattern).
 * Route `loading.tsx` only replaces the page slot — sidebar/header stay mounted.
 */
export default async function GlobalSuperAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await guardGlobalSuperAdminRoute();

  return (
    <DashboardShell
      title="Super Admin"
      roleLabel="Global Super Admin"
      productLabel="Global Platform"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      pageSubtitle="Platform console"
      suppressPageTitle
    >
      {children}
    </DashboardShell>
  );
}
