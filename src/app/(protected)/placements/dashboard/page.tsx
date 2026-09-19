import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import {
  PlacementStaffSummaryCards,
  PlacementStudentSummaryCards,
} from "@/components/placement/placement-role-summaries";
import { Button } from "@/components/ui/button";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DRIVES,
  PLACEMENTS_MY_DRIVES,
} from "@/lib/placement/paths";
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
      title="Dashboard"
      roleLabel={roleLabel}
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      module="PLACEMENTS"
    >
      <div className="space-y-8">
        {staffSummary ? (
          <PlacementStaffSummaryCards
            summary={staffSummary}
            variant={isCoordinator && !isPlacementHead ? "coordinator" : "head"}
          />
        ) : null}

        {studentSummary ? <PlacementStudentSummaryCards summary={studentSummary} /> : null}

        {canManageOps ? (
          <section className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href={PLACEMENTS_DRIVES}>View drives</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={PLACEMENTS_COMPANIES}>View companies</Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href={`${PLACEMENTS_DRIVES}?status=IN_PROGRESS`}>View active drives</Link>
            </Button>
          </section>
        ) : null}

        {isStudent ? (
          <section>
            <Button asChild>
              <Link href={PLACEMENTS_MY_DRIVES}>Open my drives</Link>
            </Button>
          </section>
        ) : null}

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
