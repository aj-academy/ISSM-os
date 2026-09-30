import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getFacultyDashboard } from "@/server/services/dashboard/faculty-dashboard";

export const dynamic = "force-dynamic";

export default async function FacultyDashboardPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getFacultyDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <DashboardShell
      title="My Dashboard"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      suppressPageTitle
    >
      <div className="space-y-5">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {data && !data.hasAssignments ? (
          <>
            <EmptyDashboardState
              title="No active classes are currently assigned."
              description="Student directories appear after you are mapped to a class."
            />
            <TodaysClassesCard metric={data.todaysClasses} href="/academics/faculty/timetable" label="My Timetable" />
            <AcademicOpsPanel
              ops={data.academicOps}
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
                    <CardContent className="p-4 pt-0">
                      <QuickAction
                        href={`/academics/faculty/classes/${row.assignmentId}`}
                        label="Open class"
                        variant="outline"
                      />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
            <section className="space-y-2.5">
              <SectionHeader title="Quick actions" />
              <div className="flex flex-wrap gap-2">
                <TodaysClassesCard metric={data.todaysClasses} href="/academics/faculty/timetable" label="My Timetable" />
                <QuickAction href="/academics/faculty/classes" label="View My Classes" />
                <QuickAction href="/academics/faculty/attendance" label="My Attendance" variant="outline" />
                <QuickAction href="/academics/faculty/timetable" label="My Timetable" variant="outline" />
              </div>
            </section>
            <AcademicOpsPanel
              ops={data.academicOps}
              assessmentsHref="/academics/faculty/assessments"
              marksHref="/academics/faculty/marks"
              notificationsHref="/academics/faculty/notifications"
              announcementsHref="/academics/faculty/announcements"
              documentsHref="/academics/faculty/documents"
            />
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
