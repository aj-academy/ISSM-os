import {
  ATTENDANCE_CONDUCT_LABELS,
  ATTENDANCE_STATUS_LABELS,
} from "@/types/attendance";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  calculateStudentAcademicAttendance,
  listStudentAttendanceHistory,
  listStudentDailyPresence,
  listStudentSubjectAttendance,
} from "@/server/services/attendance/calculation";
import { getOwnStudentProfile } from "@/server/services/student-management/own-student-profile";

export const dynamic = "force-dynamic";

export default async function StudentAttendancePage() {
  await guardRoleRoute(["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let summary: Awaited<ReturnType<typeof calculateStudentAcademicAttendance>> | null = null;
  let subjects: Awaited<ReturnType<typeof listStudentSubjectAttendance>> = [];
  let daily: Awaited<ReturnType<typeof listStudentDailyPresence>> = [];
  let history: Awaited<ReturnType<typeof listStudentAttendanceHistory>> = [];

  if (configured) {
    try {
      const profile = await getOwnStudentProfile();
      const studentProfileId = profile.id;
      const [academicResult, subjectResult, dailyResult, historyResult] = await Promise.allSettled([
        calculateStudentAcademicAttendance({ studentProfileId }),
        listStudentSubjectAttendance({ studentProfileId }),
        listStudentDailyPresence({ studentProfileId }),
        listStudentAttendanceHistory({ studentProfileId, limit: 40 }),
      ]);
      if (academicResult.status === "fulfilled") summary = academicResult.value;
      if (subjectResult.status === "fulfilled") subjects = subjectResult.value;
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
    <>

      <div className="space-y-4">
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}

        {summary ? (
          <div className="space-y-1 rounded-md border border-[var(--issm-line)] bg-white px-3 py-2">
            <p className="text-[12px] font-semibold text-[var(--issm-muted)]">Academic attendance</p>
            <p className="text-[20px] font-semibold">
              {summary.displayPercentage ?? "—"}
            </p>
            <p className="text-[13px]">{summary.statusLabel}</p>
            <p className="text-[12px] text-[var(--issm-muted)]">
              Threshold: {summary.thresholdPercent}% ·{" "}
              {summary.meetsThreshold == null
                ? "No Attendance Data"
                : summary.meetsThreshold
                  ? "Meets requirement"
                  : "Below requirement"}
            </p>
            <p className="text-[12px] text-[var(--issm-muted)]">
              Present {summary.presentCount} · OD {summary.odCount} · Absent {summary.absentCount} ·
              Conducted periods {summary.countedSessions}
            </p>
            <p className="text-[12px] text-[var(--issm-muted)]">
              Formula: (Present + OD) / conducted periods. Morning/Afternoon presence is separate and
              is not included in academic %.
            </p>
          </div>
        ) : null}

        <div className="space-y-2">
          <h2 className="text-[13px] font-semibold">Subject-wise</h2>
          {subjects.length === 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">No conducted period attendance yet.</p>
          ) : (
            <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
              <table className="academic-table min-w-[560px]">
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Conducted</th>
                    <th>Present</th>
                    <th>OD</th>
                    <th>Absent</th>
                    <th>%</th>
                  </tr>
                </thead>
                <tbody>
                  {subjects.map((row) => (
                    <tr key={row.subjectId}>
                      <td>{row.subjectName}</td>
                      <td>{row.conductedPeriods}</td>
                      <td>{row.presentCount}</td>
                      <td>{row.odCount}</td>
                      <td>{row.absentCount}</td>
                      <td>{row.displayPercentage ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <h2 className="text-[13px] font-semibold">Daily presence (Morning / Afternoon)</h2>
          {daily.length === 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">No daily presence records yet.</p>
          ) : (
            <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
              <table className="academic-table min-w-[420px]">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Morning</th>
                    <th>Afternoon</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((row) => (
                    <tr key={row.attendanceDate}>
                      <td>{row.attendanceDate}</td>
                      <td>{row.morning ? ATTENDANCE_STATUS_LABELS[row.morning] : "—"}</td>
                      <td>{row.afternoon ? ATTENDANCE_STATUS_LABELS[row.afternoon] : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <h2 className="text-[13px] font-semibold">History</h2>
          {history.length === 0 ? (
            <p className="text-[13px] text-[var(--issm-muted)]">No attendance history yet.</p>
          ) : (
            <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
              <table className="academic-table min-w-[640px]">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Period</th>
                    <th>Subject</th>
                    <th>Class</th>
                    <th>Your status</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((row, index) => (
                    <tr key={`${row.attendanceDate}:${row.periodLabel}:${index}`}>
                      <td>{row.attendanceDate}</td>
                      <td>{row.periodLabel}</td>
                      <td>{row.subjectName}</td>
                      <td>{ATTENDANCE_CONDUCT_LABELS[row.conductStatus]}</td>
                      <td>
                        {row.studentStatus
                          ? ATTENDANCE_STATUS_LABELS[row.studentStatus]
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    
    </>
  );
}
