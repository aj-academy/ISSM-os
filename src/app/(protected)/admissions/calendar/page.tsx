import { requireAdmissionsUser } from "@/server/authz/admissions";
import { loadSharedAdmissionsCalendar } from "@/server/services/admissions/shared-calendar";
import { SharedCalendarWorkspace } from "@/components/admissions/shared-calendar-workspace";

export const dynamic = "force-dynamic";

export default async function AdmissionsSharedCalendarPage() {
  await requireAdmissionsUser();

  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 14);

  const payload = await loadSharedAdmissionsCalendar({
    view: "week",
    rangeStartIso: start.toISOString(),
    rangeEndIso: end.toISOString(),
  });

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Shared Admissions Calendar</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Unified schedule for MET assessments, personal interviews, counsellor discussions, and fee discussions with academic timetable conflict protection.
        </p>
      </div>
      <SharedCalendarWorkspace
        initialView={payload.view}
        initialRangeStartIso={payload.rangeStartIso}
        initialRangeEndIso={payload.rangeEndIso}
        initialBufferMinutes={payload.bufferMinutes}
        initialEvents={payload.events}
      />
    </div>
  );
}
