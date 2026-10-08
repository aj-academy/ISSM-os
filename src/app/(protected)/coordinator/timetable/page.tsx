import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { TimetableManagerWorkspace } from "@/components/timetable/manager-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseTimetableQuery, parseWeekStart } from "@/lib/timetable-query";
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
  const weekStart = parseWeekStart(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let assignments: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["assignments"] = [];
  let masters: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["masters"] | null = null;
  let week: Awaited<ReturnType<typeof resolveManagerWeek>> = [];

  if (configured) {
    try {
      const [list, options] = await Promise.all([
        listTimetableEntries(query),
        listTimetableAssignmentOptions(),
      ]);
      items = list.items;
      assignments = options.assignments;
      masters = options.masters;
      if (weekStart) {
        week = await resolveManagerWeek(weekStart);
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Timetable could not be loaded.";
    }
  }

  return (
    <>
      {!configured ? <DashboardUnconfigured /> : null}
      {loadError ? <DashboardError message={loadError} /> : null}
      {configured ? (
        <TimetableManagerWorkspace
          items={items}
          assignments={assignments}
          week={week}
          weekStart={weekStart}
          programmes={masters?.programmes}
          semesters={masters?.semesters}
          sections={masters?.sections}
          academicYears={masters?.academicYears}
        />
      ) : null}
    </>
  );
}
