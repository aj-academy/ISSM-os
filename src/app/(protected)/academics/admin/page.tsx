import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { DashboardMetricBars } from "@/components/dashboard/dashboard-metric-bars";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesPanel } from "@/components/dashboard/todays-classes-panel";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getSuperAdminDashboard } from "@/server/services/dashboard/super-admin-dashboard";

export const dynamic = "force-dynamic";

export default async function AcademicAdminDashboardPage() {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const data = configured
    ? await getSuperAdminDashboard().catch((error) => {
        loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
        return null;
      })
    : null;

  return (
    <div className="space-y-5">
      {!configured ? <DashboardUnconfigured /> : null}
      {loadError ? <DashboardError message={loadError} /> : null}
      {configured && data && data.activeStudents === 0 && data.activeFaculty === 0 ? (
        <EmptyDashboardState
          title="No students have been added yet"
          description="Institution counts will appear after student and faculty profiles are created."
          actionHref="/academics/admin/students"
          actionLabel="Add students"
        />
      ) : null}
      {data ? (
        <>
          <section className="space-y-2.5">
            <SectionHeader title="Overview" />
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

          <section className="grid gap-3 lg:grid-cols-2">
            <DashboardMetricBars
              title="Academic Structure"
              items={[
                {
                  label: "Programmes",
                  value: data.structure.programmes,
                  href: "/academics/admin/academic?tab=programmes",
                },
                {
                  label: "Batches",
                  value: data.structure.batches,
                  href: "/academics/admin/academic?tab=batches",
                },
                {
                  label: "Semesters",
                  value: data.structure.semesters,
                  href: "/academics/admin/academic?tab=semesters",
                },
                {
                  label: "Sections",
                  value: data.structure.sections,
                  href: "/academics/admin/academic?tab=sections",
                },
                {
                  label: "Subjects",
                  value: data.structure.subjects,
                  href: "/academics/admin/academic?tab=subjects",
                },
              ]}
            />
            <DashboardMetricBars
              title="Marks workflow"
              items={[
                {
                  label: "Not started",
                  value: data.academicOps.marks.notStarted,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Draft",
                  value: data.academicOps.marks.draft,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Submitted",
                  value: data.academicOps.marks.submitted,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Locked",
                  value: data.academicOps.marks.locked,
                  href: "/academics/admin/marks",
                },
                {
                  label: "Published",
                  value: data.academicOps.marks.published,
                  href: "/academics/admin/marks",
                },
              ]}
            />
          </section>

          <AcademicOpsPanel
            ops={data.academicOps}
            roleVariant="admin"
            assessmentsHref="/academics/admin/assessments"
            marksHref="/academics/admin/marks"
            notificationsHref="/academics/admin/notifications"
            announcementsHref="/academics/admin/announcements"
            documentsHref="/academics/admin/documents"
            showQuickActions={false}
          />

          <section className="space-y-2.5">
            <SectionHeader title="Priority actions" />
            <div className="flex flex-wrap gap-2">
              {data.pendingImportMappings > 0 ? (
                <QuickAction
                  href="/academics/admin/pending-mappings"
                  label={`Pending mappings (${data.pendingImportMappings})`}
                />
              ) : null}
              <QuickAction href="/academics/admin/students" label="Add Student" />
              <QuickAction href="/academics/admin/timetable" label="Timetable" variant="outline" />
              <QuickAction href="/academics/admin/marks" label="Marks" variant="outline" />
            </div>
          </section>

          <TodaysClassesPanel metric={data.todaysClasses} />
        </>
      ) : null}
    </div>
  );
}
