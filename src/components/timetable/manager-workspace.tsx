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
  programmes = [],
  semesters = [],
  sections = [],
  academicYears = [],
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
  programmes?: Array<{ id: string; label: string }>;
  semesters?: Array<{ id: string; label: string; programmeId?: string }>;
  sections?: Array<{ id: string; label: string; batchId?: string; semesterId?: string }>;
  academicYears?: Array<{ id: string; label: string }>;
}) {
  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Published week</CardTitle>
          <CardDescription>
            Today / Week view of published classes.
            {weekStart ? ` Week of ${weekStart}.` : " Choose a week date to resolve published classes."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="mb-4 flex flex-wrap gap-2">
            <input
              name="week"
              type="date"
              defaultValue={weekStart ?? undefined}
              className="h-[34px] rounded-md border border-input px-3 text-[13px]"
            />
            <button type="submit" className="h-8 rounded-md border border-input px-3 text-[13px] font-semibold">
              Show week
            </button>
          </form>
          <WeekSchedule occurrences={week} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Existing classes</CardTitle>
          <CardDescription>
            Section schedules already created. Drafts stay hidden from faculty and students until published.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No timetable entries match the current filters.</p>
          ) : null}
          {items.map((row) => (
            <div key={row.id} className="space-y-2 border-b border-border pb-4">
              <p className="text-sm font-medium">
                {row.label?.subjectName ?? "Subject"} · {row.schedule_type} · {row.start_time.slice(0, 5)}–
                {row.end_time.slice(0, 5)} · {row.status}
              </p>
              <p className="text-xs text-muted-foreground">
                {row.label?.programmeName} · {row.label?.sectionName} · {row.label?.facultyName}
                {row.room ? ` · ${row.room}` : ""} · v{row.version}
              </p>
              <PublishArchiveButtons id={row.id} version={row.version} status={row.status} />
              {row.status === "PUBLISHED" && row.schedule_type === "WEEKLY" ? (
                <ExceptionForms entryId={row.id} />
              ) : null}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add class</CardTitle>
          <CardDescription>
            Academic Year → Section → Day → Time → Subject & Faculty. Programme/semester are derived
            from the selected faculty mapping.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TimetableCreateForm
            assignments={assignments}
            programmes={programmes}
            semesters={semesters}
            sections={sections}
            academicYears={academicYears}
          />
        </CardContent>
      </Card>
    </div>
  );
}
