import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";

/**
 * Persistent Faculty chrome — mirrors Academics Admin layout pattern.
 * Route `loading.tsx` files only replace the page slot; sidebar stays mounted.
 */
export default async function FacultyLayout({ children }: { children: ReactNode }) {
  const session = await guardRoleRoute(["FACULTY"]);

  return (
    <DashboardShell
      title="Academics"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      authorizedModules={session.authorizedModules}
      suppressPageTitle
    >
      {children}
    </DashboardShell>
  );
}
