import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";

import { StudentAttendanceDesk } from "@/components/attendance/student-attendance-desk";

import { academicsPath } from "@/lib/modules/paths";

import { isPublicSupabaseConfigured } from "@/lib/env/public";

import { isAppError } from "@/lib/errors/app-error";

import { guardRoleRoute } from "@/server/authz/guard-route";

import {

  listStudentAttendanceHistory,

  listStudentDailyPresence,

  loadStudentPeriodAttendance,

} from "@/server/services/attendance/calculation";

import { getOwnStudentProfile } from "@/server/services/student-management/own-student-profile";



export const dynamic = "force-dynamic";



export default async function StudentAttendancePage() {

  await guardRoleRoute(["STUDENT"]);

  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;

  let summary: Awaited<ReturnType<typeof loadStudentPeriodAttendance>>["summary"] | null = null;

  let subjects: Awaited<ReturnType<typeof loadStudentPeriodAttendance>>["subjects"] = [];

  let daily: Awaited<ReturnType<typeof listStudentDailyPresence>> = [];

  let history: Awaited<ReturnType<typeof listStudentAttendanceHistory>> = [];



  if (configured) {

    try {

      const profile = await getOwnStudentProfile();

      const studentProfileId = profile.id;

      const [periodResult, dailyResult, historyResult] = await Promise.allSettled([

        loadStudentPeriodAttendance({ studentProfileId }),

        listStudentDailyPresence({ studentProfileId }),

        listStudentAttendanceHistory({ studentProfileId, limit: 40 }),

      ]);

      const academicResult = periodResult;

      const subjectResult = periodResult;

      if (periodResult.status === "fulfilled") {

        summary = periodResult.value.summary;

        subjects = periodResult.value.subjects;

      }

      if (dailyResult.status === "fulfilled") daily = dailyResult.value;

      if (historyResult.status === "fulfilled") history = historyResult.value;

      if (

        academicResult.status === "rejected" &&

        subjectResult.status === "rejected" &&

        dailyResult.status === "rejected" &&

        historyResult.status === "rejected"

      ) {

        const first = academicResult.reason;

        loadError = isAppError(first) ? first.safeMessage : "Your attendance could not be loaded.";

      } else if (academicResult.status === "rejected") {

        const reason = academicResult.reason;

        loadError = isAppError(reason)

          ? reason.safeMessage

          : "Academic attendance percentage could not be loaded.";

      }

    } catch (error) {

      loadError = isAppError(error) ? error.safeMessage : "Your attendance could not be loaded.";

    }

  }



  return (

    <AcademicsDeskPageChrome

      title="Attendance"

      showBack={false}

      backFallbackHref={academicsPath("/academics/student")}

    >

      <div className="space-y-4">

        {!configured ? <p className="text-muted-foreground">Attendance cannot be shown right now. Try again later or contact the academic office.</p> : null}

        {loadError ? <p className="text-destructive">{loadError}</p> : null}



        {summary ? (

          <StudentAttendanceDesk

            summary={summary}

            subjects={subjects}

            daily={daily}

            history={history}

          />

        ) : null}

      </div>

    </AcademicsDeskPageChrome>

  );

}
