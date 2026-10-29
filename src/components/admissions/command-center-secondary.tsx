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
  GrowthTrendChart,
  LeadRiskMonitor,
  ProgrammeComparisonChart,
  SourceConversionChart,
  StageAgingChart,
} from "@/components/admissions/command-center/intelligence-charts";
import { DashboardSection } from "@/components/admissions/command-center/dashboard-primitives";
import {
  AdmissionsFunnel,
  MetricCard,
  ProcessQueueRow,
  TeamPerformance,
} from "@/components/admissions/command-center";
import { AdmissionsEmptyState } from "@/components/admissions/ui";
import { applicationsHrefForBusinessRound } from "@/lib/admissions/business-journey";
import {
  visibleCommandCenterFunnelStages,
  withCommandCenterFilters,
  type CommandCenterFilters,
} from "@/lib/admissions/command-center-filters";
import type { AdmissionsCommandCenterSecondary } from "@/server/services/admissions/command-center";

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
  const { performance, growthTrend, stageAging, businessJourney, leadRisk } = secondary;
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
  const confirmationAlert = leadRisk.filter((item) => item.key === "pending_confirmation");

  return (
    <div className="space-y-7">
      <DashboardSection
        title="Business journey"
        description="Journey-derived stock — active applications, confirmation readiness, and seat health."
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricCard
            item={{
              label: "Active in journey",
              value: overview.activeInJourney ?? overview.inAdmissionRounds ?? 0,
              href: linkTo("/admissions/applications?status=SUBMITTED"),
              hint: "Not confirmed / stopped",
              shareOf: overview.applications,
              icon: <Layers className="h-4 w-4" />,
            }}
          />
          <MetricCard
            item={{
              label: "Ready to confirm",
              value: overview.readyToConfirm ?? 0,
              href: linkTo(applicationsHrefForBusinessRound("ROUND_5_CONFIRMATION")),
              hint: "R5 confirmation pending",
              tone: "warning",
              shareOf: overview.applications,
              icon: <FileCheck2 className="h-4 w-4" />,
            }}
          />
          <MetricCard
            item={{
              label: "Applications in journey",
              value: overview.applications,
              href: linkTo(applicationsHrefForBusinessRound("ALL")),
              hint: "Excludes draft / cancelled",
              icon: <Briefcase className="h-4 w-4" />,
            }}
          />
          <MetricCard
            item={{
              label: "Confirmed (journey)",
              value: overview.confirmed,
              href: linkTo("/admissions/confirmed?status=CONFIRMED"),
              hint:
                businessJourney.seatHealth?.seatCapacity != null
                  ? `${businessJourney.seatHealth.remaining ?? 0} seats remaining`
                  : overview.conversionPercent != null
                    ? `${overview.conversionPercent}% app→confirmed`
                    : "Journey confirmation stock",
              tone: "success",
              shareOf: overview.applications,
              icon: <BadgeCheck className="h-4 w-4" />,
            }}
          />
        </div>
        {confirmationAlert.length > 0 ? (
          <div className="mt-4">
            <LeadRiskMonitor items={confirmationAlert} linkTo={linkTo} />
          </div>
        ) : null}
      </DashboardSection>

      <div className="grid gap-4 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-8">
          <DashboardSection
            title="Five-round admissions funnel"
            description="Reached-stage counts through R5 Confirmation. Current waiting work is shown in Process queue and Stage Aging."
          >
            <div className="rounded-[10px] border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 sm:p-4">
              <AdmissionsFunnel funnel={businessFunnel} />
            </div>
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
        </div>
        <div className="xl:col-span-4">
          <DashboardSection
            title="Process queue"
            description="Current operational workload by business round — click to open matching applications."
          >
            {processEmpty ? (
              <AdmissionsEmptyState
                title="Process queues are clear"
                description="No applications currently waiting in Pre-Screening through Handover."
                className="py-8"
              />
            ) : (
              <ul className="m-0 grid gap-2 p-0">
                {processQueues.map((item) => (
                  <ProcessQueueRow key={item.label} item={item} />
                ))}
              </ul>
            )}
          </DashboardSection>
        </div>
      </div>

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
