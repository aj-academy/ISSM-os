"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useGuardedMutation } from "@/components/feedback/use-guarded-mutation";
import { Button } from "@/components/ui/button";
import { PERIOD_MINUTES, addMinutesToTime, periodLabels } from "@/lib/timetable/periods";
import {
  validateWeeklyDraftBatch,
  type WeeklyDraftIssue,
} from "@/lib/timetable/weekly-draft";
import {
  saveTimetableDraftBatchAction,
  validateTimetableDraftBatchAction,
} from "@/server/actions/timetable";
import type { IsoWeekday, TimetableEntry } from "@/types/timetable";
import { ISO_WEEKDAY_LABELS } from "@/types/timetable";

const DAYS: IsoWeekday[] = [1, 2, 3, 4, 5, 6];

type AssignmentOption = {
  id: string;
  sectionId: string;
  subjectId?: string;
  subjectName?: string;
  facultyProfileId?: string;
  facultyName?: string;
};

type PendingCell = {
  facultyAssignmentId: string;
  subjectId: string;
};

function cellKey(day: IsoWeekday, start: string) {
  return `${day}-${start}`;
}

function clock(value: string) {
  return value.slice(0, 5);
}

export function WeeklyDraftEditor({
  sectionId,
  weekStart,
  assignments,
  entries,
}: {
  sectionId: string;
  weekStart: string;
  assignments: AssignmentOption[];
  entries: TimetableEntry[];
}) {
  const router = useRouter();
  const { ask, report } = useGuardedMutation();
  const [pending, startTransition] = useTransition();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [facultyAssignmentId, setFacultyAssignmentId] = useState("");
  const [pendingCells, setPendingCells] = useState<Record<string, PendingCell>>({});
  const [issues, setIssues] = useState<WeeklyDraftIssue[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const slots = useMemo(() => periodLabels(), []);
  const sectionAssignments = useMemo(
    () => assignments.filter((row) => row.sectionId === sectionId && row.subjectId && row.facultyProfileId),
    [assignments, sectionId],
  );
  const subjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of sectionAssignments) {
      if (row.subjectId) map.set(row.subjectId, row.subjectName ?? row.subjectId);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [sectionAssignments]);
  const faculty = useMemo(
    () => sectionAssignments.filter((row) => row.subjectId === subjectId),
    [sectionAssignments, subjectId],
  );

  const savedByKey = useMemo(() => {
    const map = new Map<string, TimetableEntry>();
    for (const entry of entries) {
      if (entry.schedule_type !== "WEEKLY" || entry.day_of_week == null || entry.status === "ARCHIVED") continue;
      const key = cellKey(entry.day_of_week, clock(entry.start_time));
      const current = map.get(key);
      if (!current || entry.status === "PUBLISHED") map.set(key, entry);
    }
    return map;
  }, [entries]);

  const issueByKey = useMemo(() => {
    const map = new Map<string, WeeklyDraftIssue>();
    for (const issue of issues) map.set(issue.clientKey, issue);
    return map;
  }, [issues]);

  function changes() {
    return Object.entries(pendingCells).map(([key, cell]) => {
      const [day, start] = key.split("-");
      return {
        clientKey: key,
        facultyAssignmentId: cell.facultyAssignmentId,
        dayOfWeek: Number(day) as IsoWeekday,
        effectiveFrom: weekStart,
        startTime: start!,
        endTime: addMinutesToTime(start!, PERIOD_MINUTES),
      };
    });
  }

  function place() {
    if (!activeKey || !facultyAssignmentId || !subjectId) return;
    const saved = savedByKey.get(activeKey);
    if (saved?.status === "PUBLISHED") {
      setSummary("Published periods are locked. Unpublish or reschedule from the calendar detail.");
      return;
    }
    // DRAFT cells can be replaced in the pending batch (server validators enforce conflicts).
    setPendingCells((current) => ({
      ...current,
      [activeKey]: { facultyAssignmentId, subjectId },
    }));
    setIssues([]);
    setSummary(null);
  }

  function clearActive() {
    if (!activeKey) return;
    setPendingCells((current) => {
      const next = { ...current };
      delete next[activeKey];
      return next;
    });
    setIssues([]);
    setSummary(null);
  }

  function validate() {
    const batch = changes();
    if (batch.length === 0) {
      setIssues([]);
      setSummary("No unsaved periods to validate.");
      return;
    }
    const localIssues = validateWeeklyDraftBatch({
      canManage: true,
      sectionId,
      changes: batch,
      assignments: sectionAssignments.map((row) => ({
        id: row.id,
        sectionId: row.sectionId,
        facultyProfileId: row.facultyProfileId ?? "",
        subjectId: row.subjectId ?? null,
        status: "ACTIVE",
      })),
      existing: entries
        .filter((entry) => entry.status !== "ARCHIVED")
        .map((entry) => {
          const assignment = sectionAssignments.find((row) => row.id === entry.faculty_assignment_id);
          return {
            id: entry.id,
            facultyAssignmentId: entry.faculty_assignment_id,
            facultyProfileId: assignment?.facultyProfileId ?? "",
            sectionId,
            scheduleType: entry.schedule_type,
            dayOfWeek: entry.day_of_week,
            specificDate: entry.specific_date,
            effectiveFrom: entry.effective_from,
            effectiveTo: entry.effective_to,
            startTime: entry.start_time,
            endTime: entry.end_time,
            status: entry.status,
          };
        }),
    });
    if (localIssues.length > 0) {
      setIssues(localIssues);
      setSummary("Validation found problems. Nothing was saved.");
      return;
    }
    startTransition(async () => {
      const result = await validateTimetableDraftBatchAction({ sectionId, changes: batch });
      setIssues(result.issues);
      setSummary(result.message);
    });
  }

  async function save() {
    const batch = changes();
    if (batch.length === 0 || pending) return;
    const accepted = await ask("SAVE");
    if (!accepted) return;
    startTransition(async () => {
      const result = await saveTimetableDraftBatchAction({ sectionId, changes: batch });
      setIssues(result.issues);
      setSummary(result.message);
      report(
        { ok: result.ok, message: result.message },
        {
          partial: result.ok && result.issues.length > 0,
          error: "Unable to save the timetable. Please try again.",
        },
      );
      if (result.ok) {
        setPendingCells({});
        router.refresh();
      }
    });
  }

  const activePending = activeKey ? pendingCells[activeKey] : undefined;
  const activeSaved = activeKey ? savedByKey.get(activeKey) : undefined;

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid min-w-0 flex-1 gap-1 text-[12px] sm:max-w-[220px]">
          <span className="text-muted-foreground">Subject</span>
          <select
            value={subjectId}
            onChange={(event) => {
              setSubjectId(event.target.value);
              setFacultyAssignmentId("");
            }}
            className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-[13px]"
          >
            <option value="">{subjects.length === 0 ? "No subjects allocated" : "Select subject"}</option>
            {subjects.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid min-w-0 flex-1 gap-1 text-[12px] sm:max-w-[220px]">
          <span className="text-muted-foreground">Faculty</span>
          <select
            value={facultyAssignmentId}
            disabled={!subjectId}
            onChange={(event) => setFacultyAssignmentId(event.target.value)}
            className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-[13px] disabled:opacity-60"
          >
            <option value="">{subjectId ? "Select faculty" : "Select subject first"}</option>
            {faculty.map((row) => (
              <option key={row.id} value={row.id}>
                {row.facultyName ?? row.id}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          size="compact"
          disabled={!activeKey || !facultyAssignmentId || activeSaved?.status === "PUBLISHED"}
          onClick={place}
        >
          Place in cell
        </Button>
        <Button type="button" size="compact" variant="outline" disabled={!activePending} onClick={clearActive}>
          Clear cell
        </Button>
        <Button type="button" size="compact" variant="outline" disabled={pending} onClick={validate}>
          Validate changes
        </Button>
        <Button type="button" size="compact" disabled={pending || Object.keys(pendingCells).length === 0} onClick={save} loading={pending} loadingLabel="Saving…">
          Save draft
        </Button>
      </div>
      <p className="text-[12px] text-[var(--issm-muted)]">
        Click a cell, choose subject and faculty, then place it. Pending cells stay unsaved until Save draft. A failed save keeps them on the grid. Published classes stay locked. One calendar cell can still be saved if batch save is not installed.
      </p>
      {summary ? (
        <p className={`text-[13px] ${issues.length > 0 ? "text-destructive" : "text-[var(--issm-ink)]"}`} role="status">
          {summary}
        </p>
      ) : null}
      <div className="issm-table-scroll issm-timetable-scroll" data-weekly-draft-grid>
        <div className="grid min-w-[760px] grid-cols-[72px_repeat(6,minmax(108px,1fr))]">
          <div className="sticky left-0 z-10 border-b border-[var(--issm-line)] bg-[#f7f8fb] px-2 py-2 text-[12px] font-semibold">
            Time
          </div>
          {DAYS.map((day) => (
            <div key={day} className="border-b border-l border-[var(--issm-line)] bg-[#f7f8fb] px-2 py-2 text-center text-[12px] font-semibold">
              {ISO_WEEKDAY_LABELS[day].slice(0, 3)}
            </div>
          ))}
          {slots.map((start) => (
            <div key={start} className="contents">
              <div className="sticky left-0 z-10 border-t border-[var(--issm-line)] bg-white px-2 py-2 text-[11px] text-[var(--issm-muted)]">
                {start}
              </div>
              {DAYS.map((day) => {
                const key = cellKey(day, start);
                const saved = savedByKey.get(key);
                const placed = pendingCells[key];
                const issue = issueByKey.get(key);
                const assignment = sectionAssignments.find((row) => row.id === (placed?.facultyAssignmentId ?? saved?.faculty_assignment_id));
                const published = saved?.status === "PUBLISHED";
                const label = placed
                  ? (assignment?.subjectName ?? "Pending")
                  : saved
                    ? (assignment?.subjectName ?? "Saved")
                    : "Empty";
                const tone = issue
                  ? "border-destructive bg-destructive/5"
                  : placed
                    ? "border-amber-400 bg-amber-50"
                    : published
                      ? "border-[#1f2a44] bg-[#e8eef8]"
                      : saved
                        ? "border-[#b7d7c7] bg-[#e9f5ef]"
                        : "border-[var(--issm-line)] bg-white";
                const locked = published;
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={locked}
                    aria-label={`${ISO_WEEKDAY_LABELS[day]} ${start}: ${label}. ${locked ? "Published and locked" : "Press to assign subject and faculty"}`}
                    onClick={() => {
                      if (locked) return;
                      setActiveKey(key);
                      if (saved?.status === "DRAFT" && assignment?.subjectId) {
                        setSubjectId(assignment.subjectId);
                        setFacultyAssignmentId(saved.faculty_assignment_id);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (locked) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setActiveKey(key);
                      }
                    }}
                    className={`m-1 min-h-[52px] rounded-md border px-1.5 py-1 text-left text-[11px] ${tone} ${activeKey === key ? "ring-2 ring-ring" : ""} disabled:cursor-not-allowed disabled:opacity-80`}
                  >
                    <span className="block truncate font-medium">{label}</span>
                    <span className="block text-[10px] text-[var(--issm-muted)]">
                      {issue
                        ? "Error"
                        : placed
                          ? "Pending"
                          : published
                            ? "Published"
                            : saved
                              ? "Saved — click to replace pending"
                              : "Click to assign"}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
