import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import Link from "next/link";
import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { DashboardMetricBars } from "@/components/dashboard/dashboard-metric-bars";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import {
  AcademicsCommandKpi,
  AcademicsCommandKpiGrid,
} from "@/components/dashboard/academics-command-kpi";
import { QuickAction } from "@/components/dashboard/quick-action";
import { ScopeSummary } from "@/components/dashboard/scope-summary";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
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
    <AcademicsDeskPageChrome
      title="Coordinator Dashboard"
      showBack={false}
      className="space-y-5"
    >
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
            <SectionHeader
              title="Coordinator Command Center"
              description="Counts for your assigned academic scope only."
            />
            <AcademicsCommandKpiGrid>
              <AcademicsCommandKpi
                label="Assigned students"
                value={data.studentsInScope}
                href="/academics/coordinator/enrolments"
                icon="students"
                tone="brand"
                hint="Open enrolments"
              />
              <AcademicsCommandKpi
                label="Faculty assignments"
                value={data.assignmentsInScope}
                href="/academics/coordinator/scheduling?step=allocate"
                icon="faculty"
                tone="default"
                hint="Teaching assignments in scope"
              />
              <AcademicsCommandKpi
                label="Sections"
                value={data.sectionsInScope}
                icon="structure"
                tone="success"
                hint="Sections in your scope"
              />
              <AcademicsCommandKpi
                label="Needs attention"
                value={data.academicOps.marks.submitted}
                href="/academics/coordinator/marks"
                icon="attention"
                tone="warning"
                hint="Marks submitted awaiting review"
              />
            </AcademicsCommandKpiGrid>
          </section>

          <section className="grid gap-3 lg:grid-cols-2">
            <DashboardMetricBars
              title="Scope workload"
              items={[
                {
                  label: "Students",
                  value: data.studentsInScope,
                  href: "/academics/coordinator/enrolments",
                },
                {
                  label: "Assignments",
                  value: data.assignmentsInScope,
                  href: "/academics/coordinator/scheduling?step=allocate",
                },
                { label: "Subjects assigned", value: data.subjectsAssignedInScope },
                { label: "Sections", value: data.sectionsInScope },
              ]}
            />
            <DashboardMetricBars
              title="Marks to review"
              items={[
                {
                  label: "Not started",
                  value: data.academicOps.marks.notStarted,
                  href: "/academics/coordinator/marks",
                },
                {
                  label: "Draft",
                  value: data.academicOps.marks.draft,
                  href: "/academics/coordinator/marks",
                },
                {
                  label: "Submitted",
                  value: data.academicOps.marks.submitted,
                  href: "/academics/coordinator/marks",
                },
                {
                  label: "Locked",
                  value: data.academicOps.marks.locked,
                  href: "/academics/coordinator/marks",
                },
              ]}
            />
          </section>

          <TodaysClassesCard
            metric={data.todaysClasses}
            href="/academics/coordinator/scheduling?step=timetable"
            label="Open timetable"
          />

          <AcademicOpsPanel
            ops={data.academicOps}
            roleVariant="coordinator"
            assessmentsHref="/academics/coordinator/assessments"
            marksHref="/academics/coordinator/marks"
            notificationsHref="/academics/coordinator/notifications"
            announcementsHref="/academics/coordinator/announcements"
            documentsHref="/academics/coordinator/documents"
            showQuickActions={false}
          />

          <ScopeSummary scopes={data.scopes} />

          <section className="space-y-2.5">
            <SectionHeader title="Priority actions" />
            <div className="flex flex-wrap gap-2">
              <QuickAction
                href="/academics/coordinator/attendance?tab=ops"
                label="Attendance corrections"
              />
              <QuickAction href="/academics/coordinator/marks" label="Review marks" variant="outline" />
              <QuickAction
                href="/academics/coordinator/scheduling?step=timetable"
                label="Timetable"
                variant="outline"
              />
            </div>
          </section>

          {data.recentAssignments.length > 0 ? (
            <section className="space-y-2.5">
              <SectionHeader title="Recent mappings" />
              <div className="rounded-md border border-[var(--issm-line)] bg-white p-3 text-sm">
                {data.recentAssignments.slice(0, 5).map((item) => (
                  <p key={`${item.at}-${item.label}`} className="text-[var(--issm-ink)]">
                    {item.label}
                  </p>
                ))}
                <Link
                  className="mt-2 inline-block text-[12px] font-semibold text-[var(--issm-navy)] underline-offset-2 hover:underline"
                  href="/academics/coordinator/scheduling?step=allocate"
                >
                  Open Academic Scheduling
                </Link>
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </AcademicsDeskPageChrome>
  );
}
