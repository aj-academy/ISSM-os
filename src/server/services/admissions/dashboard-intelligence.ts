import "server-only";

import {
  applicationsHrefForBusinessRound,
  BUSINESS_QUEUE_STAGE_ORDER,
  isBusinessQueuePending,
  type AdmissionsPopulationScope,
} from "@/lib/admissions/business-journey";
import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import {
  buildGrowthTrendSeries,
  buildStageAgingRows,
  computePeriodDelta,
  daysBetweenIso,
  emptyGrowthTrend,
  previousCivilWindow,
  type GrowthTrendPoint,
  type LeadRiskItem,
  type PeriodDelta,
  type StageAgingRow,
} from "@/lib/admissions/dashboard-intelligence";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import { resolveApplicationDateValue } from "@/server/services/admissions/reporting/metrics";
import type { AdmissionApplicationStatus } from "@/types/admissions";

const PAGE_SIZE = 500;
const OPEN_LEAD_STATUSES = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"] as const;

export type DashboardPeriodActivity = {
  dateRangeLabel: string;
  newLeads: number;
  submittedApplications: number;
  confirmedAdmissions: number;
  previous: {
    newLeads: PeriodDelta;
    submittedApplications: PeriodDelta;
    confirmedAdmissions: PeriodDelta;
  };
};

export type DashboardIntelligence = {
  periodActivity: DashboardPeriodActivity;
  growthTrend: {
    granularity: "day" | "week" | "month";
    points: GrowthTrendPoint[];
    dateRangeLabel: string;
  };
  stageAging: {
    rows: StageAgingRow[];
    agingBasis: "application_submission_age";
    note: string;
  };
  leadRisk: LeadRiskItem[];
  communicationHealth: {
    available: boolean;
    emailJobsPending: number;
    emailJobsFailedRecent: number;
    href: string;
  } | null;
};

function civilFromIso(iso: string, timeZone: string): string {
  const civil = utcIsoToCivilDateTime(iso, timeZone).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(civil) ? civil : iso.slice(0, 10);
}

async function loadLeadCreatedAts(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<string[]> {
  const supabase = await createAuthenticatedServerClient();
  try {
    const rows = await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await supabase
          .from("admission_leads")
          .select("id, created_at")
          .eq("institution_id", institutionId)
          .is("deleted_at", null)
          .gte("created_at", fromIso)
          .lte("created_at", toIso)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return { rows: (data ?? []) as Array<{ id: string; created_at: string }> };
      },
      { pageSize: PAGE_SIZE },
    );
    return rows.map((row) => row.created_at).filter(Boolean);
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Dashboard lead trend fetch failed", { code: error.causeError?.code ?? error.code });
      throw new AppError("INTERNAL_ERROR", "Dashboard intelligence could not be loaded.");
    }
    throw error;
  }
}

async function loadApplicationEventAts(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<string[]> {
  const supabase = await createAuthenticatedServerClient();
  try {
    const rows = await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await supabase
          .from("admission_applications")
          .select("id, submitted_at, created_at")
          .eq("institution_id", institutionId)
          .or(
            `and(submitted_at.gte.${fromIso},submitted_at.lte.${toIso}),and(submitted_at.is.null,created_at.gte.${fromIso},created_at.lte.${toIso})`,
          )
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return {
          rows: (data ?? []) as Array<{ id: string; submitted_at: string | null; created_at: string }>,
        };
      },
      { pageSize: PAGE_SIZE },
    );
    return rows
      .map((row) => resolveApplicationDateValue(row))
      .filter((eventAt) => eventAt >= fromIso && eventAt <= toIso);
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Dashboard application trend fetch failed", {
        code: error.causeError?.code ?? error.code,
      });
      throw new AppError("INTERNAL_ERROR", "Dashboard intelligence could not be loaded.");
    }
    throw error;
  }
}

async function loadConfirmationAts(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<string[]> {
  const supabase = await createAuthenticatedServerClient();
  try {
    const rows = await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await supabase
          .from("admission_confirmations")
          .select("id, confirmed_at")
          .eq("institution_id", institutionId)
          .eq("status", "CONFIRMED")
          .gte("confirmed_at", fromIso)
          .lte("confirmed_at", toIso)
          .order("confirmed_at", { ascending: true })
          .order("id", { ascending: true })
          .range(from, to);
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return { rows: (data ?? []) as Array<{ id: string; confirmed_at: string }> };
      },
      { pageSize: PAGE_SIZE },
    );
    return rows.map((row) => row.confirmed_at).filter(Boolean);
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Dashboard confirmation trend fetch failed", {
        code: error.causeError?.code ?? error.code,
      });
      throw new AppError("INTERNAL_ERROR", "Dashboard intelligence could not be loaded.");
    }
    throw error;
  }
}

