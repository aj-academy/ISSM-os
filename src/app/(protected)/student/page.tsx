import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { AcademicPlacementCard } from "@/components/dashboard/academic-placement-card";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getStudentDashboard } from "@/server/services/dashboard/student-dashboard";

export const dynamic = "force-dynamic";

export default async function StudentDashboardPage() {
  await guardRoleRoute(["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getStudentDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <>
      <div className="space-y-5">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {data ? (
          <>
            <Card>
              <CardHeader className="space-y-1 p-4 pb-2">
                <CardTitle className="text-lg">Welcome, {data.studentName}</CardTitle>
              </CardHeader>
              <CardContent className="grid gap-3 p-4 pt-0 sm:grid-cols-2">
                <p>
                  <span className="text-muted-foreground">Register number</span>
                  <br />
                  {data.registerNumber ?? "—"}
                </p>
                <p>
                  <span className="text-muted-foreground">Academic status</span>
                  <br />
                  {data.profileStatus}
                </p>
              </CardContent>
            </Card>

            <section className="space-y-2.5">
              <SectionHeader title="Do next" />
              <div className="flex flex-wrap gap-2">
                <QuickAction href="/academics/student/timetable" label="View Timetable" />
                <QuickAction href="/academics/student/attendance" label="View Attendance" variant="outline" />
                <QuickAction href="/academics/student/assessments" label="Assessments" variant="outline" />
                <QuickAction href="/academics/student/results" label="View Results" variant="outline" />
                <QuickAction href="/academics/student/announcements" label="Announcements" variant="outline" />
              </div>
              <TodaysClassesCard
                metric={data.todaysClasses}
                href="/academics/student/timetable"
                label="Open timetable"
              />
            </section>

            <AcademicOpsPanel
              ops={data.academicOps}
              roleVariant="student"
              assessmentsHref="/academics/student/assessments"
              marksHref="/academics/student/results"
              resultsHref="/academics/student/results"
              notificationsHref="/academics/student/notifications"
              announcementsHref="/academics/student/announcements"
              documentsHref="/academics/student/documents"
              showMarksWorkflow={false}
              showPublishedResults
            />

            <AcademicPlacementCard
              placement={data.currentAcademicPlacement}
              emptyTitle="Your academic placement has not been assigned yet."
              emptyDescription="Contact your coordinator if you expect an active enrolment."
            />

            {data.currentAcademicPlacement ? (
              <section className="space-y-2.5">
                <SectionHeader title="Academic structure" />
                <div className="grid gap-3 sm:grid-cols-3">
                  <MetricCard
                    compact
                    label="Current Programme"
                    value={data.currentAcademicPlacement.programmeName}
                  />
                  <MetricCard
                    compact
                    label="Current Semester"
                    value={data.currentAcademicPlacement.semesterName}
                  />
                  <MetricCard
                    compact
                    label="Current Section"
                    value={data.currentAcademicPlacement.sectionName}
                  />
                </div>
              </section>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <MetricCard
                compact
                label="Academic history"
                value={data.previousEnrolmentCount}
                hint="Previous closed enrolments"
              />
              <QuickAction href="/academics/student/profile" label="Open my profile" variant="outline" />
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
