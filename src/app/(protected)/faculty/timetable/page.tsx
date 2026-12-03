import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { MyTimetableCalendar } from "@/components/timetable/my-timetable-calendar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  DEFAULT_INSTITUTION_TIMEZONE,
  isCivilDate,
  todayCivilDate,
} from "@/lib/timetable/day-of-week";
import { parseWeekStart } from "@/lib/timetable-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveOwnFacultyWeek } from "@/server/services/timetable/resolve";
import { institutionCivilToday } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function FacultyTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();
  const civilToday = configured
    ? ((await institutionCivilToday(session.user.institution_id)) ??
      todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE))
    : todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE);
  const weekStart = parseWeekStart(params, civilToday) ?? parseWeekStart({}, civilToday)!;
  const selectedDate =
    typeof params.date === "string" && isCivilDate(params.date) ? params.date : "";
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
            selectedDate={selectedDate}
            basePath="/faculty/timetable"
            showFaculty={false}
            allowAttendance
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