async function countLeadsInRange(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<number> {
  const supabase = await createAuthenticatedServerClient();
  const { count, error } = await supabase
    .from("admission_leads")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .gte("created_at", fromIso)
    .lte("created_at", toIso);
  if (error) throw new AppError("INTERNAL_ERROR", "Dashboard intelligence could not be loaded.");
  return count ?? 0;
}

async function countConfirmationsInRange(
  institutionId: string,
  fromIso: string,
  toIso: string,
): Promise<number> {
  const supabase = await createAuthenticatedServerClient();
  const { count, error } = await supabase
    .from("admission_confirmations")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("status", "CONFIRMED")
    .gte("confirmed_at", fromIso)
    .lte("confirmed_at", toIso);
  if (error) throw new AppError("INTERNAL_ERROR", "Dashboard intelligence could not be loaded.");
  return count ?? 0;
}

async function loadStageAging(input: {
  institutionId: string;
  scope?: AdmissionsPopulationScope | null;
  nowIso: string;
}): Promise<DashboardIntelligence["stageAging"]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_applications")
    .select("id, status, submitted_at, created_at, admission_program_offering_id")
    .eq("institution_id", input.institutionId)
    .not("status", "in", '("WITHDRAWN","CANCELLED","REJECTED")')
    .order("created_at", { ascending: false })
    .limit(2000);
  if (error) {
    logger.error("Dashboard stage aging fetch failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Dashboard intelligence could not be loaded.");
  }

  const applications = (data ?? []).map((row) => ({
    id: String(row.id),
    status: row.status as AdmissionApplicationStatus,
    offeringId: (row.admission_program_offering_id as string | null) ?? null,
    submittedAt: (row.submitted_at as string | null) ?? null,
    createdAt: String(row.created_at),
  }));

  const snapshots = await loadBusinessJourneySnapshots({
    institutionId: input.institutionId,
    applications: applications.map((app) => ({
      id: app.id,
      status: app.status,
      offeringId: app.offeringId,
    })),
  });

  const agesByStage = new Map<string, number[]>();
  for (const stage of BUSINESS_QUEUE_STAGE_ORDER) agesByStage.set(stage.key, []);

  for (const app of applications) {
    const snapshot = snapshots.get(app.id);
    if (!snapshot) continue;
    for (const stage of BUSINESS_QUEUE_STAGE_ORDER) {
      if (!isBusinessQueuePending(snapshot, stage.roundId)) continue;
      const clock = app.submittedAt ?? app.createdAt;
      agesByStage.get(stage.key)!.push(daysBetweenIso(clock, input.nowIso));
      break;
    }
  }

  return {
    rows: buildStageAgingRows({
      stages: BUSINESS_QUEUE_STAGE_ORDER.map((stage) => ({
        stageKey: stage.key,
        stageLabel: stage.label.replace(/ Pending$/, ""),
        href: applicationsHrefForBusinessRound(stage.roundId, input.scope),
        agesDays: agesByStage.get(stage.key) ?? [],
      })),
    }),
    agingBasis: "application_submission_age",
    note:
      "Aging uses days since application submission (or creation if not submitted) for applicants currently waiting in each process-queue stage. True stage-entry timestamps are not stored yet.",
  };
}

async function loadLeadRisk(input: {
  institutionId: string;
  todayStart: string;
  confirmationPending: number;
}): Promise<LeadRiskItem[]> {
  const supabase = await createAuthenticatedServerClient();
  const threeDaysAgo = new Date(Date.parse(input.todayStart) - 3 * 86_400_000).toISOString();

  const [
    { count: unassigned },
    { count: overdueFollowUps },
    { count: awaitingFirstContact },
  ] = await Promise.all([
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null)
      .in("status", [...OPEN_LEAD_STATUSES])
      .is("assigned_to_user_id", null),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null)
      .in("status", [...OPEN_LEAD_STATUSES])
      .lt("next_follow_up_at", input.todayStart),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null)
      .eq("status", "NEW")
      .lt("created_at", threeDaysAgo),
  ]);

  return [
    {
      key: "unassigned",
      label: "Unassigned open leads",
      count: unassigned ?? 0,
      severity: (unassigned ?? 0) > 0 ? "urgent" : "info",
      hint: "Open leads with no counsellor assignment",
      href: "/admissions/leads?queue=UNASSIGNED",
    },
    {
      key: "overdue_followups",
      label: "Overdue follow-ups",
      count: overdueFollowUps ?? 0,
      severity: (overdueFollowUps ?? 0) > 0 ? "urgent" : "info",
      hint: "next_follow_up_at before today on open leads",
      href: "/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP",
    },
    {
      key: "awaiting_first_contact",
      label: "Leads awaiting first contact",
      count: awaitingFirstContact ?? 0,
      severity: (awaitingFirstContact ?? 0) > 0 ? "warning" : "info",
      hint: "Status NEW and created more than 3 days ago (no invented first-contact timestamp)",
      href: "/admissions/leads?leadStatus=NEW",
    },
    {
      key: "pending_confirmation",
      label: "Urgent pending admission actions",
      count: input.confirmationPending,
      severity: input.confirmationPending > 0 ? "warning" : "info",
      hint: "Applications currently pending in R5 Confirmation (process queue)",
      href: applicationsHrefForBusinessRound("ROUND_5_CONFIRMATION"),
    },
  ];
}

