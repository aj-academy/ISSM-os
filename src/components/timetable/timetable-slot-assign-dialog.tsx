"use client";

import { useMemo, useState } from "react";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { Field } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import { addMinutesToTime, timeToMinutes } from "@/lib/timetable/periods";
import { ISO_WEEKDAY_LABELS, type IsoWeekday } from "@/types/timetable";

export const TIMETABLE_DURATION_OPTIONS = [45, 60, 75, 90, 120] as const;

export type TimetableSlotAssignmentInput = {
  clientKey: string;
  facultyAssignmentId: string;
  subjectId: string;
  subjectName: string;
  facultyName: string;
  weekday: IsoWeekday;
  date: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
};

type AssignmentOption = {
  id: string;
  sectionId: string;
  subjectId?: string;
  subjectName?: string;
  facultyProfileId?: string;
  facultyName?: string;
};

type Props = {
  open: boolean;
  sectionId: string;
  weekday: IsoWeekday;
  date: string;
  startTime: string;
  endTime: string;
  assignments: AssignmentOption[];
  onClose: () => void;
  onAdd: (row: TimetableSlotAssignmentInput) => string | null | void;
  initial?: TimetableSlotAssignmentInput | null;
};

export function TimetableSlotAssignDialog({
  open,
  sectionId,
  weekday,
  date,
  startTime: initialStart,
  endTime: initialEnd,
  assignments,
  onClose,
  onAdd,
  initial = null,
}: Props) {
  const sectionAssignments = useMemo(
    () =>
      assignments.filter(
        (row) => row.sectionId === sectionId && row.subjectId && row.facultyProfileId,
      ),
    [assignments, sectionId],
  );
  const subjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of sectionAssignments) {
      if (row.subjectId) map.set(row.subjectId, row.subjectName ?? row.subjectId);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [sectionAssignments]);

  const [subjectId, setSubjectId] = useState(initial?.subjectId ?? "");
  const [facultyAssignmentId, setFacultyAssignmentId] = useState(
    initial?.facultyAssignmentId ?? "",
  );
  const [startTime, setStartTime] = useState(initial?.startTime ?? initialStart);
  const initialDuration = initial
    ? initial.durationMinutes
    : Math.max(45, timeToMinutes(initialEnd) - timeToMinutes(initialStart));
  const [durationMinutes, setDurationMinutes] = useState(
    (TIMETABLE_DURATION_OPTIONS as readonly number[]).includes(initialDuration)
      ? initialDuration
      : 45,
  );
  const [error, setError] = useState<string | null>(null);

  const endTime = addMinutesToTime(startTime, durationMinutes);
  const facultyOptions = useMemo(
    () => sectionAssignments.filter((row) => row.subjectId === subjectId),
    [sectionAssignments, subjectId],
  );

  if (!open) return null;

  function submit() {
    setError(null);
    if (!subjectId) {
      setError("Select a subject.");
      return;
    }
    if (!facultyAssignmentId) {
      setError("Select a faculty member.");
      return;
    }
    if (timeToMinutes(startTime) >= timeToMinutes(endTime)) {
      setError("Start time must be before end time.");
      return;
    }
    const assignment = sectionAssignments.find((row) => row.id === facultyAssignmentId);
    if (!assignment?.subjectId) {
      setError("Selected faculty is not eligible for this subject.");
      return;
    }
    const rejection = onAdd({
      clientKey:
        initial?.clientKey ??
        `${weekday}-${startTime.slice(0, 5)}-${String(Date.now()).slice(-8)}`.slice(0, 40),
      facultyAssignmentId,
      subjectId: assignment.subjectId,
      subjectName: assignment.subjectName ?? subjectId,
      facultyName: assignment.facultyName ?? "Faculty",
      weekday,
      date,
      startTime,
      endTime,
      durationMinutes,
    });
    if (typeof rejection === "string" && rejection) {
      setError(rejection);
    }
  }

  return (
    <AcademicDialog
      title={initial ? "Edit pending allocation" : "Assign class"}
      size="workspace"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" size="compact" onClick={submit}>
            {initial ? "Update allocation" : "Add to Timetable"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-[13px] text-[var(--issm-muted)]">
          {ISO_WEEKDAY_LABELS[weekday]} · {formatDisplayDate(date)} · pending until Assign Timetable
        </p>
        {subjects.length === 0 ? (
          <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
            No subject–faculty teaching assignments exist for this section. Create mappings before
            allocating periods.
          </p>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field name="subjectId" label="Subject">
            <select
              id="subjectId"
              value={subjectId}
              onChange={(event) => {
                setSubjectId(event.target.value);
                setFacultyAssignmentId("");
              }}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="">{subjects.length ? "Select subject" : "No subjects available"}</option>
              {subjects.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </Field>
          <Field name="facultyAssignmentId" label="Faculty">
            <select
              id="facultyAssignmentId"
              value={facultyAssignmentId}
              disabled={!subjectId}
              onChange={(event) => setFacultyAssignmentId(event.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60"
            >
              <option value="">{subjectId ? "Select faculty" : "Select subject first"}</option>
              {facultyOptions.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.facultyName ?? row.id}
                </option>
              ))}
            </select>
          </Field>
          <Field name="classDate" label="Class date / day">
            <input
              id="classDate"
              type="text"
              readOnly
              value={`${ISO_WEEKDAY_LABELS[weekday]} · ${formatDisplayDate(date)}`}
              className="flex h-10 w-full rounded-md border border-input bg-[#f7f8fb] px-3 text-sm"
            />
          </Field>
          <Field name="startTime" label="Start time">
            <input
              id="startTime"
              type="time"
              value={startTime.slice(0, 5)}
              onChange={(event) => setStartTime(event.target.value)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>
          <Field name="duration" label="Duration">
            <select
              id="duration"
              value={durationMinutes}
              onChange={(event) => setDurationMinutes(Number(event.target.value))}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            >
              {TIMETABLE_DURATION_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes} minutes
                </option>
              ))}
            </select>
          </Field>
          <Field name="endTime" label="End time">
            <input
              id="endTime"
              type="time"
              readOnly
              value={endTime.slice(0, 5)}
              className="flex h-10 w-full rounded-md border border-input bg-[#f7f8fb] px-3 text-sm"
            />
          </Field>
        </div>
        {error ? (
          <p className="text-[13px] text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </AcademicDialog>
  );
}
