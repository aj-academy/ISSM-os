import type { SessionUser } from "@/server/authz/require-user";
import {
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
} from "@/types/roles";

/**
 * Display label for Placement staff shells / sidebars.
 * Must stay aligned with resolve-sidebar-links.ts.
 */
export function placementStaffRoleLabel(session: SessionUser): "Placement Head" | "Placement Coordinator" {
  if (isGlobalSuperAdminRole(session.roles) || hasModuleAdminFor(session.moduleRoles, "PLACEMENTS")) {
    return "Placement Head";
  }
  if (
    session.roles.includes("PLACEMENT_COORDINATOR") ||
    session.moduleRoles.some(
      (row) => row.module.toUpperCase() === "PLACEMENTS" && row.role === "PLACEMENT_COORDINATOR",
    )
  ) {
    return "Placement Coordinator";
  }
  // Operator-guarded pages should not reach here; prefer the lower-privilege staff label.
  return "Placement Coordinator";
}
