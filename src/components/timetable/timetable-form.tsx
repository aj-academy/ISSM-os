"use client";

import { useActionState, useMemo, useState } from "react";
import { Field } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import { PERIOD_MINUTES, addMinutesToTime } from "@/lib/timetable/periods";
import { createTimetableAction, type TimetableActionResult } from "@/server/actions/timetable";
import { ISO_WEEKDAY_LABELS } from "@/types/timetable";

type AssignmentOption = {
  id: string;
  label: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId?: string;
  facultyProfileId?: string;
  academicYearId?: string;
};

type MasterOption = { id: string; label: string };

export function TimetableCreateForm({
  assignments,
  programmes = [],
  semesters = [],
  sections = [],
  academicYears = [],
  initialAcademicYearId,
  initialSectionId,
  initialWeekday,
  initialStartTime,
  initialEndTime,
  compactContext = false,
  onCreated,
}: {
  assignments: AssignmentOption[];
  programmes?: MasterOption[];
  semesters?: Array<MasterOption & { programmeId?: string }>;
  sections?: Array<
    MasterOption & { batchId?: string; semesterId?: string; academicYearId?: string | null }
  >;
  academicYears?: MasterOption[];
  initialAcademicYearId?: string;
  initialSectionId?: string;
  initialWeekday?: number;
  initialStartTime?: string;
  initialEndTime?: string;
  compactContext?: boolean;
  onCreated?: () => void;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: TimetableActionResult | null, formData: FormData) => {
      const next = await createTimetableAction(formData);
      if (next.ok) onCreated?.();
      return next;
    },
    null,
  );
  const [academicYearId, setAcademicYearId] = useState(initialAcademicYearId ?? "");
  const [sectionId, setSectionId] = useState(initialSectionId ?? "");
  const [assignmentId, setAssignmentId] = useState("");
  const [scheduleType, setScheduleType] = useState("WEEKLY");
  const [startTime, setStartTime] = useState(initialStartTime ?? "");
  const [endTime, setEndTime] = useState(
    initialEndTime ?? (initialStartTime ? addMinutesToTime(initialStartTime, PERIOD_MINUTES) : ""),
  );
  const [durationPeriods, setDurationPeriods] = useState(1);

  const yearOptions = useMemo(() => academicYears, [academicYears]);

  const sectionOptions = useMemo(() => {
    const mapped = sections.filter((row) =>
      assignments.some((assignment) => assignment.sectionId === row.id),
    );
    if (!academicYearId) return mapped;
    const yearScoped = mapped.filter(
      (row) => !row.academicYearId || row.academicYearId === academicYearId,
    );
    return yearScoped.length > 0 ? yearScoped : mapped;
  }, [academicYearId, assignments, sections]);

  const matchingAssignments = useMemo(
    () => assignments.filter((row) => !sectionId || row.sectionId === sectionId),
    [assignments, sectionId],
  );

  const selectedAssignment = matchingAssignments.find((row) => row.id === assignmentId);
  const derivedProgramme =
    programmes.find((row) => row.id === selectedAssignment?.programmeId)?.label ??
    selectedAssignment?.programmeId;
  const derivedSemester =
    semesters.find((row) => row.id === selectedAssignment?.semesterId)?.label ??
    selectedAssignment?.semesterId;
  const sectionLabel = sections.find((row) => row.id === sectionId)?.label;
  const yearLabel = academicYears.find((row) => row.id === academicYearId)?.label;

  function applyDuration(periods: number, start: string) {
    setDurationPeriods(periods);
    if (!start) return;
    setEndTime(addMinutesToTime(start, periods * PERIOD_MINUTES));
  }

  return (
    <form action={formAction} className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <p className="text-[13px] font-semibold text-[var(--issm-ink)]">Add class</p>
        <p className="mt-0.5 text-[12px] text-[var(--issm-muted)]">
          {compactContext
            ? "Select Subject & Faculty. Day, time, and section context come from the calendar."
            : "Academic Year → Section → Day → Time → Subject & Faculty."}
        </p>
        {compactContext ? (
          <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
            {[yearLabel, sectionLabel, derivedProgramme, derivedSemester].filter(Boolean).join(" · ") ||
              "Context from calendar filters"}
          </p>
        ) : null}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {!compactContext ? (
          <>
            <Field name="academicYearFilter" label="Academic Year">
              <select
                id="academicYearFilter"
                value={academicYearId}
                onChange={(event) => {
                  setAcademicYearId(event.target.value);
                  setSectionId("");
                  setAssignmentId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All years / select if available</option>
                {yearOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </Field>

            <Field name="sectionFilter" label="Section">
              <select
                id="sectionFilter"
                value={sectionId}
                onChange={(event) => {
                  setSectionId(event.target.value);
                  setAssignmentId("");
                }}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Select section</option>
                {sectionOptions.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.label}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <input type="hidden" value={sectionId} readOnly />
        )}

        <Field name="scheduleType" label="Schedule">
          <select
            id="scheduleType"
            name="scheduleType"
            value={scheduleType}
            onChange={(event) => setScheduleType(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="WEEKLY">Weekly</option>
            <option value="ONE_OFF">One-off</option>
          </select>
        </Field>

        {scheduleType === "WEEKLY" ? (
          <>
            <Field name="dayOfWeek" label="Day">
              <select
                id="dayOfWeek"
                name="dayOfWeek"
                required
                defaultValue={initialWeekday ? String(initialWeekday) : ""}
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">Select day</option>
                {(Object.entries(ISO_WEEKDAY_LABELS) as Array<[string, string]>).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field name="effectiveFrom" label="Effective from">
              <input
                id="effectiveFrom"
                name="effectiveFrom"
                type="date"
                required
                className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              />
            </Field>
          </>
        ) : (
          <Field name="specificDate" label="Class date">
            <input
              id="specificDate"
              name="specificDate"
              type="date"
              required
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>
        )}

        <Field name="startTime" label="Start time">
          <input
            id="startTime"
            name="startTime"
            type="time"
            required
            value={startTime}
            onChange={(event) => {
              const next = event.target.value;
              setStartTime(next);
              applyDuration(durationPeriods, next);
            }}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
        <Field name="duration" label="Duration">
          <select
            id="duration"
            value={durationPeriods}
            onChange={(event) => applyDuration(Number(event.target.value), startTime)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value={1}>45 minutes</option>
            <option value={2}>90 minutes</option>
            <option value={3}>135 minutes</option>
          </select>
        </Field>
        <Field name="endTime" label="End time">
          <input
            id="endTime"
            name="endTime"
            type="time"
            required
            value={endTime}
            onChange={(event) => setEndTime(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>

        <Field name="facultyAssignmentId" label="Subject & Faculty">
          <select
            id="facultyAssignmentId"
            name="facultyAssignmentId"
            required
            disabled={!sectionId}
            value={assignmentId}
            onChange={(event) => setAssignmentId(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm sm:col-span-2"
          >
            <option value="">
              {!sectionId
                ? "Select section first"
                : matchingAssignments.length === 0
                  ? "No faculty mapping for this section"
                  : "Select subject & faculty"}
            </option>
            {matchingAssignments.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </Field>

        <Field name="room" label="Room (optional)">
          <input
            id="room"
            name="room"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
      </div>

      {selectedAssignment ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          Derived: Programme {derivedProgramme ?? "—"} · Semester {derivedSemester ?? "—"}
        </p>
      ) : null}

      {result ? (
        <p className={`text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p>
      ) : null}
      <Button type="submit" disabled={pending || !assignmentId}>
        {pending ? "Saving..." : "Save class"}
      </Button>
    </form>
  );
}
