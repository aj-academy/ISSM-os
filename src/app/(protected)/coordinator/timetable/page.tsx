import { TimetableManagerWorkspace } from "@/components/timetable/manager-workspace";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadTimetableManagerWorkspace } from "@/server/services/timetable/load-manager-workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const data = await loadTimetableManagerWorkspace(await searchParams);
  const masters = data.masters;

  return (
    <div className="space-y-3">
      {!data.configured ? <DashboardUnconfigured /> : null}
      {data.loadError ? <DashboardError message={data.loadError} /> : null}
      {data.readLimitNotice ? (
        <p className="text-[13px] text-destructive" role="status">
          {data.readLimitNotice}
        </p>
      ) : null}
      {data.configured && !data.loadError ? (
        <TimetableManagerWorkspace
          basePath="/academics/coordinator/timetable"
          items={data.items}
          assignments={data.assignments}
          staffOptions={data.staffOptions}
          week={data.week}
          weekStart={data.weekStart}
          selectedDate={data.selectedDate}
          initialProgrammeId={data.programmeId}
          initialAcademicYearId={data.academicYearId}
          initialSectionId={data.sectionId}
          initialStaffId={data.staffId}
          initialView={data.view}
          staffHistory={data.staffHistory}
          programmes={masters?.programmes ?? []}
          academicYears={masters?.academicYears ?? []}
          semesters={masters?.semesters ?? []}
          sections={masters?.sections ?? []}
          specializations={masters?.specializations ?? []}
          description="Choose Programme, Academic Year, Section, or Staff within your scope to view schedules and class history."
          lockClassContext={false}
        />
      ) : null}
    </div>
  );
}
