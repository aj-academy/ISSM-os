import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { facultyNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
import { WeekSchedule } from "@/components/timetable/week-schedule";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
      nav={<RoleNav current="timetable" links={facultyNavLinks} />}
    >
      <Card>
        <CardHeader>
          <CardTitle>Published classes</CardTitle>
          <CardDescription>Read only. Drafts are not shown. Select a week to view your published schedule.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {!configured ? <DashboardUnconfigured /> : null}
          {loadError ? <DashboardError message={loadError} /> : null}
          <form className="flex flex-wrap gap-2">
            <input name="week" type="date" defaultValue={weekStart ?? undefined} className="h-10 rounded-md border border-input px-3 text-sm" />
            <button type="submit" className="h-10 rounded-md border border-input px-3 text-sm">
              Show week
            </button>
          </form>
          {weekStart ? <WeekSchedule occurrences={week} showFaculty={false} /> : (
            <p className="text-sm text-muted-foreground">Choose a date in the week you want to view.</p>
          )}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}
