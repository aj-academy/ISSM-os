"use client";

import { useActionState, useMemo, useState } from "react";
import { Field } from "@/components/academic/fields";
import { Button } from "@/components/ui/button";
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
};

type MasterOption = { id: string; label: string };

const STEPS = [
  "Programme",
  "Semester",
  "Section",
  "Day / Week",
  "Subject & Faculty",
  "Time / Room",
] as const;

export function TimetableCreateForm({
  assignments,
  programmes = [],
  semesters = [],
  sections = [],
}: {
  assignments: AssignmentOption[];
  programmes?: MasterOption[];
  semesters?: Array<MasterOption & { programmeId?: string }>;
  sections?: Array<MasterOption & { batchId?: string; semesterId?: string }>;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: TimetableActionResult | null, formData: FormData) => createTimetableAction(formData),
    null,
  );
  const [programmeId, setProgrammeId] = useState("");
  const [semesterId, setSemesterId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [assignmentId, setAssignmentId] = useState("");
  const [scheduleType, setScheduleType] = useState("WEEKLY");

  const programmeOptions = useMemo(() => {
    if (programmes.length > 0) return programmes;
    const map = new Map<string, string>();
    for (const row of assignments) {
      if (!map.has(row.programmeId)) map.set(row.programmeId, row.programmeId);
    }
    return [...map.entries()].map(([id]) => ({ id, label: id }));
  }, [assignments, programmes]);

  const semesterOptions = useMemo(() => {
    const fromMasters = semesters.filter((row) => !programmeId || row.programmeId === programmeId);
    if (fromMasters.length > 0) return fromMasters;
    const ids = new Set(
      assignments.filter((row) => !programmeId || row.programmeId === programmeId).map((row) => row.semesterId),
    );
    return [...ids].map((id) => ({ id, label: id, programmeId }));
  }, [assignments, programmeId, semesters]);

  const sectionOptions = useMemo(() => {
    const fromMasters = sections.filter((row) => !semesterId || row.semesterId === semesterId);
    if (fromMasters.length > 0) {
      return fromMasters.filter((row) =>
        assignments.some(
          (assignment) =>
            assignment.sectionId === row.id &&
            (!programmeId || assignment.programmeId === programmeId) &&
            (!semesterId || assignment.semesterId === semesterId),
        ),
      );
    }
    const ids = new Set(
      assignments
        .filter(
          (row) =>
            (!programmeId || row.programmeId === programmeId) &&
            (!semesterId || row.semesterId === semesterId),
        )
        .map((row) => row.sectionId),
    );
    return [...ids].map((id) => ({ id, label: id, semesterId }));
  }, [assignments, programmeId, sections, semesterId]);

  const matchingAssignments = useMemo(
    () =>
      assignments.filter((row) => {
        if (programmeId && row.programmeId !== programmeId) return false;
        if (semesterId && row.semesterId !== semesterId) return false;
        if (sectionId && row.sectionId !== sectionId) return false;
        return true;
      }),
    [assignments, programmeId, sectionId, semesterId],
  );

  const stepIndex =
    !programmeId ? 0 : !semesterId ? 1 : !sectionId ? 2 : !assignmentId ? 4 : 5;

  return (
    <form action={formAction} className="space-y-4">
      <div className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
        <p className="text-[12px] font-semibold text-[var(--issm-ink)]">
          Step {Math.min(stepIndex + 1, STEPS.length)} of {STEPS.length}: {STEPS[Math.min(stepIndex, STEPS.length - 1)]}
        </p>
        <ol className="mt-2 flex flex-wrap gap-1.5 text-[11px] text-[var(--issm-muted)]">
          {STEPS.map((label, index) => (
            <li
              key={label}
              className={
                index === Math.min(stepIndex, STEPS.length - 1)
                  ? "rounded-md bg-white px-2 py-0.5 font-semibold text-[var(--issm-ink)]"
                  : "rounded-md px-2 py-0.5"
              }
            >
              {index + 1}. {label}
            </li>
          ))}
        </ol>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field name="programmeFilter" label="1. Programme">
          <select
            id="programmeFilter"
            value={programmeId}
            onChange={(event) => {
              setProgrammeId(event.target.value);
              setSemesterId("");
              setSectionId("");
              setAssignmentId("");
            }}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">Select programme</option>
            {programmeOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </Field>
        <Field name="semesterFilter" label="2. Semester">
          <select
            id="semesterFilter"
            value={semesterId}
            disabled={!programmeId}
            onChange={(event) => {
              setSemesterId(event.target.value);
              setSectionId("");
              setAssignmentId("");
            }}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">{programmeId ? "Select semester" : "Select programme first"}</option>
            {semesterOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </Field>
        <Field name="sectionFilter" label="3. Section">
          <select
            id="sectionFilter"
            value={sectionId}
            disabled={!semesterId}
            onChange={(event) => {
              setSectionId(event.target.value);
              setAssignmentId("");
            }}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">{semesterId ? "Select section" : "Select semester first"}</option>
            {sectionOptions.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </Field>
        <Field name="scheduleType" label="4. Day / Week type">
          <select
            id="scheduleType"
            name="scheduleType"
            value={scheduleType}
            onChange={(event) => setScheduleType(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="WEEKLY">Weekly class</option>
            <option value="ONE_OFF">One-off class</option>
          </select>
        </Field>
        {scheduleType === "WEEKLY" ? (
          <>
            <Field name="dayOfWeek" label="Weekday">
              <select
                id="dayOfWeek"
                name="dayOfWeek"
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
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
            />
          </Field>
        )}
        <Field name="facultyAssignmentId" label="5. Subject & Faculty">
          <select
            id="facultyAssignmentId"
            name="facultyAssignmentId"
            required
            disabled={!sectionId}
            value={assignmentId}
            onChange={(event) => setAssignmentId(event.target.value)}
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">
              {!sectionId
                ? "Select section first"
                : matchingAssignments.length === 0
                  ? "No faculty mapping for this class"
                  : "Select subject & faculty"}
            </option>
            {matchingAssignments.map((row) => (
              <option key={row.id} value={row.id}>
                {row.label}
              </option>
            ))}
          </select>
        </Field>
        <Field name="effectiveTo" label="Effective to (optional)">
          <input
            id="effectiveTo"
            name="effectiveTo"
            type="date"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
        <Field name="startTime" label="6. Start time">
          <input
            id="startTime"
            name="startTime"
            type="time"
            required
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
        <Field name="endTime" label="End time">
          <input
            id="endTime"
            name="endTime"
            type="time"
            required
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
        <Field name="room" label="Room (optional)">
          <input
            id="room"
            name="room"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
        <Field name="notes" label="Notes (optional)">
          <input
            id="notes"
            name="notes"
            className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
          />
        </Field>
      </div>
      {result ? (
        <p className={`text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p>
      ) : null}
      <Button type="submit" disabled={pending || !assignmentId}>
        {pending ? "Saving..." : "Save draft class"}
      </Button>
    </form>
  );
}
