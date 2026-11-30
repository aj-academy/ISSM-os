"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";

import { useActionState, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  cancelInterviewAction,
  markInterviewNoShowAction,
  rescheduleInterviewAction,
  scheduleInterviewAction,
  scheduleInterviewAndSendAction,
  startInterviewAction,
  type AdmissionsInterviewActionResult,
} from "@/server/actions/admissions-interviews";
import { isSafeHttpsMeetingUrl } from "@/lib/admissions/meeting-url";
import { utcIsoToCivilDateTime, formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import { filterInterviewFaculty } from "@/lib/admissions/interview-faculty";
import {
  ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS,
  ADMISSION_INTERVIEW_MODES,
  ADMISSION_INTERVIEW_STATUS_LABELS,
  ADMISSION_INTERVIEW_TYPE_LABELS,
  type AdmissionApplicationInterviewPanel,
} from "@/types/admissions";

type EligiblePanelMember = {
  membershipId: string;
  userId: string;
  roleCode: string;
  fullName: string;
  email: string;
  department?: string | null;
  designation?: string | null;
  source?: "STAFF" | "FACULTY";
};

function formatDateTime(value: string | null, timeZone: string | null) {
  return formatInstantInTimeZone(value, timeZone);
}

function toDatetimeLocalValue(value: string, timeZone: string | null) {
  if (!timeZone) return "";
  return utcIsoToCivilDateTime(value, timeZone);
}

export function ApplicationInterviewPanel({
  applicationId,
  institutionId,
  panel,
  eligiblePanelMembers,
  interviewInvitationTemplates = [],
  institutionTimeZone = null,
  canSchedule,
  canManage,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationInterviewPanel;
  eligiblePanelMembers: EligiblePanelMember[];
  interviewInvitationTemplates?: Array<{ id: string; name: string; channel: string }>;
  institutionTimeZone?: string | null;
  canSchedule: boolean;
  canManage: boolean;
}) {
  const router = useRouter();
  const { report } = useGuardedMutation();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"OFFLINE" | "ONLINE">("ONLINE");
  const [selectedPanel, setSelectedPanel] = useState<string[]>([]);
  const [facultyQuery, setFacultyQuery] = useState("");
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const defaultTemplateId = interviewInvitationTemplates[0]?.id ?? "";
  const canLifecycle = canSchedule || canManage;

  const visiblePanel = useMemo(() => {
    const facultyIds = new Set(
      filterInterviewFaculty(
        eligiblePanelMembers
          .filter((member) => member.source === "FACULTY")
          .map((member) => ({
            facultyProfileId: member.membershipId,
            userId: member.userId,
            fullName: member.fullName,
            department: member.department ?? null,
            designation: member.designation ?? null,
          })),
        facultyQuery,
      ).map((choice) => choice.userId),
    );
    const needle = facultyQuery.trim().toLowerCase();
    return eligiblePanelMembers.filter((member) => {
      if (member.source === "FACULTY") return facultyIds.has(member.userId);
      if (!needle) return true;
      return member.fullName.toLowerCase().includes(needle);
    });
  }, [eligiblePanelMembers, facultyQuery]);

  const roundById = useMemo(() => {
    const map = new Map(panel.rounds.map((round) => [round.id, round]));
    return map;
  }, [panel.rounds]);

  const refreshOnOk = async (
    action: (formData: FormData) => Promise<AdmissionsInterviewActionResult>,
    formData: FormData,
  ) => {
    const result = await action(formData);
    if (result.ok) {
      setError(null);
      setMessage(result.message);
      setRescheduleId(null);
      router.refresh();
    } else {
      setMessage(null);
      setError(result.message);
    }
    return result;
  };

  const [scheduleResult, scheduleAction, schedulePending] = useActionState(
    async (_prev: AdmissionsInterviewActionResult | null, formData: FormData) =>
      refreshOnOk(scheduleInterviewAction, formData),
    null,
  );
  useActionResultToast(scheduleResult);

  const [scheduleSendResult, scheduleSendAction, scheduleSendPending] = useActionState(
    async (_prev: AdmissionsInterviewActionResult | null, formData: FormData) =>
      refreshOnOk(scheduleInterviewAndSendAction, formData),
    null,
  );
  useActionResultToast(scheduleSendResult);

  const togglePanelMember = (userId: string) => {
    setSelectedPanel((current) =>
      current.includes(userId)
        ? current.filter((id) => id !== userId)
        : [...current, userId],
    );
  };

  return (
    <AdmissionsSectionCard
      title="Interviews"
      description={
          <>
            Eligibility:{" "}
          {panel.eligibilityStatus
            ? ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS[panel.eligibilityStatus]
            : "Not reviewed"}
          {panel.assessmentReady ? " · assessments ready" : " · assessments incomplete"}
          {panel.canSchedule ? "" : " · scheduling locked"}
          </>
        }
    >
      <div className="space-y-4">
        {message ? <p className="text-sm text-emerald-800">{message}</p> : null}
        {error || (scheduleResult && !scheduleResult.ok) ? (
          <p className="text-sm text-red-700" role="alert">
            {error ?? scheduleResult?.message}
          </p>
        ) : null}

        {panel.rounds.length === 0 ? (
          <p className="text-sm text-[var(--issm-muted)]">
            No interview rounds are configured for this offering.
          </p>
        ) : null}

        {canSchedule && panel.canSchedule && panel.rounds.length > 0 ? (
          <form data-issm-confirm="save" action={scheduleAction} className="space-y-3 rounded border border-[var(--issm-border)] p-4">
            <p className="text-sm font-semibold">Schedule interview</p>
            <input type="hidden" name="institutionId" value={institutionId} />
            <input type="hidden" name="applicationId" value={applicationId} />
            <input type="hidden" name="panelUserIds" value={selectedPanel.join(",")} />
            <div className="grid gap-2 md:grid-cols-2">
              <label className="text-xs font-semibold uppercase">
                Round
                <select
                  name="interviewRoundId"
                  required
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                  defaultValue={panel.rounds[0]?.id}
                >
                  {panel.rounds.map((round) => (
                    <option key={round.id} value={round.id}>
                      {round.round_order}. {round.name} ({round.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Schedule at{institutionTimeZone ? ` (${institutionTimeZone})` : ""}
                <input
                  type="datetime-local"
                  name="scheduledAt"
                  required
                  disabled={!institutionTimeZone}
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                />
              </label>
              <label className="text-xs font-semibold uppercase">
                Mode
                <select
                  name="mode"
                  value={mode}
                  onChange={(event) => setMode(event.target.value as "OFFLINE" | "ONLINE")}
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                >
                  {ADMISSION_INTERVIEW_MODES.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold uppercase">
                Duration (minutes)
                <input
                  type="number"
                  name="durationMinutes"
                  min={5}
                  max={480}
                  placeholder="Optional"
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                />
              </label>
              {mode === "OFFLINE" ? (
                <label className="text-xs font-semibold uppercase md:col-span-2">
                  Venue
                  <input
                    name="venue"
                    required
                    className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                  />
                </label>
              ) : (
                <label className="text-xs font-semibold uppercase md:col-span-2">
                  Meeting link (https)
                  <input
                    name="meetingLink"
                    type="url"
                    required
                    placeholder="https://"
                    className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                  />
                </label>
              )}
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase">Panel members</p>
              {!institutionTimeZone ? (
                <p className="text-sm text-amber-800">
                  Institution timezone must be configured before scheduling an interview.
                </p>
              ) : null}
              <input
                value={facultyQuery}
                onChange={(event) => setFacultyQuery(event.target.value)}
                placeholder="Search faculty or staff by name, department, or designation"
                aria-label="Search panel members"
                className="h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
              />
              {visiblePanel.length === 0 ? (
                <p className="text-sm text-[var(--issm-muted)]">
                  No eligible panel members are available.
                </p>
              ) : (
                <ul
                  className="grid max-h-64 grid-cols-1 gap-1 overflow-y-auto rounded border border-[var(--issm-border)] p-2 md:grid-cols-2"
                  data-panel-picker
                >
                  {visiblePanel.map((member) => (
                    <li key={member.userId}>
                      <label className="flex cursor-pointer items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={selectedPanel.includes(member.userId)}
                          onChange={() => togglePanelMember(member.userId)}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{member.fullName}</span>
                          <span className="block truncate text-xs text-[var(--issm-muted)]">
                            {member.source === "FACULTY" ? "Faculty" : member.roleCode}
                            {member.department ? ` · ${member.department}` : ""}
                            {member.designation ? ` · ${member.designation}` : ""}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {interviewInvitationTemplates.length > 0 ? (
              <label className="block text-xs font-semibold uppercase">
                Invitation template
                <select
                  name="templateId"
                  defaultValue={defaultTemplateId}
                  className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm normal-case"
                >
                  {interviewInvitationTemplates.map((template) => (
                    <option key={template.id} value={template.id}>
                      {template.name} ({template.channel})
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <p className="text-sm text-amber-800">
                No active interview EMAIL template is configured. Schedule still works; Schedule
                &amp; Send will require a communications template named with “interview”.
              </p>
            )}
            <input type="hidden" name="channel" value="EMAIL" />

            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                disabled={schedulePending || selectedPanel.length === 0 || !institutionTimeZone}
               loading={schedulePending} loadingLabel="Scheduling…">
                Schedule interview
              </Button>
              <Button
                type="submit"
                formAction={scheduleSendAction}
                disabled={scheduleSendPending || selectedPanel.length === 0 || !institutionTimeZone}
               loading={scheduleSendPending} loadingLabel="Scheduling…">
                {"Schedule & Send"}
              </Button>
            </div>
            <p className="text-xs text-[var(--issm-muted)]">
              Schedule &amp; Send queues invitations through the communications engine (student,
              selected panel emails, assigned counsellor when available). It never opens mailto.
            </p>
            {scheduleSendResult && !scheduleSendResult.ok ? (
              <p className="text-sm text-red-700">{scheduleSendResult.message}</p>
            ) : null}
          </form>
        ) : null}

        <ul className="space-y-3">
          {panel.interviews.map((interview) => {
            const round = roundById.get(interview.interview_round_id);
            const isOpen =
              interview.status === "SCHEDULED" || interview.status === "IN_PROGRESS";
            return (
              <li
                key={interview.id}
                className="space-y-3 rounded border border-[var(--issm-border)] p-4 text-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {interview.round_name ?? round?.name ?? "Interview"}{" "}
                      <span className="font-mono text-xs text-[var(--issm-muted)]">
                        {interview.round_code ?? round?.code}
                      </span>
                    </p>
                    <p className="text-xs uppercase tracking-wide text-[var(--issm-muted)]">
                      Attempt {interview.attempt_number} ·{" "}
                      {ADMISSION_INTERVIEW_STATUS_LABELS[interview.status]} ·{" "}
                      {(interview.interview_type ?? round?.interview_type)
                        ? ADMISSION_INTERVIEW_TYPE_LABELS[
                            (interview.interview_type ??
                              round!.interview_type) as keyof typeof ADMISSION_INTERVIEW_TYPE_LABELS
                          ]
                        : "Round"}{" "}
                      · {interview.mode} · {formatDateTime(interview.scheduled_at, institutionTimeZone)}
                      {institutionTimeZone ? ` (${institutionTimeZone})` : ""}
                    </p>
                    {interview.venue ? <p className="mt-1">Venue: {interview.venue}</p> : null}
                    {interview.meeting_link && isSafeHttpsMeetingUrl(interview.meeting_link) ? (
                      <p className="mt-1 truncate">
                        Link:{" "}
                        <a href={interview.meeting_link} target="_blank" rel="noreferrer">
                          {interview.meeting_link}
                        </a>
                      </p>
                    ) : interview.meeting_link ? (
                      <p className="mt-1 text-amber-800">Meeting link is not a safe https URL.</p>
                    ) : null}
                  </div>
                  <Button asChild variant="outline">
                    <Link href={`/admissions/interviews/${interview.id}`}>Open interview</Link>
                  </Button>
                </div>

                {canLifecycle && interview.status === "SCHEDULED" ? (
                  <div className="flex flex-wrap gap-2">
                    <form data-issm-confirm="save"
                      action={async (formData) => {
                        report(await refreshOnOk(startInterviewAction, formData));
                      }}
                    >
                      <input type="hidden" name="institutionId" value={institutionId} />
                      <input type="hidden" name="applicationId" value={applicationId} />
                      <input type="hidden" name="id" value={interview.id} />
                      <Button type="submit" variant="outline">
                        Start
                      </Button>
                    </form>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setRescheduleId((current) =>
                          current === interview.id ? null : interview.id,
                        )
                      }
                    >
                      Reschedule
                    </Button>
                    <form data-issm-confirm="save"
                      action={async (formData) => {
                        report(await refreshOnOk(markInterviewNoShowAction, formData));
                      }}
                    >
                      <input type="hidden" name="institutionId" value={institutionId} />
                      <input type="hidden" name="applicationId" value={applicationId} />
                      <input type="hidden" name="id" value={interview.id} />
                      <Button type="submit" variant="outline">
                        Mark no-show
                      </Button>
                    </form>
                  </div>
                ) : null}

                {canLifecycle && isOpen ? (
                  <form data-issm-confirm="save"
                    className="flex flex-wrap items-end gap-2"
                    action={async (formData) => {
                      report(await refreshOnOk(cancelInterviewAction, formData));
                    }}
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="applicationId" value={applicationId} />
                    <input type="hidden" name="id" value={interview.id} />
                    <label className="text-xs font-semibold uppercase">
                      Cancel reason
                      <input
                        name="reason"
                        required
                        className="mt-1 h-9 rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      />
                    </label>
                    <Button type="submit" variant="outline">
                      Cancel interview
                    </Button>
                  </form>
                ) : null}

                {canLifecycle && rescheduleId === interview.id ? (
                  <form data-issm-confirm="save"
                    className="grid gap-2 rounded border border-[var(--issm-border)] p-3 md:grid-cols-2"
                    action={async (formData) => {
                      report(await refreshOnOk(rescheduleInterviewAction, formData));
                    }}
                  >
                    <input type="hidden" name="institutionId" value={institutionId} />
                    <input type="hidden" name="applicationId" value={applicationId} />
                    <input type="hidden" name="id" value={interview.id} />
                    <label className="text-xs font-semibold uppercase">
                      New schedule
                      <input
                        type="datetime-local"
                        name="scheduledAt"
                        required
                        defaultValue={toDatetimeLocalValue(interview.scheduled_at, institutionTimeZone)}
                        className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold uppercase">
                      Mode
                      <select
                        name="mode"
                        defaultValue={interview.mode}
                        className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      >
                        {ADMISSION_INTERVIEW_MODES.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-xs font-semibold uppercase">
                      Venue
                      <input
                        name="venue"
                        defaultValue={interview.venue ?? ""}
                        className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold uppercase">
                      Meeting link (https)
                      <input
                        name="meetingLink"
                        type="url"
                        defaultValue={interview.meeting_link ?? ""}
                        placeholder="Leave unchanged to keep the current link"
                        className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      />
                    </label>
                    <label className="text-xs font-semibold uppercase md:col-span-2">
                      Reason
                      <input
                        name="reason"
                        required
                        className="mt-1 h-9 w-full rounded border border-[var(--issm-border)] bg-white px-2 text-sm"
                      />
                    </label>
                    <div className="md:col-span-2">
                      <Button type="submit">Save reschedule</Button>
                    </div>
                  </form>
                ) : null}
              </li>
            );
          })}
          {panel.interviews.length === 0 ? (
            <li className="text-sm text-[var(--issm-muted)]">No interviews scheduled yet.</li>
          ) : null}
        </ul>
      </div>
    </AdmissionsSectionCard>
  );
}
