import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { listAuthorizedModules } from "@/server/authz/modules";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadDashboardCampusView } from "@/server/services/campuses/access";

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
  const [authorizedModules, campusView] = await Promise.all([
    listAuthorizedModules(session.user.id).catch(() => []),
    loadDashboardCampusView("Admin").catch(() => null),
  ]);

  return (
    <DashboardShell
      title="Academics"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      suppressPageTitle
      authorizedModules={authorizedModules}
      campusView={campusView}
    >
      {children}
    </DashboardShell>
  );
}
