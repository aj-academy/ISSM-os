import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { academicsPath } from "@/lib/modules/paths";
import { MyTimetableCalendar } from "@/components/timetable/my-timetable-calendar";
import { Card, CardContent } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  DEFAULT_INSTITUTION_TIMEZONE,
  isCivilDate,
  todayCivilDate,
} from "@/lib/timetable/day-of-week";
import { parseWeekStart } from "@/lib/timetable-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getOwnStudentProfile } from "@/server/services/student-management/own-student-profile";
import { resolveOwnStudentWeek } from "@/server/services/timetable/resolve";
import { institutionCivilToday } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function StudentTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, params] = await Promise.all([guardRoleRoute(["STUDENT"]), searchParams]);
  const configured = isPublicSupabaseConfigured();
  const civilToday = configured
    ? ((await institutionCivilToday(session.user.institution_id)) ??
      todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE))
    : todayCivilDate(DEFAULT_INSTITUTION_TIMEZONE);
  const weekStart = parseWeekStart(params, civilToday) ?? parseWeekStart({}, civilToday)!;
  const selectedDate =
    typeof params.date === "string" && isCivilDate(params.date) ? params.date : "";
  let loadError: string | undefined;
  let week: Awaited<ReturnType<typeof resolveOwnStudentWeek>> = [];

  if (configured) {
    try {
      week = await resolveOwnStudentWeek(weekStart);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your timetable could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Timetable"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
    >
      <Card>
        <CardContent className="space-y-3 p-4">
          {!configured ? <DashboardUnconfigured /> : null}
          {loadError ? <DashboardError message={loadError} /> : null}
          {configured && !loadError ? (
            <MyTimetableCalendar
              week={week}
              weekStart={weekStart}
              selectedDate={selectedDate}
              basePath="/academics/student/timetable"
              showFaculty={true}
            />
          ) : null}
        </CardContent>
      </Card>
    </AcademicsDeskPageChrome>
  );
}
