import { ISO_WEEKDAY_LABELS, type EffectiveOccurrence, type IsoWeekday } from "@/types/timetable";
import { isoWeekdayFromCivilDate } from "@/lib/timetable/day-of-week";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function WeekSchedule({
  occurrences,
  showFaculty = true,
  mobile = false,
}: {
  occurrences: EffectiveOccurrence[];
  showFaculty?: boolean;
  mobile?: boolean;
}) {
  const byDate = new Map<string, EffectiveOccurrence[]>();
  for (const row of occurrences) {
    const list = byDate.get(row.date) ?? [];
    list.push(row);
    byDate.set(row.date, list);
  }
  const dates = [...byDate.keys()].sort();

  if (dates.length === 0) {
    return <p className="text-sm text-muted-foreground">No published classes in this week.</p>;
  }

  return (
    <div className={mobile ? "space-y-3" : "grid gap-3 md:grid-cols-2"}>
      {dates.map((date) => (
        <Card key={date}>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">
              {ISO_WEEKDAY_LABELS[isoWeekdayFromCivilDate(date) as IsoWeekday]} · {date}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {byDate.get(date)?.map((row) => (
              <div key={`${row.entryId}-${row.date}`} className="rounded-md border border-border p-3">
                <p className="font-medium">
                  {row.startTime.slice(0, 5)}–{row.endTime.slice(0, 5)} · {row.subjectName}
                </p>
                <p className="text-muted-foreground">
                  {row.programmeName} · {row.sectionName}
                  {showFaculty ? ` · ${row.facultyName}` : ""}
                  {row.room ? ` · ${row.room}` : ""}
                </p>
                {row.status === "CANCELLED" ? (
                  <p className="text-destructive">Cancelled</p>
                ) : null}
                {row.status === "RESCHEDULED" ? (
                  <p className="text-primary">Rescheduled time</p>
                ) : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
