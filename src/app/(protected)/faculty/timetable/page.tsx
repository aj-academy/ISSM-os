import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { WeekSchedule } from "@/components/timetable/week-schedule";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseWeekStart } from "@/lib/timetable-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveOwnFacultyWeek } from "@/server/services/timetable/resolve";

export const dynamic = "force-dynamic";

export default async function FacultyTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const weekStart = parseWeekStart(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let week: Awaited<ReturnType<typeof resolveOwnFacultyWeek>> = [];

  if (configured && weekStart) {
    try {
      week = await resolveOwnFacultyWeek(weekStart);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your timetable could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My timetable"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="timetable"
    >
      <Card>
        <CardHeader className="space-y-1 p-4 pb-2">
          <CardTitle className="text-base">Published classes</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4 pt-0">
          {!configured ? <DashboardUnconfigured /> : null}
          {loadError ? <DashboardError message={loadError} /> : null}
          <form className="flex flex-wrap gap-2">
            <input
              name="week"
              type="date"
              defaultValue={weekStart ?? undefined}
              className="h-[34px] rounded-md border border-input px-3 text-[13px]"
            />
            <button
              type="submit"
              className="h-8 rounded-md border border-input px-3 text-[13px] font-semibold"
            >
              Show week
            </button>
          </form>
          {weekStart ? (
            <WeekSchedule occurrences={week} showFaculty={false} />
          ) : (
            <p className="text-muted-foreground">Choose a date in the week you want to view.</p>
          )}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
