import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TodaysClassesMetric } from "@/types/dashboard";

function formatTime(value: string) {
  return value.length >= 5 ? value.slice(0, 5) : value;
}

export function TodaysClassesPanel({ metric }: { metric: TodaysClassesMetric }) {
  if (!metric.timezoneConfigured) {
    return (
      <Card className="h-full shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Today&apos;s Classes</CardTitle>
          <CardDescription>
            Institution timezone is not configured, so today cannot be calculated on the server.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const classes = metric.classes ?? [];
  const empty = classes.length === 0;

  return (
    <Card className="h-full shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Today&apos;s Classes</CardTitle>
        {!empty ? (
          <CardDescription>
            {metric.count} published class{metric.count === 1 ? "" : "es"} today
          </CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {empty ? (
          <p className="text-muted-foreground">No classes scheduled for today.</p>
        ) : (
          classes.map((row) => (
            <div
              key={`${row.startTime}-${row.subjectName}-${row.sectionName}-${row.facultyName}`}
              className="rounded-md border border-[var(--issm-line)] px-3 py-2"
            >
              <p className="font-medium text-[var(--issm-ink)]">
                {formatTime(row.startTime)}–{formatTime(row.endTime)} · {row.subjectName}
              </p>
              <p className="text-[11px] text-[var(--issm-muted)]">
                {row.sectionName} · {row.facultyName}
              </p>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  );
}
