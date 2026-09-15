import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { facultyNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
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
      nav={<RoleNav current="dashboard" links={facultyNavLinks} />}
    >
      <div className="space-y-8">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {data && !data.hasAssignments ? (
          <>
            <EmptyDashboardState
              title="No active classes are currently assigned."
              description="Student directories are not available until a Super Admin or Coordinator maps you to a class."
            />
            <TodaysClassesCard metric={data.todaysClasses} href="/academics/faculty/timetable" label="My Timetable" />
          </>
        ) : null}
        {data?.hasAssignments ? (
          <>
            <section className="space-y-3">
              <SectionHeader title="My academic work" description="Counts come from your ACTIVE faculty assignments only." />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <MetricCard label="My Active Classes" value={data.activeClassCount} href="/academics/faculty/classes" />
                <MetricCard label="My Subjects" value={data.subjectCount} hint="Distinct assigned subjects" />
                <MetricCard label="My Sections" value={data.sectionCount} hint="Distinct mapped sections" />
                <MetricCard
                  label="My Mapped Students"
                  value={data.mappedStudentCount}
                  hint="Unique ACTIVE students across your classes"
                />
              </div>
            </section>
            <section className="space-y-3">
              <SectionHeader title="My classes" />
              <div className="grid gap-3 md:grid-cols-2">
                {data.classes.map((row) => (
                  <Card key={row.assignmentId}>
                    <CardHeader>
                      <CardTitle className="text-base">{row.subjectName}</CardTitle>
                      <CardDescription>
                        {row.programmeName} · {row.batchName} · {row.semesterName} · {row.sectionName}
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <QuickAction href={`/academics/faculty/classes/${row.assignmentId}`} label="Open class" variant="outline" />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
            <section className="space-y-3">
              <SectionHeader title="Recently assigned classes" />
              <div className="flex flex-wrap gap-2">
                <TodaysClassesCard metric={data.todaysClasses} href="/academics/faculty/timetable" label="My Timetable" />
                <QuickAction href="/academics/faculty/classes" label="View My Classes" />
                <QuickAction href="/academics/faculty/timetable" label="My Timetable" variant="outline" />
              </div>
            </section>
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
