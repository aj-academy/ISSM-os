import { MetricCard } from "@/components/dashboard/metric-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { QuickAction } from "@/components/dashboard/quick-action";
import type { TodaysClassesMetric } from "@/types/dashboard";

export function TodaysClassesCard({
  metric,
  href,
  label,
}: {
  metric: TodaysClassesMetric;
  href: string;
  label: string;
}) {
  if (!metric.timezoneConfigured) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Timetable available</CardTitle>
          <CardDescription>
            Institution timezone is not configured, so today cannot be calculated on the server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <QuickAction href={href} label={label} variant="outline" />
        </CardContent>
      </Card>
    );
  }
  return <MetricCard label="Today's Classes" value={metric.count ?? 0} href={href} hint="Published classes for the institution civil date" />;
}
