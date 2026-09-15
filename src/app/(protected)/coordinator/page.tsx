import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { ScopeSummary } from "@/components/dashboard/scope-summary";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getCoordinatorDashboard } from "@/server/services/dashboard/coordinator-dashboard";

export const dynamic = "force-dynamic";

export default async function CoordinatorDashboardPage() {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getCoordinatorDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <DashboardShell
      title="Coordinator Dashboard"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      nav={<RoleNav current="dashboard" links={coordinatorNavLinks} />}
    >
      <div className="space-y-8">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {data && !data.hasScope ? (
          <EmptyDashboardState
            title="No academic scope has been assigned to your account."
            description="Institution-wide student and faculty statistics are not available. Ask a Super Admin to assign coordinator scope."
          />
        ) : null}
        {data?.hasScope ? (
          <>
            <ScopeSummary scopes={data.scopes} />
            <section className="space-y-3">
              <SectionHeader
                title="Work in my scope"
                description="Every count is limited by user_role_scopes. Other programmes are not included."
              />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <MetricCard
                  label="Students in My Scope"
                  value={data.studentsInScope}
                  hint="ACTIVE enrolments inside assigned scope"
                  href="/academics/coordinator/enrolments"
                />
                <MetricCard
                  label="Active Faculty Assignments in My Scope"
                  value={data.assignmentsInScope}
                  href="/academics/coordinator/mappings"
                />
                <MetricCard
                  label="Faculty Teaching in My Scope"
                  value={data.facultyTeachingInScope}
                  hint="Distinct faculty from ACTIVE assignments"
                />
                <MetricCard label="Sections in My Scope" value={data.sectionsInScope} />
                <MetricCard
                  label="Subjects Currently Assigned in My Scope"
                  value={data.subjectsAssignedInScope}
                />
              </div>
            </section>
            <section className="space-y-3">
              <SectionHeader title="Recent mapping activity" />
              {data.recentAssignments.length === 0 ? (
                <p className="text-sm text-muted-foreground">No recent mappings in your scope.</p>
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Latest mappings</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {data.recentAssignments.map((item) => (
                      <p key={`${item.at}-${item.label}`}>{item.label}</p>
                    ))}
                  </CardContent>
                </Card>
              )}
            </section>
            <TodaysClassesCard metric={data.todaysClasses} href="/academics/coordinator/timetable" label="Open timetable" />
            <section className="space-y-3">
              <SectionHeader title="Quick actions" />
              <div className="flex flex-wrap gap-2">
                <QuickAction href="/academics/coordinator/enrolments" label="View Students in Scope" />
                <QuickAction href="/academics/coordinator/mappings" label="Faculty-Class Mappings" variant="outline" />
                <QuickAction href="/academics/coordinator/mappings" label="Create Mapping" variant="outline" />
                <QuickAction href="/academics/coordinator/mappings" label="End Mapping" variant="outline" />
                <QuickAction href="/academics/coordinator/enrolments" label="View Enrolments" variant="outline" />
              </div>
            </section>
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
