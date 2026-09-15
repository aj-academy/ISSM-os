import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { coordinatorNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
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
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const query = parseTimetableQuery(params);
  const weekStart = parseWeekStart(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let items: Awaited<ReturnType<typeof listTimetableEntries>>["items"] = [];
  let assignments: Awaited<ReturnType<typeof listTimetableAssignmentOptions>>["assignments"] = [];
  let week: Awaited<ReturnType<typeof resolveManagerWeek>> = [];

  if (configured) {
    try {
      const [list, options] = await Promise.all([
        listTimetableEntries(query),
        listTimetableAssignmentOptions(),
      ]);
      items = list.items;
      assignments = options.assignments;
      if (weekStart) {
        week = await resolveManagerWeek(weekStart);
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Timetable could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Scoped timetable"
      roleLabel="Faculty Coordinator"
      userName={session.user.full_name}
      nav={<RoleNav current="timetable" links={coordinatorNavLinks} />}
    >
      {!configured ? <DashboardUnconfigured /> : null}
      {loadError ? <DashboardError message={loadError} /> : null}
      {configured ? (
        <TimetableManagerWorkspace items={items} assignments={assignments} week={week} weekStart={weekStart} />
      ) : null}
    </DashboardShell>
  );
}
