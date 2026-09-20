import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PlacementStaffSummaryCards } from "@/components/placement/placement-role-summaries";
import { StudentPlacementDashboard } from "@/components/placement/student-placement-dashboard";
import { guardModuleRoute } from "@/server/authz/guard-route";
import {
  getPlacementStaffSummary,
  getPlacementStudentSummary,
} from "@/server/services/placement/dashboard-summary";
import {
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
} from "@/types/roles";

export const dynamic = "force-dynamic";

export default async function PlacementsDashboardPage() {
  const session = await guardModuleRoute("PLACEMENTS");
  const isPlacementHead =
    isGlobalSuperAdminRole(session.roles) || hasModuleAdminFor(session.moduleRoles, "PLACEMENTS");
  const isCoordinator =
    session.roles.includes("PLACEMENT_COORDINATOR") ||
    session.moduleRoles.some(
      (row) => row.module.toUpperCase() === "PLACEMENTS" && row.role === "PLACEMENT_COORDINATOR",
    );
  const isStudent = session.roles.includes("STUDENT");
  const canManageOps = isPlacementHead || isCoordinator;
  const roleLabel = isPlacementHead
    ? "Placement Head"
    : isCoordinator
      ? "Placement Coordinator"
      : isStudent
        ? "Student"
        : "Placements";

  const staffSummary = canManageOps ? await getPlacementStaffSummary() : null;
  const studentSummary = isStudent ? await getPlacementStudentSummary() : null;

  return (
    <DashboardShell
      title={isStudent && !canManageOps ? "Student Placement" : "Dashboard"}
      roleLabel={roleLabel}
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      module="PLACEMENTS"
      pageSubtitle={isStudent && !canManageOps ? "Your placement journey" : undefined}
    >
      <div className="space-y-8">
        {staffSummary ? (
          <PlacementStaffSummaryCards
            summary={staffSummary}
            variant={isCoordinator && !isPlacementHead ? "coordinator" : "head"}
          />
        ) : null}

        {studentSummary ? <StudentPlacementDashboard summary={studentSummary} /> : null}

        {!canManageOps && !isStudent ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Ask an administrator to assign Placement Head, Placement Coordinator, or Student for
            this module.
          </p>
        ) : null}
      </div>
    </DashboardShell>
  );
}
