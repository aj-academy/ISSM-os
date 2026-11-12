import { TimetableManagerWorkspace } from "@/components/timetable/manager-workspace";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadTimetableManagerWorkspace } from "@/server/services/timetable/load-manager-workspace";

export const dynamic = "force-dynamic";

export default async function AcademicsAdminTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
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
          basePath="/academics/admin/timetable"
          items={data.items}
          assignments={data.assignments}
          week={data.week}
          weekStart={data.weekStart}
          initialProgrammeId={data.programmeId}
          initialAcademicYearId={data.academicYearId}
          initialSectionId={data.sectionId}
          initialView={data.view}
          programmes={masters?.programmes ?? []}
          academicYears={masters?.academicYears ?? []}
          semesters={masters?.semesters ?? []}
          sections={masters?.sections ?? []}
          specializations={masters?.specializations ?? []}
          description="Select Academic Year, Programme, and Section. Click a period cell to choose Subject and Faculty, then save."
          lockClassContext={false}
          allowBatchPrepare
        />
      ) : null}
    </div>
  );
}
