import Link from "next/link";
import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { ScopeSummary } from "@/components/dashboard/scope-summary";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getCoordinatorDashboard } from "@/server/services/dashboard/coordinator-dashboard";

export const dynamic = "force-dynamic";

export default async function CoordinatorDashboardPage() {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getCoordinatorDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <>
      <div className="space-y-5">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {data && !data.hasScope ? (
          <EmptyDashboardState
            title="No academic scope has been assigned to your account."
            description="Ask an administrator to assign coordinator scope before using enrolments and mappings."
          />
        ) : null}
        {data?.hasScope ? (
          <>
            <section className="space-y-2.5">
              <SectionHeader title="Do next" />
              <div className="flex flex-wrap gap-2">
                <QuickAction
                  href="/academics/coordinator/attendance?tab=ops"
                  label="Review attendance corrections"
                />
                <QuickAction href="/academics/coordinator/timetable" label="Today's classes" variant="outline" />
                <QuickAction href="/academics/coordinator/marks" label="Review marks" variant="outline" />
                <QuickAction href="/academics/coordinator/assessments" label="Assessments" variant="outline" />
                <QuickAction href="/academics/coordinator/enrolments" label="Students" variant="outline" />
                <QuickAction href="/academics/coordinator/mappings" label="Mappings" variant="outline" />
              </div>
              <TodaysClassesCard
                metric={data.todaysClasses}
                href="/academics/coordinator/timetable"
                label="Open timetable"
              />
            </section>

            <AcademicOpsPanel
              ops={data.academicOps}
              roleVariant="coordinator"
              assessmentsHref="/academics/coordinator/assessments"
              marksHref="/academics/coordinator/marks"
              notificationsHref="/academics/coordinator/notifications"
              announcementsHref="/academics/coordinator/announcements"
              documentsHref="/academics/coordinator/documents"
            />

            <ScopeSummary scopes={data.scopes} />

            <section className="space-y-2.5">
              <SectionHeader title="Work in my scope" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <MetricCard
                  compact
                  label="Students in My Scope"
                  value={data.studentsInScope}
                  href="/academics/coordinator/enrolments"
                />
                <MetricCard
                  compact
                  label="Active Faculty Assignments in My Scope"
                  value={data.assignmentsInScope}
                  href="/academics/coordinator/mappings"
                />
                <MetricCard
                  compact
                  label="Faculty Teaching in My Scope"
                  value={data.facultyTeachingInScope}
                />
                <MetricCard compact label="Sections in My Scope" value={data.sectionsInScope} />
                <MetricCard
                  compact
                  label="Subjects Currently Assigned in My Scope"
                  value={data.subjectsAssignedInScope}
                />
              </div>
            </section>

            <section className="space-y-2.5">
              <SectionHeader title="Recent mapping activity" />
              {data.recentAssignments.length === 0 ? (
                <p className="text-muted-foreground">
                  No recent mappings in your scope.{" "}
                  <Link
                    className="font-semibold text-[var(--issm-navy)] underline-offset-2 hover:underline"
                    href="/academics/coordinator/mappings"
                  >
                    Open mappings
                  </Link>
                </p>
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Latest mappings</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {data.recentAssignments.map((item) => (
                      <p key={`${item.at}-${item.label}`}>{item.label}</p>
                    ))}
                  </CardContent>
                </Card>
              )}
            </section>
          </>
        ) : null}
      </div>
    </>
  );
}
