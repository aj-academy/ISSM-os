import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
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
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
} from "@/types/roles";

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

  return (
    <DashboardShell
      title="Placements"
      roleLabel={roleLabel}
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      module="PLACEMENTS"
      pageSubtitle="Placement workspace"
    >
      <div className="space-y-6">
        <p className="text-sm text-[var(--issm-muted)]">
          Manage employer companies, placement drives, eligibility, registrations, and attendance.
        </p>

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
                <CardDescription>Eligibility, registrations, attendance</CardDescription>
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
              <CardDescription>Respond to open eligible placement drives</CardDescription>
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
            Your account has Placements access. Ask an administrator if you need company or drive
            management, or student registration.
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
