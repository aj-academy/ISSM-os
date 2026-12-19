import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { TimetableManagerWorkspace } from "@/components/timetable/manager-workspace";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { adminTimetableSubnav } from "@/lib/academics/role-desk-nav";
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
    <AcademicsDeskPageChrome
      title="Timetable"
      backFallbackHref="/academics/admin"
      subnavItems={adminTimetableSubnav()}
      subnavAriaLabel="Timetable"
    >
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
            subjects={masters?.subjects ?? []}
            batches={masters?.batches ?? []}
            eligibleFaculty={masters?.faculty ?? []}
            campusName={data.campusName}
            canManageAssignments={data.isAdmin}
            description="Select Programme, Academic Year, Section, or Staff. Click an empty calendar cell in a selected section to assign Subject and Faculty."
            lockClassContext={false}
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
