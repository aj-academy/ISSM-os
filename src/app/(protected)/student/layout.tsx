import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";

/**
 * Persistent Student chrome — mirrors Academics Admin layout pattern.
 * Route `loading.tsx` files only replace the page slot; sidebar stays mounted.
 */
export default async function StudentLayout({ children }: { children: ReactNode }) {
  const session = await guardRoleRoute(["STUDENT"]);

  return (
    <DashboardShell
      title="Academics"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      authorizedModules={session.authorizedModules}
      suppressPageTitle
    >
      {children}
    </DashboardShell>
  );
}
