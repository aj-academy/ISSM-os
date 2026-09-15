import { AcademicPlacementCard } from "@/components/dashboard/academic-placement-card";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { studentNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getStudentDashboard } from "@/server/services/dashboard/student-dashboard";

export const dynamic = "force-dynamic";

export default async function StudentDashboardPage() {
  const session = await guardRoleRoute(["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getStudentDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <DashboardShell
      title="Home"
      roleLabel="Student"
      userName={session.user.full_name}
      nav={<RoleNav current="dashboard" links={studentNavLinks} />}
    >
      <div className="mx-auto max-w-xl space-y-6">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {data ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Welcome, {data.studentName}</CardTitle>
                <CardDescription>
                  {data.registerNumber ? `Register number ${data.registerNumber}` : "Your student identity"}
                </CardDescription>
              </CardHeader>
              <CardContent className="text-sm">
                <p>
                  <span className="text-muted-foreground">Academic status</span>
                  <br />
                  {data.profileStatus}
                </p>
              </CardContent>
            </Card>
            <AcademicPlacementCard
              placement={data.currentAcademicPlacement}
              emptyTitle="Your academic placement has not been assigned yet."
              emptyDescription="Only an ACTIVE enrolment becomes current placement. Older import rows are not used."
            />
            {data.currentAcademicPlacement ? (
              <section className="space-y-3">
                <SectionHeader title="Academic structure" />
                <div className="grid gap-3">
                  <MetricCard label="Current Programme" value={data.currentAcademicPlacement.programmeName} />
                  <MetricCard label="Current Semester" value={data.currentAcademicPlacement.semesterName} />
                  <MetricCard label="Current Section" value={data.currentAcademicPlacement.sectionName} />
                </div>
              </section>
            ) : null}
            <MetricCard
              label="Academic history"
              value={data.previousEnrolmentCount}
              hint="Previous CLOSED enrolments"
            />
            <TodaysClassesCard metric={data.todaysClasses} href="/academics/student/timetable" label="Open timetable" />
            <QuickAction href="/academics/student/profile" label="Open my profile" />
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
