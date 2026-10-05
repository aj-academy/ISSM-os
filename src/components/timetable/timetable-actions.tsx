"use client";

import type { ReactNode } from "react";
import { useActionState } from "react";
import {
  AcademicIconAction,
  type AcademicActionIcon,
} from "@/components/academic/academic-icon-action";
import { Button } from "@/components/ui/button";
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
}: {
  action: (formData: FormData) => Promise<TimetableActionResult>;
  hidden: Record<string, string>;
  label: string;
  extra?: ReactNode;
  icon?: AcademicActionIcon;
}) {
  const [result, formAction, pending] = useActionState(
    async (_prev: TimetableActionResult | null, formData: FormData) => action(formData),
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
      {result ? <p className={`text-xs ${result.ok ? "text-foreground" : "text-destructive"}`}>{result.message}</p> : null}
    </form>
  );
}

export function PublishArchiveButtons({
  id,
  version,
  status,
  affectedStudentCount,
}: {
  id: string;
  version: number;
  status: string;
  affectedStudentCount?: number;
}) {
  return (
    <div className="space-y-2">
      {status === "DRAFT" ? (
        <div className="space-y-1">
          {typeof affectedStudentCount === "number" ? (
            <p className="text-xs text-muted-foreground">
              Publish preview: {affectedStudentCount} people will receive an in-app notification. Email sends only if enabled in Super Admin email settings.
            </p>
          ) : null}
          <ActionForm
            action={publishTimetableAction}
            hidden={{ id, expectedVersion: String(version) }}
            label="Publish timetable"
            icon="publish"
          />
        </div>
      ) : null}
      {status !== "ARCHIVED" ? (
        <ActionForm
          action={archiveTimetableAction}
          hidden={{ id, expectedVersion: String(version) }}
          label="Archive timetable"
          icon="archive"
        />
      ) : null}
    </div>
  );
}

export function ExceptionForms({ entryId }: { entryId: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <ActionForm
        action={cancelOccurrenceAction}
        hidden={{ timetableEntryId: entryId }}
        label="Cancel occurrence"
        extra={
          <>
            <input name="exceptionDate" type="date" required className="h-9 rounded-md border border-input px-2 text-sm" />
            <input name="reason" placeholder="Reason" className="h-9 rounded-md border border-input px-2 text-sm" />
          </>
        }
      />
      <ActionForm
        action={rescheduleOccurrenceAction}
        hidden={{ timetableEntryId: entryId }}
        label="Reschedule occurrence"
        extra={
          <>
            <input name="exceptionDate" type="date" required className="h-9 rounded-md border border-input px-2 text-sm" />
            <input name="newStartTime" type="time" required className="h-9 rounded-md border border-input px-2 text-sm" />
            <input name="newEndTime" type="time" required className="h-9 rounded-md border border-input px-2 text-sm" />
            <input name="newRoom" placeholder="Room" className="h-9 rounded-md border border-input px-2 text-sm" />
          </>
        }
      />
    </div>
  );
}
