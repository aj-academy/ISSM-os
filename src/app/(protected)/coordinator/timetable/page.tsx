import { DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { TimetableManagerWorkspace } from "@/components/timetable/manager-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseTimetableContext, parseTimetableQuery, parseWeekStart } from "@/lib/timetable-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listTimetableEntries } from "@/server/services/timetable/entries";
import { listTimetableAssignmentOptions } from "@/server/services/timetable/options";
import { resolveManagerWeek } from "@/server/services/timetable/resolve";

export const dynamic = "force-dynamic";

export default async function CoordinatorTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const query = parseTimetableQuery(params);
  const context = parseTimetableContext(params);
  const weekStart =
    parseWeekStart(params, new Date().toISOString().slice(0, 10)) ??
    new Date().toISOString().slice(0, 10);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let assignments: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["assignments"] = [];
  let masters: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["masters"] | null = null;
  let week: Awaited<ReturnType<typeof resolveManagerWeek>> = [];

  if (configured) {
    try {
      const [list, options] = await Promise.all([
        listTimetableEntries({
          ...query,
          sectionId: context.sectionId || undefined,
          programmeId: context.programmeId || undefined,
          pageSize: 100,
        }),
        listTimetableAssignmentOptions(),
      ]);
      items = list.items;
      assignments = options.assignments;
      masters = options.masters;
      week = await resolveManagerWeek(weekStart, {
        sectionId: context.sectionId || undefined,
      });
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Timetable could not be loaded.";
    }
  }

  return (
    <>
      {!configured ? <DashboardUnconfigured /> : null}
      {configured ? (
        <TimetableManagerWorkspace
          key={`${context.programmeId}:${context.academicYearId}:${context.sectionId}:${context.view}:${weekStart}`}
          basePath="/academics/coordinator/timetable"
          items={items}
          assignments={assignments}
          week={week}
          weekStart={weekStart}
          initialProgrammeId={context.programmeId}
          initialAcademicYearId={context.academicYearId}
          initialSectionId={context.sectionId}
          initialView={context.view}
          loadError={loadError}
          programmes={masters?.programmes}
          semesters={masters?.semesters}
          sections={masters?.sections}
          academicYears={masters?.academicYears}
          specializations={masters?.specializations}
          description="Schedule classes from existing teaching assignments in your scope. Select Programme, Academic Year, and Section first. Publish when the week is ready — Faculty My Timetable shows published entries only."
        />
      ) : null}
    </>
  );
}
