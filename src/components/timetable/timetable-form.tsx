"use client";

import { useActionState, useMemo, useState } from "react";
import {
  academicFeedbackMessage,
  useAcademicToast,
} from "@/components/academic/academic-toast";
import { Field } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
import { PERIOD_MINUTES, addMinutesToTime } from "@/lib/timetable/periods";
import {
  createTimetableAction,
  updateTimetableAction,
  type TimetableActionResult,
} from "@/server/actions/timetable";
import { ISO_WEEKDAY_LABELS, type TimetableEntry } from "@/types/timetable";

type AssignmentOption = {
  id: string;
  label: string;
  programmeId: string;
  batchId: string;
  semesterId: string;
  sectionId: string;
  subjectId?: string;
  subjectName?: string;
  facultyProfileId?: string;
  facultyName?: string;
  academicYearId?: string;
};

type MasterOption = { id: string; label: string };

function timetableErrorMessage(message: string | undefined) {
  const raw = (message ?? "").toLowerCase();
  if (raw.includes("faculty") && (raw.includes("overlap") || raw.includes("conflict") || raw.includes("period"))) {
    return "Faculty already has another class during this period.";
  }
  if (raw.includes("section") && (raw.includes("overlap") || raw.includes("conflict") || raw.includes("period"))) {
    return "This section already has another class during this period.";
  }
  return academicFeedbackMessage(message, "Unable to save class. Please try again.");
}

