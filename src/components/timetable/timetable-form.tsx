"use client";

import { useActionState } from "react";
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
};

export function TimetableCreateForm({ assignments }: { assignments: AssignmentOption[] }) {
  const [result, formAction, pending] = useActionState(
    async (_prev: TimetableActionResult | null, formData: FormData) => createTimetableAction(formData),
    null,
  );

  return (
    <form action={formAction} className="grid gap-3 sm:grid-cols-2">
      <Field name="facultyAssignmentId" label="Active faculty assignment">
        <select
          id="facultyAssignmentId"
          name="facultyAssignmentId"
          required
          className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">Select assignment</option>
          {assignments.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </Field>
      <Field name="scheduleType" label="Schedule type">
        <select id="scheduleType" name="scheduleType" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
          <option value="WEEKLY">Weekly</option>
          <option value="ONE_OFF">One-off</option>
        </select>
      </Field>
      <Field name="dayOfWeek" label="Weekday (weekly, Monday=1)">
        <select id="dayOfWeek" name="dayOfWeek" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
          <option value="">None</option>
          {(Object.entries(ISO_WEEKDAY_LABELS) as Array<[string, string]>).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      <Field name="specificDate" label="Specific date (one-off)">
        <input id="specificDate" name="specificDate" type="date" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </Field>
      <Field name="effectiveFrom" label="Effective from (weekly)">
        <input id="effectiveFrom" name="effectiveFrom" type="date" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </Field>
      <Field name="effectiveTo" label="Effective to (optional)">
        <input id="effectiveTo" name="effectiveTo" type="date" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </Field>
      <Field name="startTime" label="Start time">
        <input id="startTime" name="startTime" type="time" required className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </Field>
      <Field name="endTime" label="End time">
        <input id="endTime" name="endTime" type="time" required className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </Field>
      <Field name="room" label="Room (optional)">
        <input id="room" name="room" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </Field>
      <Field name="notes" label="Notes (optional)">
        <input id="notes" name="notes" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm" />
      </Field>
      {result ? (
        <p className={`sm:col-span-2 text-sm ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p>
      ) : null}
      <div className="sm:col-span-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving..." : "Save draft"}
        </Button>
      </div>
    </form>
  );
}
