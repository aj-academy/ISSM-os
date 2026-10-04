import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getFacultyDashboard } from "@/server/services/dashboard/faculty-dashboard";

export const dynamic = "force-dynamic";

export default async function FacultyDashboardPage() {
  await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getFacultyDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <>
      <div className="space-y-5">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {data && !data.hasAssignments ? (
          <>
            <EmptyDashboardState
              title="No active classes are currently assigned."
              description="Student directories appear after you are mapped to a class."
              actionHref="/academics/faculty/timetable"
              actionLabel="Open my timetable"
            />
            <TodaysClassesCard
              metric={data.todaysClasses}
              href="/academics/faculty/timetable"
              label="My Timetable"
            />
            <AcademicOpsPanel
              ops={data.academicOps}
              roleVariant="faculty"
              assessmentsHref="/academics/faculty/assessments"
              marksHref="/academics/faculty/marks"
              notificationsHref="/academics/faculty/notifications"
              announcementsHref="/academics/faculty/announcements"
              documentsHref="/academics/faculty/documents"
            />
          </>
        ) : null}
        {data?.hasAssignments ? (
          <>
            <section className="space-y-2.5">
              <SectionHeader title="Do next" />
              <div className="flex flex-wrap gap-2">
                <QuickAction href="/academics/faculty/attendance" label="Take Attendance" />
                <QuickAction href="/academics/faculty/assessments/new" label="Create Assessment" variant="outline" />
                <QuickAction href="/academics/faculty/marks" label="Enter Marks" variant="outline" />
                <QuickAction href="/academics/faculty/timetable" label="My Timetable" variant="outline" />
                <QuickAction href="/academics/faculty/classes" label="My Classes" variant="outline" />
              </div>
              <TodaysClassesCard
                metric={data.todaysClasses}
                href="/academics/faculty/timetable"
                label="My Timetable"
              />
            </section>

            <AcademicOpsPanel
              ops={data.academicOps}
              roleVariant="faculty"
              assessmentsHref="/academics/faculty/assessments"
              marksHref="/academics/faculty/marks"
              notificationsHref="/academics/faculty/notifications"
              announcementsHref="/academics/faculty/announcements"
              documentsHref="/academics/faculty/documents"
            />

            <section className="space-y-2.5">
              <SectionHeader title="My academic work" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <MetricCard
                  compact
                  label="My Active Classes"
                  value={data.activeClassCount}
                  href="/academics/faculty/classes"
                />
                <MetricCard compact label="My Subjects" value={data.subjectCount} />
                <MetricCard compact label="My Sections" value={data.sectionCount} />
                <MetricCard compact label="My Mapped Students" value={data.mappedStudentCount} />
              </div>
            </section>

            <section className="space-y-2.5">
              <SectionHeader title="My classes" />
              <div className="grid gap-3 md:grid-cols-2">
                {data.classes.map((row) => (
                  <Card key={row.assignmentId}>
                    <CardHeader className="space-y-1 p-4 pb-2">
                      <CardTitle className="text-base">{row.subjectName}</CardTitle>
                      <CardDescription>
                        {row.programmeName} · {row.batchName} · {row.semesterName} · {row.sectionName}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="flex flex-wrap gap-2 p-4 pt-0">
                      <QuickAction
                        href={`/academics/faculty/classes/${row.assignmentId}`}
                        label="Open class"
                        variant="outline"
                      />
                      <QuickAction
                        href="/academics/faculty/attendance"
                        label="Take attendance"
                        variant="outline"
                      />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </>
  );
}
