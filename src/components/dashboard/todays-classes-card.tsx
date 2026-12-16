import { MetricCard } from "@/components/dashboard/metric-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TodaysClassesMetric } from "@/types/dashboard";

export function TodaysClassesCard({
  metric,
  href: _href,
  label: _label,
}: {
  metric: TodaysClassesMetric;
  href: string;
  label: string;
}) {
  if (!metric.timezoneConfigured) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Today&apos;s Classes</CardTitle>
          <CardDescription>
            Institution timezone is not configured, so today cannot be calculated on the server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Open Timetable from the sidebar once the institution timezone is configured.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <MetricCard
      label="Today's Classes"
      value={metric.count ?? 0}
      hint="Published classes for the institution civil date"
    />
  );
}
