import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesPanel } from "@/components/dashboard/todays-classes-panel";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getSuperAdminDashboard } from "@/server/services/dashboard/super-admin-dashboard";

export const dynamic = "force-dynamic";

export default async function AcademicAdminDashboardPage() {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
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
      title="Admin Dashboard"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="dashboard"
      suppressPageTitle
    >
      <div className="space-y-5">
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
            <section className="space-y-2.5">
              <SectionHeader title="Academic Structure" />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                <MetricCard
                  compact
                  label="Programmes"
                  value={data.structure.programmes}
                  href="/academics/admin/academic?tab=programmes"
                />
                <MetricCard
                  compact
                  label="Batches"
                  value={data.structure.batches}
                  href="/academics/admin/academic?tab=batches"
                />
                <MetricCard
                  compact
                  label="Semesters"
                  value={data.structure.semesters}
                  href="/academics/admin/academic?tab=semesters"
                />
                <MetricCard
                  compact
                  label="Sections"
                  value={data.structure.sections}
                  href="/academics/admin/academic?tab=sections"
                />
                <MetricCard
                  compact
                  label="Subjects"
                  value={data.structure.subjects}
                  href="/academics/admin/academic?tab=subjects"
                />
              </div>
            </section>

            <section className="space-y-2.5">
              <SectionHeader title="People & Academic Operations" />
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <MetricCard
                  compact
                  label="Students"
                  value={data.activeStudents}
                  href="/academics/admin/students"
                />
                <MetricCard
                  compact
                  label="Faculty"
                  value={data.activeFaculty}
                  href="/academics/admin/faculty"
                />
                <MetricCard
                  compact
                  label="Active Enrolments"
                  value={data.activeEnrolments}
                  href="/academics/admin/students"
                />
                <MetricCard
                  compact
                  label="Pending Mappings"
                  value={data.pendingImportMappings}
                  href="/academics/admin/pending-mappings"
                />
              </div>
            </section>

            <AcademicOpsPanel
              ops={data.academicOps}
              todayHref="/academics/admin/timetable"
              assessmentsHref="/academics/admin/assessments"
              marksHref="/academics/admin/marks"
              notificationsHref="/academics/admin/notifications"
              announcementsHref="/academics/admin/announcements"
              documentsHref="/academics/admin/documents"
              todaysClasses={data.todaysClasses}
            />

            <section className="grid gap-4 lg:grid-cols-2">
              <Card className="h-full shadow-none">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Latest Records</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {data.recent.length === 0 ? (
                    <p className="text-muted-foreground">No recent academic activity yet.</p>
                  ) : (
                    data.recent.map((item) => (
                      <p key={`${item.kind}-${item.at}-${item.label}`} className="text-[var(--issm-ink)]">
                        {item.label}
                      </p>
                    ))
                  )}
                </CardContent>
              </Card>
              <TodaysClassesPanel metric={data.todaysClasses} />
            </section>
          </>
        ) : null}
      </div>
    </DashboardShell>
  );
}
