import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PlacementStaffSummaryCards } from "@/components/placement/placement-role-summaries";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_DRIVES,
} from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementStaffSummary } from "@/server/services/placement/dashboard-summary";

export const dynamic = "force-dynamic";

export default async function PlacementsAdminPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "MODULE_ADMIN",
    "SUPER_ADMIN",
    "GLOBAL_SUPER_ADMIN",
  ]);
  const summary = await getPlacementStaffSummary();

  return (
    <DashboardShell
      title="Placement Head"
      roleLabel="Placement Head"
      userName={session.user.full_name}
      sidebarCurrent="admin"
      module="PLACEMENTS"
      pageSubtitle="Placement module administration"
    >
      <div className="space-y-6">
        <p className="text-sm text-[var(--issm-muted)]">
          Placement Head manages companies and drives. Eligibility, registrations, attendance,
          assessments, and selection stages open from each drive workspace.
        </p>
        <PlacementStaffSummaryCards summary={summary} variant="head" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
              <CardTitle className="text-base">Placement Drives</CardTitle>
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
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Dashboard</CardTitle>
              <CardDescription>Shared Placement workspace overview</CardDescription>
            </CardHeader>
            <CardContent>
              <Link
                href={PLACEMENTS_DASHBOARD}
                className="text-sm font-medium text-[var(--issm-brand-dark)] hover:underline"
              >
                Open dashboard →
              </Link>
            </CardContent>
          </Card>
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-[var(--issm-muted)]">
          <li>Add or review companies</li>
          <li>Create a drive and set eligibility</li>
          <li>Open the drive for eligible students</li>
          <li>Review registrations, then mark drive attendance</li>
        </ol>
      </div>
    </DashboardShell>
  );
}
