import type { ReactNode } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoute } from "@/server/authz/guard-route";
import {
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
} from "@/types/roles";

/**
 * Persistent Placements chrome — same outer shell as Academics Admin.
 * Route `loading.tsx` files only replace the page slot; sidebar stays mounted.
 */
export default async function PlacementsLayout({ children }: { children: ReactNode }) {
  const session = await guardModuleRoute("PLACEMENTS");
  const isPlacementHead =
    isGlobalSuperAdminRole(session.roles) || hasModuleAdminFor(session.moduleRoles, "PLACEMENTS");
  const isCoordinator =
    session.roles.includes("PLACEMENT_COORDINATOR") ||
    session.moduleRoles.some(
      (row) => row.module.toUpperCase() === "PLACEMENTS" && row.role === "PLACEMENT_COORDINATOR",
    );
  const isStudent = session.roles.includes("STUDENT");
  const roleLabel = isPlacementHead
    ? "Placement Head"
    : isCoordinator
      ? placementStaffRoleLabel(session)
      : isStudent
        ? "Student"
        : "Placements";

  return (
    <DashboardShell
      title="Placements"
      roleLabel={roleLabel}
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      module="PLACEMENTS"
      authorizedModules={session.authorizedModules}
      suppressPageTitle
    >
      {children}
    </DashboardShell>
  );
}
