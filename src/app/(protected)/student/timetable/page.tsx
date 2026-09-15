import { DashboardError, DashboardUnconfigured } from "@/components/dashboard/dashboard-status";
import { studentNavLinks } from "@/components/layout/app-nav-links";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RoleNav } from "@/components/layout/role-nav";
import { WeekSchedule } from "@/components/timetable/week-schedule";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseWeekStart } from "@/lib/timetable-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveOwnStudentWeek } from "@/server/services/timetable/resolve";

export const dynamic = "force-dynamic";

export default async function StudentTimetablePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["STUDENT"]);
  const params = await searchParams;
  const weekStart = parseWeekStart(params);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let week: Awaited<ReturnType<typeof resolveOwnStudentWeek>> = [];

  if (configured && weekStart) {
    try {
      week = await resolveOwnStudentWeek(weekStart);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Your timetable could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My timetable"
      roleLabel="Student"
      userName={session.user.full_name}
      nav={<RoleNav current="timetable" links={studentNavLinks} />}
    >
      <div className="mx-auto max-w-xl space-y-4">
        <Card>
          <CardHeader>
            <CardTitle>This week</CardTitle>
            <CardDescription>
              Classes for your current academic placement only. Drafts are hidden.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {!configured ? <DashboardUnconfigured /> : null}
            {loadError ? <DashboardError message={loadError} /> : null}
            <form className="flex flex-col gap-2 sm:flex-row">
              <input name="week" type="date" defaultValue={weekStart ?? undefined} className="h-11 w-full rounded-md border border-input px-3 text-sm" />
              <button type="submit" className="h-11 rounded-md border border-input px-3 text-sm">
                Show week
              </button>
            </form>
            {weekStart ? <WeekSchedule occurrences={week} mobile /> : (
              <p className="text-sm text-muted-foreground">Choose any date in the week you want to view.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardShell>
  );
}
