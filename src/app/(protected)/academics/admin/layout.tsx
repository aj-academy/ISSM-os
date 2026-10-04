import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { guardRoleRoute } from "@/server/authz/guard-route";

/**
 * Persistent Academics Admin chrome.
 * Route `loading.tsx` files only replace the page slot — sidebar stays mounted.
 */
export default async function AcademicsAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await guardRoleRoute([
    "MODULE_ADMIN",
    "SUPER_ADMIN",
    "GLOBAL_SUPER_ADMIN",
  ]);

  return (
    <DashboardShell
      title="Academics"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      suppressPageTitle
    >
      {children}
    </DashboardShell>
  );
}
