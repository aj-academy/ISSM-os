import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { MyTimetableCalendar } from "@/components/timetable/my-timetable-calendar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseWeekStart } from "@/lib/timetable-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveOwnFacultyWeek } from "@/server/services/timetable/resolve";

export const dynamic = "force-dynamic";

function defaultWeekStart() {
  const base = new Date();
  const day = base.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  base.setDate(base.getDate() + mondayOffset);
  return base.toISOString().slice(0, 10);
}

export default async function FacultyTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const weekStart = parseWeekStart(params) ?? defaultWeekStart();
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let week: Awaited<ReturnType<typeof resolveOwnFacultyWeek>> = [];

  if (configured) {
    try {
      week = await resolveOwnFacultyWeek(weekStart);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your timetable could not be loaded.";
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-1 p-4 pb-2">
        <CardTitle className="text-base">My Timetable</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 p-4 pt-0">
        {!configured ? <DashboardUnconfigured /> : null}
        {loadError ? <DashboardError message={loadError} /> : null}
        {configured && !loadError ? (
          <MyTimetableCalendar
            week={week}
            weekStart={weekStart}
            basePath="/faculty/timetable"
            showFaculty={false}
            allowAttendance
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