function useTimetableFormAction(
  action: (formData: FormData) => Promise<TimetableActionResult>,
  successMessage: string,
  onDone?: () => void,
) {
  const toast = useAcademicToast();
  return useActionState(async (_prev: TimetableActionResult | null, formData: FormData) => {
    const next = await action(formData);
    if (next.ok) {
      toast.success(successMessage);
      onDone?.();
    } else {
      toast.error(timetableErrorMessage(next.message));
    }
    return next;
  }, null);
}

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
  initialEffectiveFrom,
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
  initialEffectiveFrom?: string;
  compactContext?: boolean;
  onCreated?: () => void;
}) {
  const [result, formAction, pending] = useTimetableFormAction(
    createTimetableAction,
    "Class scheduled successfully.",
    onCreated,
  );
  const [academicYearId, setAcademicYearId] = useState(initialAcademicYearId ?? "");
  const [sectionId, setSectionId] = useState(initialSectionId ?? "");
  const [subjectId, setSubjectId] = useState("");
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

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of matchingAssignments) {
      if (row.subjectId) {
        map.set(row.subjectId, row.subjectName ?? row.label);
      }
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [matchingAssignments]);

  const facultyOptions = useMemo(() => {
    const scoped = subjectId
      ? matchingAssignments.filter((row) => row.subjectId === subjectId)
      : matchingAssignments;
    return scoped;
  }, [matchingAssignments, subjectId]);

  const selectedAssignment = matchingAssignments.find((row) => row.id === assignmentId);
  const derivedProgramme =
    programmes.find((row) => row.id === selectedAssignment?.programmeId)?.label ??
    selectedAssignment?.programmeId;
  const derivedSemester =
    semesters.find((row) => row.id === selectedAssignment?.semesterId)?.label ??
    selectedAssignment?.semesterId;
  const sectionLabel = sections.find((row) => row.id === sectionId)?.label;
  const yearLabel = academicYears.find((row) => row.id === academicYearId)?.label;
  const weekdayLabel =
    initialWeekday && initialWeekday >= 1 && initialWeekday <= 7
      ? ISO_WEEKDAY_LABELS[initialWeekday as 1 | 2 | 3 | 4 | 5 | 6 | 7]
      : null;
  const effectiveFromDefault =
    initialEffectiveFrom ?? new Date().toISOString().slice(0, 10);

  function applyDuration(periods: number, start: string) {
    setDurationPeriods(periods);
    if (!start) return;
    setEndTime(addMinutesToTime(start, periods * PERIOD_MINUTES));
  }

  return (
    <form data-issm-confirm="save" action={formAction} className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <p className="text-[13px] font-semibold text-[var(--issm-ink)]">
          {compactContext ? "Assign class" : "Add class"}
        </p>
        <p className="mt-0.5 text-[12px] text-[var(--issm-muted)]">
          {compactContext
            ? "Select Subject and Faculty. Day, time, and section context come from the calendar."
            : "Academic Year → Section → Day → Time → Subject & Faculty."}
        </p>
        {compactContext ? (
          <p className="mt-1 text-[12px] text-[var(--issm-muted)]">
            {[
              yearLabel,
              sectionLabel,
              derivedProgramme,
              derivedSemester,
              weekdayLabel,
              startTime && endTime ? `${startTime.slice(0, 5)}–${endTime.slice(0, 5)}` : null,
            ]
              .filter(Boolean)
              .join(" · ") || "Context from calendar filters"}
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
                  setSubjectId("");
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
                  setSubjectId("");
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
                    {(Object.entries(ISO_WEEKDAY_LABELS) as Array<[string, string]>).map(
                      ([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </Field>
                <Field name="effectiveFrom" label="Effective from">
                  <input
                    id="effectiveFrom"
                    name="effectiveFrom"
                    type="date"
                    required
                    defaultValue={effectiveFromDefault}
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
                  defaultValue={initialEffectiveFrom}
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
          </>
        ) : (
          <>
            <input type="hidden" name="scheduleType" value="WEEKLY" />
            <input type="hidden" name="dayOfWeek" value={String(initialWeekday ?? "")} />
            <input type="hidden" name="effectiveFrom" value={effectiveFromDefault} />
            <input type="hidden" name="startTime" value={startTime} />
            <input type="hidden" name="endTime" value={endTime} />
            <Field name="duration" label="Duration (optional)">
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
          </>
        )}

        <Field name="subjectFilter" label="Subject">
          <select
            id="subjectFilter"
            value={subjectId}
            disabled={!sectionId}
            onChange={(event) => {
              setSubjectId(event.target.value);
              setAssignmentId("");
            }}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">
              {!sectionId
                ? "Select section first"
                : subjectOptions.length === 0
                  ? "No subjects mapped for this section"
                  : "Select subject"}
            </option>
            {subjectOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </Field>

        <Field name="facultyAssignmentId" label="Faculty">
          <select
            id="facultyAssignmentId"
            name="facultyAssignmentId"
            required
            disabled={!subjectId}
            value={assignmentId}
            onChange={(event) => setAssignmentId(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">
              {!subjectId
                ? "Select subject first"
                : facultyOptions.length === 0
                  ? "No faculty mapped for this subject"
                  : "Select faculty"}
            </option>
            {facultyOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.facultyName ?? row.label}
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
      <Button type="submit" disabled={pending || !assignmentId} loading={pending} loadingLabel="Saving...">
        Save Class
      </Button>
    </form>
  );
}

export function TimetableEditForm({
  entry,
  assignments,
  onSaved,
}: {
  entry: TimetableEntry;
  assignments: AssignmentOption[];
  onSaved?: () => void;
}) {
  const [result, formAction, pending] = useTimetableFormAction(
    updateTimetableAction,
    "Class updated successfully.",
    onSaved,
  );
  const sectionAssignments = useMemo(
    () =>
      assignments.filter((row) => {
        const current = assignments.find((a) => a.id === entry.faculty_assignment_id);
        return !current || row.sectionId === current.sectionId;
      }),
    [assignments, entry.faculty_assignment_id],
  );
  const current = sectionAssignments.find((row) => row.id === entry.faculty_assignment_id);
  const [subjectId, setSubjectId] = useState(current?.subjectId ?? "");
  const [assignmentId, setAssignmentId] = useState(entry.faculty_assignment_id);
  const [startTime, setStartTime] = useState(entry.start_time.slice(0, 5));
  const [endTime, setEndTime] = useState(entry.end_time.slice(0, 5));
  const [durationPeriods, setDurationPeriods] = useState(() => {
    const mins =
      (Number(entry.end_time.slice(0, 2)) * 60 + Number(entry.end_time.slice(3, 5))) -
      (Number(entry.start_time.slice(0, 2)) * 60 + Number(entry.start_time.slice(3, 5)));
    return Math.max(1, Math.round(mins / PERIOD_MINUTES));
  });

  const subjectOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of sectionAssignments) {
      if (row.subjectId) map.set(row.subjectId, row.subjectName ?? row.label);
    }
    return [...map.entries()].map(([id, label]) => ({ id, label }));
  }, [sectionAssignments]);

  const facultyOptions = useMemo(
    () =>
      subjectId
        ? sectionAssignments.filter((row) => row.subjectId === subjectId)
        : sectionAssignments,
    [sectionAssignments, subjectId],
  );

  function applyDuration(periods: number, start: string) {
    setDurationPeriods(periods);
    if (!start) return;
    setEndTime(addMinutesToTime(start, periods * PERIOD_MINUTES));
  }

  return (
    <form data-issm-confirm="save" action={formAction} className="space-y-4">
      <input type="hidden" name="id" value={entry.id} />
      <input type="hidden" name="expectedVersion" value={String(entry.version)} />
      <input type="hidden" name="scheduleType" value={entry.schedule_type} />
      {entry.schedule_type === "WEEKLY" ? (
        <>
          <input type="hidden" name="dayOfWeek" value={String(entry.day_of_week ?? "")} />
          <input type="hidden" name="effectiveFrom" value={entry.effective_from ?? ""} />
          {entry.effective_to ? (
            <input type="hidden" name="effectiveTo" value={entry.effective_to} />
          ) : null}
        </>
      ) : (
        <input type="hidden" name="specificDate" value={entry.specific_date ?? ""} />
      )}

      <p className="text-[12px] text-[var(--issm-muted)]">
        Context stays locked to this section. Change Subject, Faculty, Room, or duration/time.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="subjectFilter" label="Subject">
          <select
            id="editSubjectFilter"
            value={subjectId}
            onChange={(event) => {
              setSubjectId(event.target.value);
              setAssignmentId("");
            }}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Select subject</option>
            {subjectOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </Field>

        <Field name="facultyAssignmentId" label="Faculty">
          <select
            id="editFacultyAssignmentId"
            name="facultyAssignmentId"
            required
            value={assignmentId}
            onChange={(event) => setAssignmentId(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Select faculty</option>
            {facultyOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.facultyName ?? row.label}
              </option>
            ))}
          </select>
        </Field>

        <Field name="startTime" label="Start time">
          <input
            id="editStartTime"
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
            id="editDuration"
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
            id="editEndTime"
            name="endTime"
            type="time"
            required
            value={endTime}
            onChange={(event) => setEndTime(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>

        <Field name="room" label="Room (optional)">
          <input
            id="editRoom"
            name="room"
            defaultValue={entry.room ?? ""}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
      </div>

      {result ? (
        <p className={`text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p>
      ) : null}
      <Button type="submit" disabled={pending || !assignmentId} loading={pending} loadingLabel="Saving...">
        Save changes
      </Button>
    </form>
  );
}
