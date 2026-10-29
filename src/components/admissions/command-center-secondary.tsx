import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  GrowthTrendChart,
  ProgrammeComparisonChart,
  SourceConversionChart,
  StageAgingChart,
} from "@/components/admissions/command-center/intelligence-charts";
import { DashboardSection } from "@/components/admissions/command-center/dashboard-primitives";
import { TeamPerformance } from "@/components/admissions/command-center";
import {
  withCommandCenterFilters,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import type { AdmissionsCommandCenterSecondary } from "@/server/services/admissions/command-center";

/**
 * Streaming secondary analytics for the Command Center (growth, aging, rankings).
 * Rendered after primary KPIs so chart latency does not block the first viewport.
 */
export function CommandCenterSecondaryCharts({
  secondary,
  filters,
}: {
  secondary: AdmissionsCommandCenterSecondary;
  filters: CommandCenterFilters;
}) {
  const linkTo = (href: string) => withCommandCenterFilters(href, filters);
  const { performance, growthTrend, stageAging } = secondary;

  return (
    <div className="space-y-7">
      <DashboardSection
        title="Admissions Growth Trend"
        description={`${growthTrend.dateRangeLabel} · separate event dates per series — not cohort conversion.`}
      >
        <GrowthTrendChart
          points={growthTrend.points}
          granularity={growthTrend.granularity}
          dateRangeLabel={growthTrend.dateRangeLabel}
          complete={growthTrend.complete !== false}
        />
      </DashboardSection>

      <DashboardSection
        title="Admission Bottleneck & Application Age"
        description="Current process-queue workload by application age (days since submitted_at / created_at) — not stage-entry duration."
      >
        <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
          <StageAgingChart
            rows={stageAging.rows}
            note={stageAging.note}
            truncated={stageAging.truncated}
            sampledApplicationCount={stageAging.sampledApplicationCount}
            eligibleApplicationCount={stageAging.eligibleApplicationCount}
          />
        </div>
      </DashboardSection>

      <DashboardSection
        title={`Team performance · ${performance.dateRangeLabel}`}
        description={`Counsellor activity in ${performance.dateRangeLabel}. Confirmations here are period-attributed via assigned leads — overall confirmed inventory may be higher.`}
        action={
          <Button asChild size="sm" variant="outline">
            <Link href="/admissions/reports">Open reports</Link>
          </Button>
        }
      >
        <TeamPerformance
          performance={performance}
          queues={{
            followUpsToday: 0,
            overdueFollowUps: 0,
            unassignedLeads: 0,
            upcomingInterviews: 0,
            pendingOffers: 0,
            recentConfirmations: 0,
            openTasks: 0,
            tasksDueToday: 0,
            callbacksDue: 0,
          }}
          kpis={{
            totalLeads: 0,
            newLeads: 0,
            applications: 0,
            selected: 0,
            offersIssued: 0,
            confirmedAdmissions: 0,
            pendingDocuments: 0,
            pendingEligibility: 0,
            upcomingInterviews: 0,
            pendingHandovers: 0,
          }}
          memberHref={(userId) =>
            linkTo(
              userId
                ? `/admissions/leads?assignedToUserId=${encodeURIComponent(userId)}`
                : "/admissions/team",
            )
          }
        />
        <p className="m-0 mt-2 text-[12px] text-[var(--issm-muted)]">
          Team confirmations sum assigned-lead outcomes in this window (
          {performance.topCounsellors.reduce(
            (sum, row) => sum + Number(row.confirmedAdmissions ?? 0),
            0,
          )}{" "}
          in window).
        </p>
      </DashboardSection>

      <div className="grid gap-4 lg:grid-cols-2">
        <DashboardSection
          title="Lead source performance"
          description={`${performance.dateRangeLabel} · primary source attribution · click a source to filter leads.`}
        >
          <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
            <SourceConversionChart
              rows={performance.topSources}
              dateRangeLabel={performance.dateRangeLabel}
              hrefForSource={(source) =>
                linkTo(`/admissions/leads?source=${encodeURIComponent(source)}`)
              }
            />
          </div>
        </DashboardSection>
        <DashboardSection
          title="Programme performance"
          description={`${performance.dateRangeLabel} · interested leads, applications and confirmations.`}
        >
          <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-4">
            <ProgrammeComparisonChart
              rows={performance.topProgrammes}
              dateRangeLabel={performance.dateRangeLabel}
              hrefForProgramme={(programmeId, programme) =>
                linkTo(
                  programmeId
                    ? `/admissions/leads?programmeId=${encodeURIComponent(programmeId)}`
                    : `/admissions/leads?search=${encodeURIComponent(programme)}`,
                )
              }
            />
          </div>
        </DashboardSection>
      </div>
    </div>
  );
}
