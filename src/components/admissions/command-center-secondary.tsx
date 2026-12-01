import Link from "next/link";
import {
  BadgeCheck,
  Briefcase,
  CalendarClock,
  CircleDollarSign,
  ClipboardList,
  FileCheck2,
  FileWarning,
  Handshake,
  Layers,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CommunicationHealthCard,
  GrowthTrendChart,
  ProgrammeComparisonChart,
  SourceConversionChart,
  StageAgingChart,
} from "@/components/admissions/command-center/intelligence-charts";
import {
  AnalyticsCard,
  ProgressRing,
} from "@/components/admissions/command-center/dashboard-primitives";
import {
  AdmissionsFunnel,
  ProcessQueueRow,
  TeamPerformance,
} from "@/components/admissions/command-center";
import {
  applicationsHrefForBusinessRound,
} from "@/lib/admissions/business-journey";
import {
  visibleCommandCenterFunnelStages,
  withCommandCenterFilters,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import type { AdmissionsCommandCenterSecondary } from "@/server/services/admissions/command-center";
import { DASHBOARD_SHOWCASE } from "@/lib/admissions/dashboard-showcase";

function pct(numerator: number, denominator: number) {
  if (!denominator || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}

/**
 * Streaming secondary analytics for the Command Center (Business Journey,
 * growth, aging, rankings). Rendered after primary KPIs so population scans
 * and chart latency do not block the first viewport.
 */
export function CommandCenterSecondaryCharts({
  secondary,
  filters,
}: {
  secondary: AdmissionsCommandCenterSecondary;
  filters: CommandCenterFilters;
}) {
  const linkTo = (href: string) => withCommandCenterFilters(href, filters);
  const { performance, growthTrend, stageAging, businessJourney, leadRisk, communicationHealth } =
    secondary;
  const overview = businessJourney.overview;
  const businessFunnel = visibleCommandCenterFunnelStages(businessJourney.funnel ?? []).map(
    (stage) => ({
      ...stage,
      href: linkTo(stage.href),
    }),
  );
  const processQueues = (businessJourney.processQueue ?? []).map((item) => {
    const icon =
      item.key === "PRE_SCREENING" ? (
        <FileWarning className="h-4 w-4" />
      ) : item.key === "ROUND_1_MET" ? (
        <ClipboardList className="h-4 w-4" />
      ) : item.key === "ROUND_2_INTERVIEW" ? (
        <CalendarClock className="h-4 w-4" />
      ) : item.key === "ROUND_3_COUNSELLING" ? (
        <MessageSquare className="h-4 w-4" />
      ) : item.key === "ROUND_4_FEES" ? (
        <CircleDollarSign className="h-4 w-4" />
      ) : item.key === "ROUND_5_CONFIRMATION" ? (
        <BadgeCheck className="h-4 w-4" />
      ) : (
        <Handshake className="h-4 w-4" />
      );
    return {
      label: item.label,
      value: item.value,
      href: linkTo(item.href),
      hint: "Current workload in this stage",
      urgent: item.value > 0 && (item.key === "HANDOVER" || item.key === "ROUND_5_CONFIRMATION"),
      icon,
    };
  });
  const processEmpty = processQueues.every((item) => item.value === 0);
  void leadRisk;
  const demo = DASHBOARD_SHOWCASE;
  const displayFunnel =
    businessFunnel.length === 0 || businessFunnel.every((stage) => stage.count === 0)
      ? demo.funnel.map((stage) => ({ ...stage, href: linkTo(stage.href) }))
      : businessFunnel;
  const displayGrowth =
    growthTrend.points.length === 0 ||
    growthTrend.points.every(
      (point) => point.newLeads + point.submittedApplications + point.confirmedAdmissions === 0,
    )
      ? demo.growth
      : growthTrend.points;
  const displaySources =
    performance.topSources.length === 0 ? demo.sources : performance.topSources;
  const displayProgrammes =
    performance.topProgrammes.length === 0 ? demo.programmes : performance.topProgrammes;
  const displayTeam =
    performance.topCounsellors.length === 0
      ? { ...performance, topCounsellors: demo.counsellors, dateRangeLabel: demo.periodLabel }
      : performance;
  const displayProcess =
    processEmpty
      ? demo.processQueue.map((item) => {
          const icon =
            item.key === "PRE_SCREENING" ? (
              <FileWarning className="h-4 w-4" />
            ) : item.key === "ROUND_1_MET" ? (
              <ClipboardList className="h-4 w-4" />
            ) : item.key === "ROUND_3_COUNSELLING" ? (
              <MessageSquare className="h-4 w-4" />
            ) : item.key === "ROUND_4_FEES" ? (
              <CircleDollarSign className="h-4 w-4" />
            ) : item.key === "ROUND_5_CONFIRMATION" ? (
              <BadgeCheck className="h-4 w-4" />
            ) : (
              <Handshake className="h-4 w-4" />
            );
          return {
            label: item.label,
            value: item.value,
            href: linkTo(item.href),
            hint: "Current workload",
            urgent: item.value > 0 && (item.key === "HANDOVER" || item.key === "ROUND_5_CONFIRMATION"),
            icon,
          };
        })
      : processQueues;
  const displayAging =
    stageAging.rows.length === 0 || stageAging.rows.every((row) => row.pending === 0)
      ? demo.aging
      : stageAging.rows;

  const journeyItems = [
    {
      label: "Active",
      value: overview.activeInJourney || overview.inAdmissionRounds || demo.activeInJourney,
      href: linkTo("/admissions/applications?status=SUBMITTED"),
      tone: "navy" as const,
      icon: <Layers className="h-3.5 w-3.5" />,
    },
    {
      label: "Ready",
      value: overview.readyToConfirm || demo.readyToConfirm,
      href: linkTo(applicationsHrefForBusinessRound("ROUND_5_CONFIRMATION")),
      tone: "warning" as const,
      icon: <FileCheck2 className="h-3.5 w-3.5" />,
    },
    {
      label: "Apps",
      value: overview.applications || demo.applications,
      href: linkTo(applicationsHrefForBusinessRound("ALL")),
      tone: "navy" as const,
      icon: <Briefcase className="h-3.5 w-3.5" />,
    },
    {
      label: "Confirmed",
      value: overview.confirmed || demo.confirmed,
      href: linkTo("/admissions/confirmed?status=CONFIRMED"),
      tone: "success" as const,
      icon: <BadgeCheck className="h-3.5 w-3.5" />,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid gap-4 xl:grid-cols-2">
        <AnalyticsCard title="Admissions Growth Trend">
          <GrowthTrendChart
            points={displayGrowth}
            granularity={growthTrend.granularity || "day"}
            dateRangeLabel={growthTrend.dateRangeLabel || demo.periodLabel}
            complete={growthTrend.complete !== false}
          />
        </AnalyticsCard>
        <AnalyticsCard title="Admissions Funnel">
          <AdmissionsFunnel funnel={displayFunnel} />
        </AnalyticsCard>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <AnalyticsCard title="Lead Source Performance" className="min-w-0">
          <SourceConversionChart
            rows={displaySources}
            dateRangeLabel={performance.dateRangeLabel || demo.periodLabel}
            hrefForSource={(source) =>
              linkTo(`/admissions/leads?source=${encodeURIComponent(source)}`)
            }
          />
        </AnalyticsCard>
        <AnalyticsCard
          title="Team Performance"
          className="min-w-0"
          action={
            <Button asChild size="sm" variant="outline" className="rounded-xl">
              <Link href="/admissions/reports">Open Reports</Link>
            </Button>
          }
        >
          <TeamPerformance
            performance={displayTeam}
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
        </AnalyticsCard>
        <AnalyticsCard title="Programme Performance" className="min-w-0 md:col-span-2 xl:col-span-1">
          <ProgrammeComparisonChart
            rows={displayProgrammes}
            dateRangeLabel={performance.dateRangeLabel || demo.periodLabel}
            hrefForProgramme={(programmeId, programme) =>
              linkTo(
                programmeId
                  ? `/admissions/leads?programmeId=${encodeURIComponent(programmeId)}`
                  : `/admissions/leads?search=${encodeURIComponent(programme)}`,
              )
            }
          />
        </AnalyticsCard>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <AnalyticsCard title="Business Journey">
          <div className="grid grid-cols-2 gap-3">
            {journeyItems.map((item) => (
              <Link
                key={item.label}
                href={item.href}
                prefetch={false}
                className="flex flex-col items-center rounded-2xl border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-2 py-3 no-underline transition hover:border-[var(--issm-navy)]/30"
              >
                <ProgressRing
                  value={pct(Number(item.value), Number(overview.applications || 1)) ?? 0}
                  size={52}
                  stroke={5}
                  tone={item.tone === "success" ? "success" : item.tone === "warning" ? "warning" : "navy"}
                />
                <p className="m-0 mt-2 text-[18px] font-bold tabular-nums text-[var(--issm-ink)]">
                  {item.value}
                </p>
                <p className="m-0 text-[11px] text-[var(--issm-muted)]">{item.label}</p>
              </Link>
            ))}
          </div>
        </AnalyticsCard>

        <AnalyticsCard title="Process Queue">
          <ul className="m-0 grid gap-2 p-0">
            {displayProcess.map((item) => (
              <ProcessQueueRow key={item.label} item={item} />
            ))}
          </ul>
        </AnalyticsCard>

        <AnalyticsCard title="Application Age">
          <StageAgingChart
            rows={displayAging}
            note={stageAging.note || "Sample aging mix by stage"}
            truncated={stageAging.truncated}
            sampledApplicationCount={
              displayAging === demo.aging
                ? demo.aging.reduce((sum, row) => sum + row.pending, 0)
                : stageAging.sampledApplicationCount
            }
            eligibleApplicationCount={stageAging.eligibleApplicationCount}
          />
        </AnalyticsCard>

        <AnalyticsCard title="Automation">
          <CommunicationHealthCard
            pending={
              communicationHealth?.available
                ? communicationHealth.emailJobsPending
                : demo.communication.pending
            }
            failed={
              communicationHealth?.available
                ? communicationHealth.emailJobsFailedRecent
                : demo.communication.failed
            }
            href={linkTo(
              communicationHealth?.available
                ? communicationHealth.href
                : demo.communication.href,
            )}
          />
        </AnalyticsCard>
      </div>
    </div>
  );
}