async function loadCommunicationHealth(
  institutionId: string,
): Promise<DashboardIntelligence["communicationHealth"]> {
  const supabase = await createAuthenticatedServerClient();
  const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const [{ count: pending, error: pendingError }, { count: failed, error: failedError }] =
    await Promise.all([
      supabase
        .from("admission_communication_jobs")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("channel", "EMAIL")
        .eq("status", "PENDING"),
      supabase
        .from("admission_communication_jobs")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .eq("channel", "EMAIL")
        .eq("status", "FAILED")
        .gte("created_at", since),
    ]);
  if (pendingError || failedError) return null;
  return {
    available: true,
    emailJobsPending: pending ?? 0,
    emailJobsFailedRecent: failed ?? 0,
    href: "/admissions/automation/operations",
  };
}

/**
 * Period activity, growth trend, stage aging and lead risk for the Command Center.
 * Uses authenticated client + RLS. Does not invent stage-entry timestamps.
 */
export async function loadDashboardIntelligence(input: {
  institutionId: string;
  timeZone: string;
  datePreset?: string;
  customFrom?: string | null;
  customTo?: string | null;
  scope?: AdmissionsPopulationScope | null;
  includeCommunicationHealth?: boolean;
}): Promise<DashboardIntelligence> {
  const range = resolveInstitutionDateRange({
    preset: input.datePreset ?? "LAST_30_DAYS",
    customFrom: input.customFrom,
    customTo: input.customTo,
    timeZone: input.timeZone,
  });
  const todayStart = resolveInstitutionDateRange({
    preset: "TODAY",
    timeZone: input.timeZone,
  }).fromIso!;

  const stageAging = await loadStageAging({
    institutionId: input.institutionId,
    scope: input.scope,
    nowIso: new Date().toISOString(),
  });
  const confirmationPending =
    stageAging.rows.find((row) => row.stageKey === "ROUND_5_CONFIRMATION")?.pending ?? 0;
  const [leadRisk, communicationHealth] = await Promise.all([
    loadLeadRisk({
      institutionId: input.institutionId,
      todayStart,
      confirmationPending,
    }),
    input.includeCommunicationHealth
      ? loadCommunicationHealth(input.institutionId).catch(() => null)
      : Promise.resolve(null),
  ]);

  if (!range.fromIso || !range.toIso) {
    return {
      periodActivity: {
        dateRangeLabel: range.label,
        newLeads: 0,
        submittedApplications: 0,
        confirmedAdmissions: 0,
        previous: {
          newLeads: computePeriodDelta(0, null),
          submittedApplications: computePeriodDelta(0, null),
          confirmedAdmissions: computePeriodDelta(0, null),
        },
      },
      growthTrend: { ...emptyGrowthTrend(), dateRangeLabel: range.label },
      stageAging,
      leadRisk,
      communicationHealth,
    };
  }

  const fromCivil = civilFromIso(range.fromIso, input.timeZone);
  const toCivil = civilFromIso(range.toIso, input.timeZone);
  const prevCivil = previousCivilWindow({ fromCivil, toCivil });
  const prevRange = prevCivil
    ? resolveInstitutionDateRange({
        preset: "CUSTOM",
        customFrom: prevCivil.fromCivil,
        customTo: prevCivil.toCivil,
        timeZone: input.timeZone,
      })
    : null;

  const [leadAts, appAts, confAts, prevLeads, prevApps, prevConfs] = await Promise.all([
    loadLeadCreatedAts(input.institutionId, range.fromIso, range.toIso),
    loadApplicationEventAts(input.institutionId, range.fromIso, range.toIso),
    loadConfirmationAts(input.institutionId, range.fromIso, range.toIso),
    prevRange?.fromIso && prevRange.toIso
      ? countLeadsInRange(input.institutionId, prevRange.fromIso, prevRange.toIso)
      : Promise.resolve(null),
    prevRange?.fromIso && prevRange.toIso
      ? loadApplicationEventAts(input.institutionId, prevRange.fromIso, prevRange.toIso).then(
          (rows) => rows.length,
        )
      : Promise.resolve(null),
    prevRange?.fromIso && prevRange.toIso
      ? countConfirmationsInRange(input.institutionId, prevRange.fromIso, prevRange.toIso)
      : Promise.resolve(null),
  ]);

  const growth = buildGrowthTrendSeries({
    leadCreatedAts: leadAts,
    applicationEventAts: appAts,
    confirmationAts: confAts,
    fromCivil,
    toCivil,
    timeZone: input.timeZone,
  });

  return {
    periodActivity: {
      dateRangeLabel: range.label,
      newLeads: leadAts.length,
      submittedApplications: appAts.length,
      confirmedAdmissions: confAts.length,
      previous: {
        newLeads: computePeriodDelta(leadAts.length, prevLeads),
        submittedApplications: computePeriodDelta(appAts.length, prevApps),
        confirmedAdmissions: computePeriodDelta(confAts.length, prevConfs),
      },
    },
    growthTrend: {
      ...growth,
      dateRangeLabel: range.label,
    },
    stageAging,
    leadRisk,
    communicationHealth,
  };
}
