"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import {
  AcademicIconAction,
  type AcademicActionIcon,
} from "@/components/academic/academic-icon-action";
import { Button } from "@/components/ui/button";
import { PERIOD_MINUTES, addMinutesToTime } from "@/lib/timetable/periods";
import {
  archiveTimetableAction,
  cancelOccurrenceAction,
  publishTimetableAction,
  rescheduleOccurrenceAction,
  type TimetableActionResult,
} from "@/server/actions/timetable";

function ActionForm({
  action,
  hidden,
  label,
  extra,
  icon,
  onDone,
}: {
  action: (formData: FormData) => Promise<TimetableActionResult>;
  hidden: Record<string, string>;
  label: string;
  extra?: ReactNode;
  icon?: AcademicActionIcon;
  onDone?: () => void;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: TimetableActionResult | null, formData: FormData) => {
      const next = await action(formData);
      if (next.ok) onDone?.();
      return next;
    },
    null,
  );
  return (
    <form action={formAction} className="flex flex-wrap items-end gap-2">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {extra}
      {icon ? (
        <AcademicIconAction type="submit" label={label} icon={icon} disabled={pending} />
      ) : (
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Saving..." : label}
        </Button>
      )}
      {result ? (
        <p className={`text-xs ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p>
      ) : null}
    </form>
  );
}

export function PublishArchiveButtons({
  id,
  version,
  status,
  affectedStudentCount,
  onDone,
}: {
  id: string;
  version: number;
  status: string;
  affectedStudentCount?: number;
  onDone?: () => void;
}) {
  return (
    <div className="space-y-2">
      {status === "DRAFT" ? (
        <div className="space-y-1">
          {typeof affectedStudentCount === "number" ? (
            <p className="text-xs text-muted-foreground">
              Publish preview: {affectedStudentCount} people will receive an in-app notification. Email
              sends only if enabled in Super Admin email settings.
            </p>
          ) : null}
          <ActionForm
            action={publishTimetableAction}
            hidden={{ id, expectedVersion: String(version) }}
            label="Publish timetable"
            icon="publish"
            onDone={onDone}
          />
        </div>
      ) : null}
      {status !== "ARCHIVED" ? (
        <ActionForm
          action={archiveTimetableAction}
          hidden={{ id, expectedVersion: String(version) }}
          label="Archive timetable"
          icon="archive"
          onDone={onDone}
        />
      ) : null}
    </div>
  );
}

export function ExceptionForms({
  entryId,
  mode = "both",
  defaultDate,
  defaultStart,
  defaultEnd,
  onDone,
}: {
  entryId: string;
  mode?: "cancel" | "reschedule" | "both";
  defaultDate?: string;
  defaultStart?: string;
  defaultEnd?: string;
  onDone?: () => void;
}) {
  const start = defaultStart ?? "";
  const end = defaultEnd ?? (start ? addMinutesToTime(start, PERIOD_MINUTES) : "");
  return (
    <div className="grid gap-3">
      {mode === "cancel" || mode === "both" ? (
        <ActionForm
          action={cancelOccurrenceAction}
          hidden={{ timetableEntryId: entryId }}
          label="Confirm cancel"
          onDone={onDone}
          extra={
            <>
              <input
                name="exceptionDate"
                type="date"
                required
                defaultValue={defaultDate}
                className="h-9 rounded-md border border-input px-2 text-sm"
              />
              <input
                name="reason"
                placeholder="Reason"
                required
                className="h-9 min-w-[160px] rounded-md border border-input px-2 text-sm"
              />
            </>
          }
        />
      ) : null}
      {mode === "reschedule" || mode === "both" ? (
        <ActionForm
          action={rescheduleOccurrenceAction}
          hidden={{ timetableEntryId: entryId }}
          label="Confirm reschedule"
          onDone={onDone}
          extra={
            <>
              <input
                name="exceptionDate"
                type="date"
                required
                defaultValue={defaultDate}
                className="h-9 rounded-md border border-input px-2 text-sm"
              />
              <input
                name="newStartTime"
                type="time"
                required
                defaultValue={start}
                className="h-9 rounded-md border border-input px-2 text-sm"
              />
              <input
                name="newEndTime"
                type="time"
                required
                defaultValue={end}
                className="h-9 rounded-md border border-input px-2 text-sm"
              />
              <input
                name="newRoom"
                placeholder="Room (optional)"
                className="h-9 rounded-md border border-input px-2 text-sm"
              />
            </>
          }
        />
      ) : null}
    </div>
  );
}
