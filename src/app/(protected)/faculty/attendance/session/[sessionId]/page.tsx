import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { academicsPath } from "@/lib/modules/paths";
import { FacultyAttendanceMarkingWorkspace } from "@/components/attendance/faculty-attendance-marking-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { displayConductOrLifecycle, TWICE_DAILY_SLOT_DEFAULTS } from "@/lib/attendance/policy";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  getAttendanceWorkspace,
  listAttendanceCorrectionsForSession,
} from "@/server/services/attendance";

export const dynamic = "force-dynamic";

export default async function FacultyAttendanceSessionPage({
  params,
}: {
  params: Promise<{ sessionId: string }>;
}) {
  await guardRoleRoute(["FACULTY"]);
  const { sessionId } = await params;
  const configured = isPublicSupabaseConfigured();

  let loadError: string | undefined;
  let workspace: Awaited<ReturnType<typeof getAttendanceWorkspace>> | null = null;
  let pendingCorrectionEntryIds: string[] = [];

  if (configured) {
    try {
      workspace = await getAttendanceWorkspace(sessionId);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "This attendance session is not available.";
    }

    if (workspace?.allowCorrections) {
      try {
        const corrections = await listAttendanceCorrectionsForSession(sessionId);
        pendingCorrectionEntryIds = corrections
          .filter((row) => row.status === "PENDING")
          .map((row) => row.attendanceEntryId);
      } catch {
        // Session marking remains usable even if correction metadata fails to load.
        pendingCorrectionEntryIds = [];
      }
    }
  }

  const session = workspace?.session;
  const subtitle = session
    ? session.mode === "TWICE_DAILY"
      ? `${session.daily_slot === "AFTERNOON" ? "Afternoon" : "Morning"} · ${
          session.daily_slot === "AFTERNOON"
            ? TWICE_DAILY_SLOT_DEFAULTS.AFTERNOON.localTime
            : TWICE_DAILY_SLOT_DEFAULTS.MORNING.localTime
        } · ${session.attendance_date}`
      : `Period-wise · ${session.attendance_date}`
    : null;

  const statusLabel = session
    ? displayConductOrLifecycle({
        lifecycleStatus: session.status,
        conductStatus: session.conduct_status,
        collegeLeave: workspace?.collegeLeave,
      }) === "Submitted"
      ? "Submitted & Locked"
      : displayConductOrLifecycle({
          lifecycleStatus: session.status,
          conductStatus: session.conduct_status,
          collegeLeave: workspace?.collegeLeave,
        })
    : "Attendance";

  return (
    <AcademicsDeskPageChrome
      title="Attendance Session"
      backFallbackHref={academicsPath("/academics/faculty/attendance")}
    >
      <div className="space-y-3">
        {/* Nested marking session: not a sidebar destination, so keep a parent return. */}
        <AcademicBackLink
          href={academicsPath("/academics/faculty/attendance")}
          label="Back to Attendance"
        />
        {subtitle ? <p className="text-[13px] text-[var(--issm-muted)]">{subtitle}</p> : null}
        {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {workspace ? (
          <FacultyAttendanceMarkingWorkspace
            sessionId={workspace.session.id}
            initialRoster={workspace.roster}
            readOnly={workspace.readOnly}
            allowCorrections={workspace.allowCorrections}
            sessionStatusLabel={statusLabel}
            submittedAt={workspace.session.submitted_at}
            pendingCorrectionEntryIds={pendingCorrectionEntryIds}
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
