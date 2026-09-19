import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import {
  PlacementStaffSummaryCards,
  PlacementStudentSummaryCards,
} from "@/components/placement/placement-role-summaries";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
      title="Placements"
      roleLabel={roleLabel}
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      module="PLACEMENTS"
      pageSubtitle={
        isStudent
          ? "Your Placement journey"
          : isCoordinator
            ? "Operational Placement workspace"
            : "Placement workspace"
      }
    >
      <div className="space-y-6">
        <p className="text-sm text-[var(--issm-muted)]">
          {isStudent
            ? "View eligible opportunities and respond on My drives. Management tools are not available to students."
            : canManageOps
              ? "Companies, drives, eligibility, registrations, attendance, assessments, and selection stages use the shared Placement workspace. Open a drive for the full operational workspace."
              : "Your account has Placements module access but no Placement business role."}
        </p>

        {staffSummary ? (
          <PlacementStaffSummaryCards
            summary={staffSummary}
            variant={isCoordinator && !isPlacementHead ? "coordinator" : "head"}
          />
        ) : null}

        {studentSummary ? <PlacementStudentSummaryCards summary={studentSummary} /> : null}

        {canManageOps ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Companies</CardTitle>
                <CardDescription>Employer master records</CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href={PLACEMENTS_COMPANIES}
                  className="text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
                >
                  Open companies →
                </Link>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Drives</CardTitle>
                <CardDescription>Eligibility, registrations, attendance, assessments, selection</CardDescription>
              </CardHeader>
              <CardContent>
                <Link
                  href={PLACEMENTS_DRIVES}
                  className="text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
                >
                  Open drives →
                </Link>
              </CardContent>
            </Card>
          </div>
        ) : null}

        {isStudent ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">My drives</CardTitle>
              <CardDescription>Register or mark not interested</CardDescription>
            </CardHeader>
            <CardContent>
              <Link
                href={PLACEMENTS_MY_DRIVES}
                className="text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
              >
                View my drives →
              </Link>
            </CardContent>
          </Card>
        ) : null}

        {!canManageOps && !isStudent ? (
          <p className="text-sm text-[var(--issm-muted)]">
            Ask an administrator to assign Placement Head (module admin), Placement Coordinator, or
            Student for this module. Module access alone does not grant management or student
            actions.
          </p>
        ) : null}

        <Link
          href="/"
          className="inline-block text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline"
        >
          Back to Module Selection
        </Link>
      </div>
    </DashboardShell>
  );
}
