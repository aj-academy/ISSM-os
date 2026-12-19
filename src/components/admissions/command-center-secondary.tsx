import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SourceConversionChart } from "@/components/admissions/command-center/intelligence-charts";
import { AnalyticsCard } from "@/components/admissions/command-center/dashboard-primitives";
import { TeamPerformance } from "@/components/admissions/command-center";
import {
  withCommandCenterFilters,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import type { AdmissionsCommandCenterSecondary } from "@/server/services/admissions/command-center";

/**
 * Streaming secondary analytics for the Command Center (Lead Source + Team).
 * Heavy Business Journey / programme / aging / automation cards were removed
 * so population scans do not block the dashboard.
 */
export function CommandCenterSecondaryCharts({
  secondary,
  filters,
  showApplicationMetrics = false,
}: {
  secondary: AdmissionsCommandCenterSecondary;
  filters: CommandCenterFilters;
  showApplicationMetrics?: boolean;
}) {
  const linkTo = (href: string) => withCommandCenterFilters(href, filters);
  const { performance } = secondary;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <AnalyticsCard title="Lead Source Performance" className="min-w-0">
          <SourceConversionChart
            compact
            rows={performance.topSources}
            dateRangeLabel={performance.dateRangeLabel}
            hrefForSource={(source, row) => {
              const vendorId =
                typeof row.vendorId === "string" ? row.vendorId.trim() : "";
              if (vendorId) {
                return linkTo(`/admissions/vendors`);
              }
              return linkTo(`/admissions/leads?source=${encodeURIComponent(source)}`);
            }}
          />
        </AnalyticsCard>
        <AnalyticsCard
          title="Team Performance"
          className="min-w-0"
          action={
            <Button asChild size="sm" variant="outline" className="rounded-[2px]">
              <Link href="/admissions/reports">Open Reports</Link>
            </Button>
          }
        >
          <TeamPerformance
            performance={performance}
            showApplicationMetrics={showApplicationMetrics}
            memberHref={(userId) =>
              linkTo(
                userId
                  ? `/admissions/leads?assignedToUserId=${encodeURIComponent(userId)}`
                  : "/admissions/team",
              )
            }
          />
        </AnalyticsCard>
      </div>
    </div>
  );
}
