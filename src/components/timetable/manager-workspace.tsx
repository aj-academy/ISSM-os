import { TimetableCreateForm } from "@/components/timetable/timetable-form";
import { ExceptionForms, PublishArchiveButtons } from "@/components/timetable/timetable-actions";
import { WeekSchedule } from "@/components/timetable/week-schedule";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { EffectiveOccurrence, TimetableEntry, TimetableClassLabel } from "@/types/timetable";

export function TimetableManagerWorkspace({
  items,
  assignments,
  week,
  weekStart,
}: {
  items: Array<TimetableEntry & { label?: TimetableClassLabel }>;
  assignments: Array<{
    id: string;
    label: string;
    programmeId: string;
    batchId: string;
    semesterId: string;
    sectionId: string;
  }>;
  week: EffectiveOccurrence[];
  weekStart: string | null;
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Published week</CardTitle>
          <CardDescription>
            Effective timetable for the selected week. Exceptions are applied in memory and not written back.
            {weekStart ? ` Week of ${weekStart}.` : " Select a week date to resolve published classes."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="mb-4 flex flex-wrap gap-2">
            <input name="week" type="date" defaultValue={weekStart ?? undefined} className="h-10 rounded-md border border-input px-3 text-sm" />
            <button type="submit" className="h-10 rounded-md border border-input px-3 text-sm">
              Show week
            </button>
          </form>
          <WeekSchedule occurrences={week} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Schedules</CardTitle>
          <CardDescription>Drafts are hidden from faculty and students until published.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {items.length === 0 ? <p className="text-sm text-muted-foreground">No timetable entries match the current filters.</p> : null}
          {items.map((row) => (
            <div key={row.id} className="space-y-2 border-b border-border pb-4">
              <p className="text-sm font-medium">
                {row.label?.subjectName ?? "Subject"} · {row.schedule_type} · {row.start_time.slice(0, 5)}–{row.end_time.slice(0, 5)} · {row.status}
              </p>
              <p className="text-xs text-muted-foreground">
                {row.label?.programmeName} · {row.label?.sectionName} · {row.label?.facultyName}
                {row.room ? ` · ${row.room}` : ""} · v{row.version}
              </p>
              <PublishArchiveButtons id={row.id} version={row.version} status={row.status} />
              {row.status === "PUBLISHED" && row.schedule_type === "WEEKLY" ? <ExceptionForms entryId={row.id} /> : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create draft</CardTitle>
          <CardDescription>Select an ACTIVE faculty assignment. Dimensions come from the assignment, not free-text masters.</CardDescription>
        </CardHeader>
        <CardContent>
          <TimetableCreateForm assignments={assignments} />
        </CardContent>
      </Card>
    </div>
  );
}
