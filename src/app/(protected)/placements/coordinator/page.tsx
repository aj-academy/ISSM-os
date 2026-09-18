import Link from "next/link";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PlacementStaffSummaryCards } from "@/components/placement/placement-role-summaries";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  PLACEMENTS_COMPANIES,
  PLACEMENTS_DASHBOARD,
  PLACEMENTS_DRIVES,
} from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementStaffSummary } from "@/server/services/placement/dashboard-summary";

export const dynamic = "force-dynamic";

export default async function PlacementsCoordinatorPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["PLACEMENT_COORDINATOR"]);
  const summary = await getPlacementStaffSummary();

  return (
    <DashboardShell
      title="Placement Coordinator"
      roleLabel="Placement Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="coordinator"
      module="PLACEMENTS"
      pageSubtitle="Operational placement workspace"
    >
      <div className="space-y-6">
        <p className="text-sm text-[var(--issm-muted)]">
          Day-to-day Placement operations on companies and drives. Prefer open and in-progress
          drives for registrations and attendance.
        </p>
        <PlacementStaffSummaryCards summary={summary} variant="coordinator" />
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
        <Link
          href={PLACEMENTS_DASHBOARD}
          className="inline-block text-[11px] font-bold text-[var(--issm-brand-dark)] hover:underline"
        >
          Dashboard
        </Link>
      </div>
    </DashboardShell>
  );
}
