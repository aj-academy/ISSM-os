import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { FacultyAttendanceLanding } from "@/components/attendance/faculty-attendance-landing";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  getFacultyOwnAttendanceSummary,
  listFacultyPeriodClassesForDate,
  listFacultyTwiceDailySummaries,
  resolveFacultyAttendanceToday,
} from "@/server/services/attendance";

export const dynamic = "force-dynamic";

type ModeTab = "MORNING" | "AFTERNOON" | "PERIOD_WISE";

function parseMode(raw: string | undefined): ModeTab {
  if (raw === "afternoon") return "AFTERNOON";
  if (raw === "period" || raw === "period_wise" || raw === "period-wise") return "PERIOD_WISE";
  return "MORNING";
}

function shiftCivilDate(iso: string, days: number) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export default async function FacultyAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; mode?: string }>;
}) {
  await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();

  let today = "";
  let attendanceDate = "";
  let loadError: string | undefined;
  let twiceDaily: Awaited<ReturnType<typeof listFacultyTwiceDailySummaries>> = [];
  let periodClasses: Awaited<ReturnType<typeof listFacultyPeriodClassesForDate>> = [];
  let summary: Awaited<ReturnType<typeof getFacultyOwnAttendanceSummary>> | null = null;
  const mode = parseMode(params.mode);

  if (configured) {
    try {
      today = await resolveFacultyAttendanceToday();
      attendanceDate = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
      if (attendanceDate > today) {
        loadError = "Future attendance dates are not allowed.";
        attendanceDate = today;
      }
      const summaryFrom = shiftCivilDate(today, -30);
      const [summaryResult, classResult] = await Promise.allSettled([
        getFacultyOwnAttendanceSummary({ fromDate: summaryFrom, toDate: today }),
        mode === "PERIOD_WISE"
          ? listFacultyPeriodClassesForDate(attendanceDate)
          : listFacultyTwiceDailySummaries({
              attendanceDate,
              dailySlot: mode,
            }),
      ]);
      if (summaryResult.status === "fulfilled") summary = summaryResult.value;
      if (classResult.status === "fulfilled") {
        if (mode === "PERIOD_WISE") {
          periodClasses = classResult.value as typeof periodClasses;
        } else {
          twiceDaily = classResult.value as typeof twiceDaily;
        }
      } else if (!loadError) {
        loadError = "Attendance could not be loaded.";
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Attendance could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title="Attendance"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <div className="space-y-3">
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {configured ? (
          <FacultyAttendanceLanding
            today={today || attendanceDate}
            initialDate={attendanceDate || today}
            initialMode={mode}
            twiceDaily={twiceDaily}
            periodClasses={periodClasses}
            dateError={loadError}
            summary={summary}
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
