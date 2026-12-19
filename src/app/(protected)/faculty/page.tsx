import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { FacultyScopedStudentRosterTable } from "@/components/academic/faculty-scoped-student-roster";
import { AcademicOpsPanel } from "@/components/dashboard/academic-ops-panel";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { DashboardMetricBars } from "@/components/dashboard/dashboard-metric-bars";
import { EmptyDashboardState } from "@/components/dashboard/empty-dashboard-state";
import { MetricCard } from "@/components/dashboard/metric-card";
import { QuickAction } from "@/components/dashboard/quick-action";
import { SectionHeader } from "@/components/dashboard/section-header";
import { TodaysClassesCard } from "@/components/dashboard/todays-classes-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getOwnPastoralCounts } from "@/server/services/academic-mapping/house-and-class-rosters";
import {
  getFacultyDashboard,
  listOwnFacultyAssignedStudents,
} from "@/server/services/dashboard/faculty-dashboard";

export const dynamic = "force-dynamic";

export default async function FacultyDashboardPage() {
  await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  const [data, pastoral, assignedStudents] = configured
    ? await Promise.all([
        getFacultyDashboard().catch((error) => {
          loadError = isAppError(error) ? error.safeMessage : "Dashboard could not be loaded.";
          return null;
        }),
        getOwnPastoralCounts().catch(() => null),
        listOwnFacultyAssignedStudents().catch(() => []),
      ])
    : [null, null, []];

  return (
    <AcademicsDeskPageChrome title="Faculty Dashboard" showBack={false} className="space-y-5">
      {!configured ? <DashboardUnconfigured /> : null}
      {loadError ? <DashboardError message={loadError} /> : null}
      {data && !data.hasAssignments ? (
        <>
          {pastoral && (pastoral.classTeacherSections > 0 || pastoral.mentorHouses > 0) ? (
            <section className="space-y-2.5">
              <SectionHeader title="Class teacher & mentoring" />
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {pastoral.classTeacherSections > 0 ? (
                  <MetricCard
                    compact
                    label="Class students"
                    value={pastoral.classStudents}
                    href="/academics/faculty/class-students"
                  />
                ) : null}
                {pastoral.mentorHouses > 0 ? (
                  <MetricCard
                    compact
                    label="My mentees"
                    value={pastoral.mentees}
                    href="/academics/faculty/mentees"
                  />
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {pastoral.classTeacherSections > 0 ? (
                  <QuickAction href="/academics/faculty/class-students" label="My Class Students" />
                ) : null}
                {pastoral.mentorHouses > 0 ? (
                  <QuickAction
                    href="/academics/faculty/mentees"
                    label="My Mentees"
                    variant="outline"
                  />
                ) : null}
              </div>
            </section>
          ) : (
            <EmptyDashboardState
              title="No active classes are currently assigned."
              description="Student directories appear after you are mapped to a class."
              actionHref="/academics/faculty/timetable"
              actionLabel="Open my timetable"
            />
          )}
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
            documentsHref="/academics/faculty/teaching-materials"
            documentsLabel="Teaching Materials"
            showQuickActions={false}
          />
        </>
      ) : null}
      {data?.hasAssignments ? (
        <>
          <section className="space-y-2.5">
            <SectionHeader title="Overview" />
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <MetricCard
                compact
                label="My classes"
                value={data.activeClassCount}
                href="/academics/faculty/timetable"
              />
              <MetricCard compact label="Subjects" value={data.subjectCount} />
              <MetricCard compact label="Sections" value={data.sectionCount} />
              <MetricCard compact label="Mapped students" value={data.mappedStudentCount} />
              {pastoral && pastoral.classTeacherSections > 0 ? (
                <MetricCard
                  compact
                  label="Class students"
                  value={pastoral.classStudents}
                  href="/academics/faculty/class-students"
                />
              ) : null}
              {pastoral && pastoral.mentorHouses > 0 ? (
                <MetricCard
                  compact
                  label="My mentees"
                  value={pastoral.mentees}
                  href="/academics/faculty/mentees"
                />
              ) : null}
            </div>
          </section>

          <section className="grid gap-3 lg:grid-cols-2">
            <DashboardMetricBars
              title="My teaching load"
              items={[
                { label: "Classes", value: data.activeClassCount, href: "/academics/faculty/timetable" },
                { label: "Subjects", value: data.subjectCount },
                { label: "Sections", value: data.sectionCount },
                { label: "Students", value: data.mappedStudentCount },
              ]}
            />
            <DashboardMetricBars
              title="Marks progress"
              items={[
                {
                  label: "To start",
                  value: data.academicOps.marks.notStarted,
                  href: "/academics/faculty/marks",
                },
                {
                  label: "Drafts",
                  value: data.academicOps.marks.draft,
                  href: "/academics/faculty/marks",
                },
                {
                  label: "Submitted",
                  value: data.academicOps.marks.submitted,
                  href: "/academics/faculty/marks",
                },
                {
                  label: "Published",
                  value: data.academicOps.marks.published,
                  href: "/academics/faculty/marks",
                },
              ]}
            />
          </section>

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
            documentsHref="/academics/faculty/teaching-materials"
            documentsLabel="Teaching Materials"
            showQuickActions={false}
          />

          <section className="space-y-2.5">
            <SectionHeader title="Assigned Students" />
            <FacultyScopedStudentRosterTable
              tableId="faculty-landing-assigned-students"
              groupHeader="Programme · Batch · Semester · Section"
              rows={assignedStudents}
              emptyMessage="No students are assigned to your active classes yet."
            />
          </section>

          <section className="space-y-2.5">
            <SectionHeader title="Priority actions" />
            <div className="flex flex-wrap gap-2">
              <QuickAction href="/academics/faculty/marks" label="Enter Marks" />
              <QuickAction href="/academics/faculty/assessments/new" label="Create Assessment" variant="outline" />
              {pastoral && pastoral.classTeacherSections > 0 ? (
                <QuickAction
                  href="/academics/faculty/class-students"
                  label="My Class Students"
                  variant="outline"
                />
              ) : null}
              {pastoral && pastoral.mentorHouses > 0 ? (
                <QuickAction
                  href="/academics/faculty/mentees"
                  label="My Mentees"
                  variant="outline"
                />
              ) : null}
            </div>
          </section>

          <section className="space-y-2.5">
            <SectionHeader title="My classes" />
            <div className="grid gap-3 md:grid-cols-2">
              {data.classes.slice(0, 4).map((row) => (
                <Card key={row.assignmentId}>
                  <CardHeader className="space-y-1 p-4 pb-2">
                    <CardTitle className="text-base">{row.subjectName}</CardTitle>
                    <CardDescription>
                      {row.programmeName} · {row.semesterName} · {row.sectionName}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-wrap gap-2 p-4 pt-0">
                    <QuickAction
                      href="/academics/faculty/timetable"
                      label="Open timetable"
                      variant="outline"
                    />
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        </>
      ) : null}
    </AcademicsDeskPageChrome>
  );
}
