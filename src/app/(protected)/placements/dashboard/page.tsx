import { PlacementOverallPlacedSection } from "@/components/placement/placement-overall-placed-section";
import { PlacementStaffSummaryCards } from "@/components/placement/placement-role-summaries";
import { StudentPlacementDashboard } from "@/components/placement/student-placement-dashboard";
import { guardModuleRoute } from "@/server/authz/guard-route";
import {
  getPlacementStaffDashboard,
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

  const [staffDashboard, studentSummary] = await Promise.all([
    canManageOps ? getPlacementStaffDashboard() : Promise.resolve(null),
    isStudent ? getPlacementStudentSummary() : Promise.resolve(null),
  ]);

  return (
    <>
      <div className="space-y-8">
        {staffDashboard ? (
          <>
            <PlacementStaffSummaryCards
              dashboard={staffDashboard}
              summary={staffDashboard.summary}
              variant={isCoordinator && !isPlacementHead ? "coordinator" : "head"}
            />
            <PlacementOverallPlacedSection
              placedRows={staffDashboard.placedRows}
              uniqueStudentsPlaced={staffDashboard.summary.uniqueStudentsWithAcceptedOffers}
              totalAcceptedOffers={staffDashboard.summary.acceptedOffers}
              studentsJoined={staffDashboard.summary.joined}
            />
          </>
        ) : null}

        {studentSummary ? <StudentPlacementDashboard summary={studentSummary} /> : null}

        {!canManageOps && !isStudent ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Ask an administrator to assign Placement Head, Placement Coordinator, or Student for
            this module.
          </p>
        ) : null}
      </div>
    </>
  );
}
