import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { listAuthorizedModules } from "@/server/authz/modules";
import { guardGlobalSuperAdminRoute } from "@/server/authz/guard-route";
import { loadDashboardCampusView } from "@/server/services/campuses/access";

export const dynamic = "force-dynamic";

/**
 * Persistent Super Admin chrome (Academics Admin pattern).
 * Route `loading.tsx` only replaces the page slot — sidebar/header stay mounted.
 * Campus view + modules are resolved once here so DashboardShell skips duplicate reads.
 */
export default async function GlobalSuperAdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await guardGlobalSuperAdminRoute();
  const [authorizedModules, campusView] = await Promise.all([
    listAuthorizedModules(session.user.id).catch(() => []),
    loadDashboardCampusView("Global Super Admin").catch(() => null),
  ]);

  return (
    <DashboardShell
      title="Super Admin"
      roleLabel="Global Super Admin"
      productLabel="Global Platform"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      pageSubtitle="Platform console"
      suppressPageTitle
      authorizedModules={authorizedModules}
      campusView={campusView}
    >
      {children}
    </DashboardShell>
  );
}
