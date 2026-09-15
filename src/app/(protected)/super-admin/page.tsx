import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getSuperAdminDashboard } from "@/server/services/dashboard/super-admin-dashboard";

export const dynamic = "force-dynamic";

export default async function SuperAdminDashboardPage() {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getSuperAdminDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <DashboardShell
      title="Super Admin Dashboard"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="dashboard" />}
    >
      <div className="space-y-8">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {configured && data && data.activeStudents === 0 && data.activeFaculty === 0 ? (
          <EmptyDashboardState
            title="No students have been added yet"
            description="Institution counts will appear after student and faculty profiles are created."
          />
        ) : null}
        {data ? (
          <>
            <section className="space-y-3">
              <SectionHeader title="Institution snapshot" description="Active records only. Future modules are not shown as empty cards." />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <MetricCard label="Total Students" value={data.activeStudents} hint="Active student profiles" href="/academics/super-admin/students" />
                <MetricCard label="Total Faculty" value={data.activeFaculty} hint="Active faculty profiles" href="/academics/super-admin/faculty" />
                <MetricCard label="Active Programmes" value={data.activeProgrammes} href="/academics/super-admin/academic" />
                <MetricCard label="Active Academic Enrolments" value={data.activeEnrolments} href="/academics/super-admin/students" />
                <MetricCard label="Active Faculty Assignments" value={data.activeAssignments} href="/academics/super-admin/mappings" />
                <MetricCard
                  label="Students Without Academic Enrolment"
                  value={data.studentsWithoutEnrolment}
                  hint="Active students with no ACTIVE enrolment"
                  href="/academics/super-admin/students"
                />
                <MetricCard
                  label="Pending Import Academic Mappings"
                  value={data.pendingImportMappings}
                  hint="Validated import rows waiting to become enrolments"
                  href="/academics/super-admin/pending-mappings"
                />
              </div>
            </section>
            <section className="space-y-3">
              <SectionHeader title="Academic structure" />
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <MetricCard label="Programmes" value={data.structure.programmes} href="/academics/super-admin/academic" />
                <MetricCard label="Batches" value={data.structure.batches} href="/academics/super-admin/academic" />
                <MetricCard label="Semesters" value={data.structure.semesters} href="/academics/super-admin/academic" />
                <MetricCard label="Sections" value={data.structure.sections} href="/academics/super-admin/academic" />
                <MetricCard label="Subjects" value={data.structure.subjects} href="/academics/super-admin/academic" />
              </div>
            </section>
            <section className="space-y-3">
              <SectionHeader title="Recently added / changed" description="Safe activity labels only. Routine dashboard reads are not audited." />
              {data.recent.length === 0 ? (
                <p className="text-sm text-muted-foreground">No recent academic activity yet.</p>
              ) : (
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Latest records</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 text-sm">
                    {data.recent.map((item) => (
                      <p key={`${item.kind}-${item.at}-${item.label}`}>
                        {item.label}
                      </p>
                    ))}
                  </CardContent>
                </Card>
              )}
            </section>
            <TodaysClassesCard metric={data.todaysClasses} href="/academics/super-admin/timetable" label="Open timetable" />
            <section className="space-y-3">
              <SectionHeader title="Quick actions" />
              <div className="flex flex-wrap gap-2">
                <QuickAction href="/academics/super-admin/academic" label="Academic Masters" />
                <QuickAction href="/academics/super-admin/students" label="Students" variant="outline" />
                <QuickAction href="/academics/super-admin/faculty" label="Faculty" variant="outline" />
                <QuickAction href="/academics/super-admin/mappings" label="Faculty Mappings" variant="outline" />
                <QuickAction href="/academics/super-admin/pending-mappings" label="Pending Academic Mappings" variant="outline" />
                <QuickAction href="/academics/super-admin/scopes" label="Coordinator Scopes" variant="outline" />
                <QuickAction href="/academics/super-admin/timetable" label="Timetable" variant="outline" />
              </div>
            </section>
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
