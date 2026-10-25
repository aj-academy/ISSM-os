import { isSafeHttpsMeetingUrl } from "@/lib/admissions/meeting-url";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import type { FacultyInterviewAssignmentDto } from "@/types/dashboard";

const STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Scheduled",
  IN_PROGRESS: "In progress",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
  NO_SHOW: "No show",
};

export function FacultyInterviewAssignments({
  interviews,
  institutionTimezone,
}: {
  interviews: FacultyInterviewAssignmentDto[];
  institutionTimezone: string | null;
}) {
  return (
    <section className="space-y-2.5" data-faculty-interviews>
      <h2 className="text-sm font-semibold text-[var(--issm-navy)]">Interview assignments</h2>
      {interviews.length === 0 ? (
        <p className="text-sm text-[var(--issm-muted)]">No interview assignments.</p>
      ) : (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2" data-layout="stacked-mobile">
          {interviews.map((interview) => {
            const safeLink =
              interview.meetingLink && isSafeHttpsMeetingUrl(interview.meetingLink)
                ? interview.meetingLink
                : null;
            return (
              <li
                key={interview.interviewId}
                className="rounded-lg border border-[var(--issm-line)] bg-white px-3 py-2.5 text-sm"
                data-interview-id={interview.interviewId}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="m-0 font-semibold text-[var(--issm-ink)]">
                    {interview.applicationNumber}
                  </p>
                  <span className="text-xs font-semibold uppercase text-[var(--issm-muted)]">
                    {STATUS_LABELS[interview.status] ?? interview.status}
                  </span>
                </div>
                <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">
                  {interview.programmeName ?? "Programme"} ·{" "}
                  {formatInstantInTimeZone(interview.scheduledAt, institutionTimezone)}
                  {institutionTimezone ? ` (${institutionTimezone})` : ""}
                </p>
                {safeLink ? (
                  <a
                    className="mt-1 block truncate text-xs font-semibold text-[var(--issm-navy)] underline"
                    href={safeLink}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open meeting
                  </a>
                ) : (
                  <p className="m-0 mt-1 text-xs text-[var(--issm-muted)]">No meeting link</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
