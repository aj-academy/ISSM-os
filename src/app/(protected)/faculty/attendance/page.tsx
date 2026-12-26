import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { FacultyAttendanceLanding } from "@/components/attendance/faculty-attendance-landing";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { addCivilDays } from "@/lib/timetable/day-of-week";
import { requireRole } from "@/server/authz/require-user";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  getFacultyOwnAttendanceSummary,
  listFacultyPeriodOccurrencesInRange,
  resolveAttendanceCivilDate,
} from "@/server/services/attendance";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function FacultyAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; date?: string; mode?: string }>;
}) {
  await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();

  let today = "";
  let fromDate = "";
  let toDate = "";
  let loadError: string | undefined;
  let occurrences: Awaited<ReturnType<typeof listFacultyPeriodOccurrencesInRange>> = [];
  let summary: Awaited<ReturnType<typeof getFacultyOwnAttendanceSummary>> | null = null;
  let institutionTimeZone: string | null = null;

  if (configured) {
    try {
      const actor = await requireRole(["FACULTY"]);
      institutionTimeZone = await getInstitutionTimezone(actor.user.institution_id);
      today = await resolveAttendanceCivilDate(actor.user.institution_id);
      // Legacy ?date= still accepted as a single-day window.
      if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) && !params.from && !params.to) {
        fromDate = params.date;
        toDate = params.date;
      } else {
        fromDate =
          params.from && /^\d{4}-\d{2}-\d{2}$/.test(params.from)
            ? params.from
            : addCivilDays(today, -7);
        toDate =
          params.to && /^\d{4}-\d{2}-\d{2}$/.test(params.to)
            ? params.to
            : addCivilDays(today, 7);
      }
      if (fromDate > toDate) {
        loadError = "Date range start must be on or before the end date.";
        fromDate = addCivilDays(today, -7);
        toDate = addCivilDays(today, 7);
      }
      const summaryFrom = addCivilDays(today, -30);
      const [summaryResult, occurrenceResult] = await Promise.all([
        getFacultyOwnAttendanceSummary({ fromDate: summaryFrom, toDate: today }),
        listFacultyPeriodOccurrencesInRange({ fromDate, toDate }),
      ]);
      summary = summaryResult;
      occurrences = occurrenceResult;
      void params.mode; // Morning/Afternoon moved to My Class Students.
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Attendance could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="Attendance"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <div className="space-y-3">
        {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
        {configured ? (
          <FacultyAttendanceLanding
            today={today || fromDate}
            fromDate={fromDate || today}
            toDate={toDate || today}
            occurrences={occurrences}
            dateError={loadError}
            summary={summary}
            institutionTimeZone={institutionTimeZone}
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
