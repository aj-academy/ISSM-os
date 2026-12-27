import "server-only";

import { collectBoundedPages, BoundedPageFetchError } from "@/lib/admissions/bounded-page-fetch";
import {
  applicationsHrefForBusinessRound,
  buildBusinessFunnelStages,
  BUSINESS_QUEUE_STAGE_ORDER,
  computeSeatCapacityHealth,
  countBusinessFunnelFromSnapshots,
  countBusinessOverviewFromSnapshots,
  countBusinessQueueFromSnapshots,
  getCurrentBusinessRound,
  isBusinessQueuePending,
  type AdmissionsPopulationScope,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";
import {
  applicationAgeClockAt,
  applicationConfirmationEventAt,
  applicationSubmissionEventAt,
  applyCommandCenterPopulation,
  hasAdvancedCommandCenterFilters,
  isCommandCenterFilterEmpty,
  parseCommandCenterFilters,
  type CommandCenterApplicationRow,
  type CommandCenterFilters,
  type CommandCenterLeadRow,
  type CommandCenterOfferingRef,
} from "@/lib/admissions/command-center-filters";
import {
  buildGrowthTrendSeries,
  buildStageAgingRows,
  computePeriodDelta,
  daysBetweenIso,
} from "@/lib/admissions/dashboard-intelligence";
import {
  ADMISSION_DATE_RANGE_PRESET_LABELS,
  resolveDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import { resolveInstitutionDateRange } from "@/lib/admissions/institution-date-range";
import { utcIsoToCivilDateTime } from "@/lib/placement/institution-datetime";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsReportsViewer } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { isMissingCrmRpcError } from "@/server/services/admissions/crm-events";
import {
  applyApplicationOwnerFilter,
  resolveApplicationListOwnerFilter,
  type ApplicationOwnerScope,
} from "@/server/services/admissions/application-access";
import { loadBusinessJourneySnapshots } from "@/server/services/admissions/business-journey-snapshots";
import {
  getAdmissionsCommandCenterAttentionCounts,
  getAdmissionsCommandCenterMetrics,
  getAdmissionsCommandCenterPrimaryMetrics,
  getAdmissionsCommandCenterSecondaryMetrics,
} from "@/server/services/admissions/command-center";
import type { AdmissionsCommandCenterMetrics } from "@/server/services/admissions/command-center";
import type { DashboardIntelligence } from "@/server/services/admissions/dashboard-intelligence";
import type { AdmissionApplicationStatus } from "@/types/admissions";

const PAGE_SIZE = 500;
const OPEN_LEAD_STATUSES = new Set(["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"]);

function inIsoRange(
  value: string | null,
  range: { fromIso: string | null; toIso: string | null },
): value is string {
  if (value == null) return false;
  if (range.fromIso != null && value < range.fromIso) return false;
  if (range.toIso != null && value > range.toIso) return false;
  return true;
}

/**
 * Intelligence for an advanced-filter population. Uses only the filtered rows so
 * charts cannot drift to institution-wide totals while KPIs are narrowed.
 */
function buildFilteredIntelligence(input: {
  dateRangeLabel: string;
  timeZone: string;
  datePreset: CommandCenterFilters["datePreset"];
  customFrom: string | null;
  customTo: string | null;
  scope: AdmissionsPopulationScope | null;
  leads: CommandCenterLeadRow[];
  applications: CommandCenterApplicationRow[];
  /** Lookup by application id — never index-align against a filtered snapshot array. */
  snapshotById: Map<string, BusinessJourneySnapshot>;
  todayStart: string;
  queues: {
    unassigned: number;
    overdueFollowUps: number;
    newOlderThan3Days: number;
    confirmationPending: number;
  };
}): DashboardIntelligence {
  const range = resolveInstitutionDateRange({
    preset: input.datePreset,
    customFrom: input.customFrom,
    customTo: input.customTo,
    timeZone: input.timeZone,
  });
  const fromCivil =
    range.fromIso != null
      ? utcIsoToCivilDateTime(range.fromIso, input.timeZone).slice(0, 10)
      : null;
  const toCivil =
    range.toIso != null
      ? utcIsoToCivilDateTime(range.toIso, input.timeZone).slice(0, 10)
      : null;

  const leadAts = input.leads
    .map((lead) => lead.createdAt)
    .filter((eventAt) => inIsoRange(eventAt, range));
  const appAts = input.applications
    .map(applicationSubmissionEventAt)
    .filter((eventAt) => inIsoRange(eventAt, range));
  const confAts = input.applications
    .map(applicationConfirmationEventAt)
    .filter((eventAt) => inIsoRange(eventAt, range));

  const growth =
    fromCivil && toCivil
      ? buildGrowthTrendSeries({
          leadCreatedAts: leadAts,
          applicationEventAts: appAts,
          confirmationAts: confAts,
          fromCivil,
          toCivil,
          timeZone: input.timeZone,
        })
      : { granularity: "day" as const, points: [] };

  const nowIso = new Date().toISOString();
  const agesByStage = new Map<string, number[]>();
  for (const stage of BUSINESS_QUEUE_STAGE_ORDER) agesByStage.set(stage.key, []);
  for (const app of input.applications) {
    const snapshot = input.snapshotById.get(app.id);
    if (!snapshot) continue;
    for (const stage of BUSINESS_QUEUE_STAGE_ORDER) {
      if (!isBusinessQueuePending(snapshot, stage.roundId)) continue;
      agesByStage.get(stage.key)!.push(daysBetweenIso(applicationAgeClockAt(app), nowIso));
      break;
    }
  }

  return {
    status: "ok",
    unavailableReason: null,
    periodActivity: {
      dateRangeLabel: input.dateRangeLabel,
      newLeads: leadAts.length,
      submittedApplications: appAts.length,
      confirmedAdmissions: confAts.length,
      previous: {
        newLeads: computePeriodDelta(leadAts.length, null),
        submittedApplications: computePeriodDelta(appAts.length, null),
        confirmedAdmissions: computePeriodDelta(confAts.length, null),
      },
    },
    growthTrend: {
      ...growth,
      dateRangeLabel: `${input.dateRangeLabel} · filtered population`,
      complete: true,
    },
    stageAging: {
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
        "Application age while waiting in the current process-queue stage for the filtered population: days since submitted_at (else created_at). Not stage-entry duration.",
      truncated: false,
      sampledApplicationCount: input.applications.length,
      eligibleApplicationCount: input.applications.length,
    },
    leadRisk: [
      {
        key: "unassigned",
        label: "Unassigned open leads",
        count: input.queues.unassigned,
        severity: input.queues.unassigned > 0 ? "urgent" : "info",
        hint: "Open leads with no counsellor assignment (filtered population)",
        href: "/admissions/leads?queue=UNASSIGNED",
      },
      {
        key: "overdue_followups",
        label: "Overdue follow-ups",
        count: input.queues.overdueFollowUps,
        severity: input.queues.overdueFollowUps > 0 ? "urgent" : "info",
        hint: "next_follow_up_at before today on open leads (filtered population)",
        href: "/admissions/work?bucket=OVERDUE&activityType=FOLLOW_UP",
      },
      {
        key: "awaiting_first_contact",
        label: "NEW leads older than 3 days",
        count: input.queues.newOlderThan3Days,
        severity: input.queues.newOlderThan3Days > 0 ? "warning" : "info",
        hint: "status=NEW and created_at > 3 days ago in filtered population — not proven missed contact",
        href: "/admissions/leads?leadStatus=NEW",
      },
      {
        key: "pending_confirmation",
        label: "Urgent pending admission actions",
        count: input.queues.confirmationPending,
        severity: input.queues.confirmationPending > 0 ? "warning" : "info",
        hint: "Applications currently pending in R5 Confirmation (filtered population)",
        href: applicationsHrefForBusinessRound("ROUND_5_CONFIRMATION", input.scope),
      },
    ],
    communicationHealth: null,
  };
}

function nested<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

type LeadSqlPushdown = {
  programmeIds: string[];
  counsellorIds: string[];
  sources: string[];
  vendorIds: string[];
  leadStatuses: string[];
  unassigned: boolean;
  fromIso: string | null;
  toIso: string | null;
  /** When non-null, only these offerings (cycle filter). Empty array matches nothing. */
  cycleOfferingIds: string[] | null;
  /** Offerings that belong to selected programmes (for OR with programme_id). */
  programmeOfferingIds: string[] | null;
};

function mapCommandCenterLeadRow(row: Record<string, unknown>): CommandCenterLeadRow {
  return {
    id: String(row.id),
    status: String(row.status),
    source: String(row.source ?? ""),
    primarySourceId: (row.primary_source_id as string | null) ?? (row.primarySourceId as string | null) ?? null,
    assignedToUserId:
      (row.assigned_to_user_id as string | null) ?? (row.assignedToUserId as string | null) ?? null,
    programmeId: (row.programme_id as string | null) ?? (row.programmeId as string | null) ?? null,
    offeringId:
      (row.admission_program_offering_id as string | null) ?? (row.offeringId as string | null) ?? null,
    createdAt: String(row.created_at ?? row.createdAt ?? ""),
    convertedApplicationId:
      (row.converted_application_id as string | null) ??
      (row.convertedApplicationId as string | null) ??
      null,
    nextFollowUpAt:
      (row.next_follow_up_at as string | null) ?? (row.nextFollowUpAt as string | null) ?? null,
  };
}

const COMMAND_CENTER_RPC_PAGE_SIZE = 2000;
const COMMAND_CENTER_RPC_MAX_PAGES = 50;

async function loadInstitutionLeadsViaRpc(
  pushdown?: LeadSqlPushdown,
): Promise<CommandCenterLeadRow[] | null> {
  const supabase = await createAuthenticatedServerClient();
  const rows: CommandCenterLeadRow[] = [];
  let afterCreatedAt: string | null = null;
  let afterId: string | null = null;

  for (let page = 0; page < COMMAND_CENTER_RPC_MAX_PAGES; page += 1) {
    const { data, error }: { data: unknown; error: { code?: string; message?: string } | null } =
      await supabase.rpc("command_center_list_filtered_leads", {
      p_from: pushdown?.fromIso ?? null,
      p_to: pushdown?.toIso ?? null,
      p_lead_statuses: pushdown?.leadStatuses.length ? pushdown.leadStatuses : null,
      p_sources: pushdown?.sources.length ? pushdown.sources : null,
      p_vendor_ids: pushdown?.vendorIds.length ? pushdown.vendorIds : null,
      p_counsellor_ids: pushdown?.counsellorIds.length ? pushdown.counsellorIds : null,
      p_unassigned: Boolean(pushdown?.unassigned),
      p_programme_ids: pushdown?.programmeIds.length ? pushdown.programmeIds : null,
      p_programme_offering_ids: pushdown?.programmeOfferingIds?.length
        ? pushdown.programmeOfferingIds
        : null,
      p_cycle_offering_ids: pushdown?.cycleOfferingIds ?? null,
      p_cycle_filter_active: pushdown?.cycleOfferingIds != null,
      p_limit: COMMAND_CENTER_RPC_PAGE_SIZE,
      p_after_created_at: afterCreatedAt,
      p_after_id: afterId,
      });
    if (error) {
      if (page === 0 && isMissingCrmRpcError(error)) return null;
      logger.error("Command Center filtered lead RPC failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
    }
    const payload: unknown = typeof data === "string" ? JSON.parse(data) : data;
    const batch: CommandCenterLeadRow[] = (Array.isArray(payload) ? payload : []).map((row) =>
      mapCommandCenterLeadRow(row as Record<string, unknown>),
    );
    rows.push(...batch);
    if (batch.length < COMMAND_CENTER_RPC_PAGE_SIZE) {
      return rows;
    }
    const last: CommandCenterLeadRow | undefined = batch[batch.length - 1];
    afterCreatedAt = last?.createdAt ?? null;
    afterId = last?.id ?? null;
    if (!afterCreatedAt || !afterId) {
      return rows;
    }
  }

  logger.error("Command Center filtered lead RPC exceeded page budget");
  throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
}

async function loadInstitutionLeads(
  institutionId: string,
  pushdown?: LeadSqlPushdown,
): Promise<CommandCenterLeadRow[]> {
  const rpcRows = await loadInstitutionLeadsViaRpc(pushdown);
  if (rpcRows) return rpcRows;

  const supabase = await createAuthenticatedServerClient();
  const select =
    "id, status, source, primary_source_id, assigned_to_user_id, programme_id, admission_program_offering_id, created_at, converted_application_id, next_follow_up_at";
  try {
    return await collectBoundedPages(
      async (from, to) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
        let query: any = supabase
          .from("admission_leads")
          .select(select)
          .eq("institution_id", institutionId)
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
        if (pushdown?.fromIso) query = query.gte("created_at", pushdown.fromIso);
        if (pushdown?.toIso) query = query.lte("created_at", pushdown.toIso);
        if (pushdown?.leadStatuses.length) query = query.in("status", pushdown.leadStatuses);
        if (pushdown?.sources.length) query = query.in("source", pushdown.sources);
        if (pushdown?.vendorIds.length) {
          query = query.in("primary_source_id", pushdown.vendorIds);
        }
        if (pushdown?.counsellorIds.length || pushdown?.unassigned) {
          const parts: string[] = [];
          if (pushdown.counsellorIds.length) {
            parts.push(`assigned_to_user_id.in.(${pushdown.counsellorIds.join(",")})`);
          }
          if (pushdown.unassigned) parts.push("assigned_to_user_id.is.null");
          if (parts.length) query = query.or(parts.join(","));
        }
        if (pushdown?.programmeIds.length) {
          const offeringIds = pushdown.programmeOfferingIds ?? [];
          if (offeringIds.length > 0) {
            query = query.or(
              `programme_id.in.(${pushdown.programmeIds.join(",")}),admission_program_offering_id.in.(${offeringIds.join(",")})`,
            );
          } else {
            query = query.in("programme_id", pushdown.programmeIds);
          }
        }
        if (pushdown?.cycleOfferingIds) {
          if (pushdown.cycleOfferingIds.length === 0) {
            query = query.eq("id", "00000000-0000-0000-0000-000000000000");
          } else {
            query = query.in("admission_program_offering_id", pushdown.cycleOfferingIds);
          }
        }
        const { data, error } = await query;
        if (error) {
          return { rows: [], error: { code: error.code, message: error.message } };
        }
        return {
          rows: (data ?? []).map((row: Record<string, unknown>) => mapCommandCenterLeadRow(row)),
        };
      },
      { pageSize: PAGE_SIZE },
    );
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Command Center lead filter fetch failed", { code: error.causeError?.code });
      throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
    }
    throw error;
  }
}

async function loadOfferings(institutionId: string): Promise<Map<string, CommandCenterOfferingRef>> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_program_offerings")
    .select(
      "id, programme_id, admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner(admission_cycle_id)",
    )
    .eq("institution_id", institutionId);
  if (error) {
    logger.error("Command Center offering filter fetch failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
  }
  const map = new Map<string, CommandCenterOfferingRef>();
  for (const row of data ?? []) {
    const intake = nested(
      row.admission_intakes as { admission_cycle_id: string } | { admission_cycle_id: string }[] | null,
    );
    map.set(String(row.id), {
      programmeId: (row.programme_id as string | null) ?? null,
      cycleId: intake?.admission_cycle_id ?? null,
    });
  }
  return map;
}

type ApplicationSqlPushdown = {
  programmeIds: string[];
  applicationStatuses: string[];
  fromIso: string | null;
  toIso: string | null;
  cycleIds: string[];
  /**
   * When set, only these application ids are fetched (lead-owned filters).
   * Empty array matches nothing — do not page the full institution.
   */
  applicationIds?: string[] | null;
  /** Canonical application ownership isolation applied directly at the DB query level. */
  ownerScope?: ApplicationOwnerScope | null;
};

type ApplicationFilterRow = CommandCenterApplicationRow & {
  offeringId: string;
  status: AdmissionApplicationStatus;
};

function mapApplicationFilterRow(row: Record<string, unknown>): ApplicationFilterRow {
  const offering = nested(
    row.admission_program_offerings as unknown as
      | {
          programme_id: string | null;
          admission_intakes:
            | { admission_cycle_id: string }
            | { admission_cycle_id: string }[]
            | null;
        }
      | {
          programme_id: string | null;
          admission_intakes:
            | { admission_cycle_id: string }
            | { admission_cycle_id: string }[]
            | null;
        }[]
      | null,
  );
  const intake = nested(offering?.admission_intakes ?? null);
  return {
    id: String(row.id),
    status: row.status as AdmissionApplicationStatus,
    programmeId: offering?.programme_id ?? null,
    cycleId: intake?.admission_cycle_id ?? null,
    createdAt: String(row.created_at),
    submittedAt: (row.submitted_at as string | null) ?? null,
    confirmedAt: null,
    currentRound: null,
    confirmationStatus: null,
    offeringId: String(row.admission_program_offering_id),
  };
}

async function loadApplications(
  institutionId: string,
  pushdown?: ApplicationSqlPushdown,
): Promise<ApplicationFilterRow[]> {
  const supabase = await createAuthenticatedServerClient();
  const select = `
    id,
    status,
    created_at,
    submitted_at,
    admission_program_offering_id,
    admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
      programme_id,
      admission_intakes!admission_program_offerings_admission_intake_id_fkey!inner (
        admission_cycle_id
      )
    )
  `;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  function applySharedFilters(query: any): any {
    let next = applyApplicationOwnerFilter(query, pushdown?.ownerScope);
    if (pushdown?.applicationStatuses.length) {
      next = next.in("status", pushdown.applicationStatuses);
    }
    if (pushdown?.programmeIds.length) {
      next = next.in("admission_program_offerings.programme_id", pushdown.programmeIds);
    }
    if (pushdown?.cycleIds.length) {
      next = next.in(
        "admission_program_offerings.admission_intakes.admission_cycle_id",
        pushdown.cycleIds,
      );
    }
    // Event-date window: submitted_at in range OR (null submitted_at AND created_at in range).
    if (pushdown?.fromIso && pushdown?.toIso) {
      next = next.or(
        `and(submitted_at.gte.${pushdown.fromIso},submitted_at.lte.${pushdown.toIso}),and(submitted_at.is.null,created_at.gte.${pushdown.fromIso},created_at.lte.${pushdown.toIso})`,
      );
    } else if (pushdown?.fromIso) {
      next = next.or(
        `submitted_at.gte.${pushdown.fromIso},and(submitted_at.is.null,created_at.gte.${pushdown.fromIso})`,
      );
    } else if (pushdown?.toIso) {
      next = next.or(
        `submitted_at.lte.${pushdown.toIso},and(submitted_at.is.null,created_at.lte.${pushdown.toIso})`,
      );
    }
    return next;
  }

  // Lead-owned filters: fetch only converted application ids (preserve date/programme ANDs).
  if (pushdown?.applicationIds) {
    if (pushdown.applicationIds.length === 0) return [];
    const uniqueIds = [...new Set(pushdown.applicationIds)];
    const rows: ApplicationFilterRow[] = [];
    try {
      for (let index = 0; index < uniqueIds.length; index += 100) {
        const chunk = uniqueIds.slice(index, index + 100);
        const { data, error } = await applySharedFilters(
          supabase
            .from("admission_applications")
            .select(select)
            .eq("institution_id", institutionId)
            .in("id", chunk),
        );
        if (error) {
          logger.error("Command Center application id-chunk fetch failed", { code: error.code });
          throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
        }
        for (const row of (data ?? []) as Array<Record<string, unknown>>) {
          rows.push(mapApplicationFilterRow(row));
        }
      }
      return rows;
    } catch (error) {
      if (error instanceof AppError) throw error;
      throw error;
    }
  }

  try {
    return await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await applySharedFilters(
          supabase
            .from("admission_applications")
            .select(select)
            .eq("institution_id", institutionId)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        );
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return {
          rows: ((data ?? []) as Array<Record<string, unknown>>).map(mapApplicationFilterRow),
        };
      },
      { pageSize: PAGE_SIZE },
    );
  } catch (error) {
    if (error instanceof BoundedPageFetchError) {
      logger.error("Command Center application filter fetch failed", { code: error.causeError?.code });
      throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
    }
    throw error;
  }
}

type ConfirmationEvent = {
  status: string;
  confirmedAt: string | null;
};

async function loadConfirmationEvents(
  institutionId: string,
  applicationIds?: string[] | null,
): Promise<Map<string, ConfirmationEvent>> {
  const supabase = await createAuthenticatedServerClient();
  const events = new Map<string, ConfirmationEvent>();

  function ingest(
    rows: Array<{
      id: string;
      application_id: string;
      status: string;
      confirmed_at: string | null;
    }>,
  ) {
    for (const row of rows) {
      const applicationId = String(row.application_id);
      if (events.has(applicationId)) continue;
      events.set(applicationId, {
        status: String(row.status),
        confirmedAt: row.confirmed_at ?? null,
      });
    }
  }

  try {
    if (applicationIds) {
      if (applicationIds.length === 0) return events;
      const uniqueIds = [...new Set(applicationIds)];
      for (let index = 0; index < uniqueIds.length; index += 100) {
        const chunk = uniqueIds.slice(index, index + 100);
        const { data, error } = await supabase
          .from("admission_confirmations")
          .select("id, application_id, status, confirmed_at")
          .eq("institution_id", institutionId)
          .in("application_id", chunk)
          .order("confirmed_at", { ascending: false })
          .order("id", { ascending: false });
        if (error) {
          logger.error("Command Center confirmation id-chunk fetch failed", { code: error.code });
          throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
        }
        ingest(
          (data ?? []) as Array<{
            id: string;
            application_id: string;
            status: string;
            confirmed_at: string | null;
          }>,
        );
      }
      return events;
    }

    const rows = await collectBoundedPages(
      async (from, to) => {
        const { data, error } = await supabase
          .from("admission_confirmations")
          .select("id, application_id, status, confirmed_at")
          .eq("institution_id", institutionId)
          .order("confirmed_at", { ascending: false })
          .order("id", { ascending: false })
          .range(from, to);
        if (error) return { rows: [], error: { code: error.code, message: error.message } };
        return {
          rows: (data ?? []) as Array<{
            id: string;
            application_id: string;
            status: string;
            confirmed_at: string | null;
          }>,
        };
      },
      { pageSize: PAGE_SIZE },
    );
    ingest(rows);
    return events;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof BoundedPageFetchError) {
      logger.error("Command Center confirmation event fetch failed", {
        code: error.causeError?.code,
      });
      throw new AppError("INTERNAL_ERROR", "Admissions Dashboard filters could not be loaded.");
    }
    throw error;
  }
}

async function countChunked(
  ids: string[],
  run: (chunk: string[]) => PromiseLike<{ count: number | null; error: { code?: string } | null }>,
): Promise<number> {
  if (ids.length === 0) return 0;
  let total = 0;
  for (let index = 0; index < ids.length; index += 100) {
    const { count, error } = await run(ids.slice(index, index + 100));
    if (error) {
      logger.error("Command Center filtered count failed", { code: error.code });
      continue;
    }
    total += count ?? 0;
  }
  return total;
}

type FilteredPopulation = {
  institutionId: string;
  todayStart: string;
  todayEnd: string;
  population: { leads: CommandCenterLeadRow[]; applications: CommandCenterApplicationRow[] };
  populationSnapshots: BusinessJourneySnapshot[];
  snapshotById: Map<string, BusinessJourneySnapshot>;
  scope: { cycleId?: string; programmeId?: string } | null;
};

/**
 * Institution-scoped population for an active filter.
 * The caller cannot pass another institution id. RLS stays on the authenticated client.
 */
async function selectCommandCenterPopulation(filters: CommandCenterFilters): Promise<FilteredPopulation> {
  const ctx = await requireAdmissionsReportsViewer();
  const institutionId = ctx.session.user.institution_id;
  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const timeZone = await getInstitutionTimezone(institutionId);
  const today = resolveDateRangePreset("TODAY", null, null, new Date(), timeZone);
  const created =
    filters.datePreset === "ALL"
      ? null
      : resolveDateRangePreset(filters.datePreset, filters.from, filters.to, new Date(), timeZone);

  const offeringMap = await loadOfferings(institutionId);
  const cycleOfferingIds =
    filters.cycleIds.length > 0
      ? [...offeringMap.entries()]
          .filter(([, ref]) => ref.cycleId != null && filters.cycleIds.includes(ref.cycleId))
          .map(([id]) => id)
      : null;
  const programmeOfferingIds =
    filters.programmeIds.length > 0
      ? [...offeringMap.entries()]
          .filter(
            ([, ref]) => ref.programmeId != null && filters.programmeIds.includes(ref.programmeId),
          )
          .map(([id]) => id)
      : null;
  const createdRange =
    created?.from && created.to ? { fromIso: created.from, toIso: created.to } : null;

  // Lead-owned filters (source / counsellor / vendor / status / unassigned) must not
  // page the full application table — load leads first, then converted application ids.
  const leadOwned =
    filters.sources.length > 0 ||
    filters.vendorIds.length > 0 ||
    filters.counsellorIds.length > 0 ||
    filters.leadStatuses.length > 0 ||
    filters.unassigned;

  const leadRows = await loadInstitutionLeads(institutionId, {
    programmeIds: filters.programmeIds,
    counsellorIds: filters.counsellorIds,
    sources: filters.sources,
    vendorIds: filters.vendorIds,
    leadStatuses: filters.leadStatuses,
    unassigned: filters.unassigned,
    fromIso: createdRange?.fromIso ?? null,
    toIso: createdRange?.toIso ?? null,
    cycleOfferingIds,
    programmeOfferingIds,
  });

  const convertedApplicationIds = leadOwned
    ? [
        ...new Set(
          leadRows
            .map((lead) => lead.convertedApplicationId)
            .filter((id): id is string => Boolean(id)),
        ),
      ]
    : null;

  const applicationOwnerScope = resolveApplicationListOwnerFilter(ctx);

  const [applicationRows, confirmationEvents] = await Promise.all([
    loadApplications(institutionId, {
      programmeIds: filters.programmeIds,
      applicationStatuses: filters.applicationStatuses,
      fromIso: createdRange?.fromIso ?? null,
      toIso: createdRange?.toIso ?? null,
      cycleIds: filters.cycleIds,
      applicationIds: convertedApplicationIds,
      ownerScope: applicationOwnerScope,
    }),
    loadConfirmationEvents(institutionId, convertedApplicationIds),
  ]);

  const vendorCodes = new Set<string>();
  if (filters.vendorIds.length > 0) {
    const supabase = await createAuthenticatedServerClient();
    const { data } = await supabase
      .from("admission_lead_sources")
      .select("code")
      .eq("institution_id", institutionId)
      .in("id", filters.vendorIds);
    for (const row of data ?? []) {
      if (row.code) vendorCodes.add(String(row.code));
    }
  }
  const columnFiltered = applyCommandCenterPopulation({
    leads: leadRows,
    applications: applicationRows.map((row) => ({ ...row, currentRound: null, confirmationStatus: null })),
    filters: { ...filters, stages: [], outcomes: [] },
    offerings: offeringMap,
    vendorCodes,
    createdRange,
  });

  const snapshots = await loadBusinessJourneySnapshots({
    institutionId,
    applications: columnFiltered.applications.map((app) => {
      const full = applicationRows.find((row) => row.id === app.id);
      return {
        id: app.id,
        status: (full?.status ?? app.status) as AdmissionApplicationStatus,
        offeringId: full?.offeringId ?? null,
      };
    }),
  });

  const withJourney: CommandCenterApplicationRow[] = columnFiltered.applications.map((app) => {
    const snapshot = snapshots.get(app.id);
    const confirmation = confirmationEvents.get(app.id);
    return {
      ...app,
      currentRound: snapshot ? getCurrentBusinessRound(snapshot) : null,
      confirmationStatus: confirmation?.status ?? snapshot?.confirmationStatus ?? null,
      confirmedAt: confirmation?.confirmedAt ?? null,
    };
  });

  const population = applyCommandCenterPopulation({
    leads: columnFiltered.leads,
    applications: withJourney,
    filters,
    offerings: offeringMap,
    vendorCodes,
    createdRange,
  });

  const snapshotById = new Map<string, BusinessJourneySnapshot>();
  const populationSnapshots: BusinessJourneySnapshot[] = [];
  for (const app of population.applications) {
    const snapshot = snapshots.get(app.id);
    if (!snapshot) continue;
    snapshotById.set(app.id, snapshot);
    populationSnapshots.push(snapshot);
  }
  const scope =
    filters.cycleIds.length === 1 || filters.programmeIds.length === 1
      ? {
          cycleId: filters.cycleIds.length === 1 ? filters.cycleIds[0] : undefined,
          programmeId: filters.programmeIds.length === 1 ? filters.programmeIds[0] : undefined,
        }
      : null;
  const todayStart = today.from ?? new Date(0).toISOString();
  const todayEnd = today.to ?? new Date().toISOString();
  return {
    institutionId,
    todayStart,
    todayEnd,
    population,
    populationSnapshots,
    snapshotById,
    scope,
  };
}

export type CommandCenterDrillDown = {
  leadIds: string[];
  applicationIds: string[];
  journey: AdmissionsCommandCenterMetrics["businessJourney"];
};

/**
 * Same population the dashboard counted. Empty id lists mean no matches.
 * Null means no command-center filter is active.
 */
export async function commandCenterDrillDownForParams(
  params: Record<string, string | string[] | undefined>,
): Promise<CommandCenterDrillDown | null> {
  return resolveCommandCenterDrillDown(parseCommandCenterFilters(params));
}

export async function resolveCommandCenterDrillDown(
  filters: CommandCenterFilters,
): Promise<CommandCenterDrillDown | null> {
  // Date-only windows keep destinations on createdPreset / event-date params —
  // do not materialize a full id set (expensive and redundant).
  if (isCommandCenterFilterEmpty(filters) || !hasAdvancedCommandCenterFilters(filters)) {
    return null;
  }
  const selected = await selectCommandCenterPopulation(filters);
  const funnelCounts = countBusinessFunnelFromSnapshots(selected.populationSnapshots);
  const queueCounts = countBusinessQueueFromSnapshots(selected.populationSnapshots);
  const overview = countBusinessOverviewFromSnapshots(selected.populationSnapshots);
  return {
    leadIds: selected.population.leads.map((lead) => lead.id),
    applicationIds: selected.population.applications.map((app) => app.id),
    journey: {
      overview: {
        totalLeads: selected.population.leads.length,
        applications: overview.applications,
        inAdmissionRounds: overview.inAdmissionRounds,
        activeInJourney: overview.activeInJourney,
        readyToConfirm: overview.readyToConfirm,
        confirmed: overview.confirmed,
        conversionPercent: overview.conversionPercent,
      },
      seatHealth: computeSeatCapacityHealth({ capacities: [], confirmed: overview.confirmed }),
      scope: selected.scope ?? {},
      funnel: buildBusinessFunnelStages(funnelCounts, selected.scope),
      processQueue: BUSINESS_QUEUE_STAGE_ORDER.map((stage) => ({
        key: stage.key,
        label: stage.label,
        value: queueCounts[stage.key] ?? 0,
        href: `/admissions/applications?businessRound=${encodeURIComponent(stage.roundId)}`,
      })),
    },
  };
}

/**
 * Date-only (or empty) dashboards use reporting queries: stock KPIs stay
 * institution-wide; period intelligence and performance rankings follow the
 * selected date window. Advanced dimension filters rebuild a narrowed
 * population. RLS stays on the authenticated client.
 */
export async function getCommandCenterMetrics(
  filters: CommandCenterFilters,
  names?: { counsellors?: Map<string, string>; programmes?: Map<string, string> },
): Promise<AdmissionsCommandCenterMetrics> {
  if (!hasAdvancedCommandCenterFilters(filters)) {
    // Full payload when callers need charts in one round-trip (exports / non-streaming).
    return getAdmissionsCommandCenterMetrics(null, {
      datePreset: filters.datePreset,
      from: filters.from,
      to: filters.to,
    });
  }

  return getFilteredCommandCenterMetrics(filters, names);
}

/** Document, task, and callback counts. Streams after primary KPIs on date-only dashboards. */
export async function getCommandCenterAttentionCounts(filters: CommandCenterFilters) {
  return getAdmissionsCommandCenterAttentionCounts({
    datePreset: filters.datePreset,
    from: filters.from,
    to: filters.to,
  });
}

/** Streaming-friendly primary metrics for date-only dashboards. */
export async function getCommandCenterPrimaryMetrics(
  filters: CommandCenterFilters,
): Promise<AdmissionsCommandCenterMetrics> {
  if (hasAdvancedCommandCenterFilters(filters)) {
    return getCommandCenterMetrics(filters);
  }
  return getAdmissionsCommandCenterPrimaryMetrics(null, {
    datePreset: filters.datePreset,
    from: filters.from,
    to: filters.to,
  });
}

/** Secondary charts for date-only dashboards (no-op payload for advanced filters). */
export async function getCommandCenterSecondaryMetrics(
  filters: CommandCenterFilters,
): Promise<Awaited<ReturnType<typeof getAdmissionsCommandCenterSecondaryMetrics>> | null> {
  if (hasAdvancedCommandCenterFilters(filters)) return null;
  return getAdmissionsCommandCenterSecondaryMetrics(null, {
    datePreset: filters.datePreset,
    from: filters.from,
    to: filters.to,
  });
}

async function getFilteredCommandCenterMetrics(
  filters: CommandCenterFilters,
  names?: { counsellors?: Map<string, string>; programmes?: Map<string, string> },
): Promise<AdmissionsCommandCenterMetrics> {
  const {
    institutionId,
    todayStart,
    todayEnd,
    population,
    populationSnapshots,
    snapshotById,
    scope,
  } = await selectCommandCenterPopulation(filters);
  const funnelCounts = countBusinessFunnelFromSnapshots(populationSnapshots);
  const queueCounts = countBusinessQueueFromSnapshots(populationSnapshots);
  const overview = countBusinessOverviewFromSnapshots(populationSnapshots);

  const leadIds = population.leads.map((lead) => lead.id);
  const applicationIds = population.applications.map((app) => app.id);
  const openLeads = population.leads.filter((lead) => OPEN_LEAD_STATUSES.has(lead.status));
  const supabase = await createAuthenticatedServerClient();
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const [
    pendingDocuments,
    upcomingInterviews,
    openTasks,
    tasksDueToday,
    callbacksDue,
    recentConfirmations,
  ] = await Promise.all([
    countChunked(applicationIds, (chunk) =>
      supabase
        .from("admission_application_documents")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("application_id", chunk)
        .eq("is_current", true)
        .in("document_status", ["UPLOADED", "UNDER_REVIEW"]),
    ),
    countChunked(applicationIds, (chunk) =>
      supabase
        .from("admission_interviews")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("application_id", chunk)
        .in("status", ["SCHEDULED", "IN_PROGRESS"])
        .gte("scheduled_at", todayStart),
    ),
    countChunked(leadIds, (chunk) =>
      supabase
        .from("admission_crm_tasks")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("lead_id", chunk)
        .in("status", ["OPEN", "IN_PROGRESS"]),
    ),
    countChunked(leadIds, (chunk) =>
      supabase
        .from("admission_crm_tasks")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("lead_id", chunk)
        .in("status", ["OPEN", "IN_PROGRESS"])
        .gte("due_at", todayStart)
        .lte("due_at", todayEnd),
    ),
    countChunked(leadIds, (chunk) =>
      supabase
        .from("admission_lead_followups")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("lead_id", chunk)
        .eq("status", "OPEN")
        .eq("follow_up_type", "CALL")
        .gte("due_at", todayStart)
        .lte("due_at", todayEnd),
    ),
    countChunked(applicationIds, (chunk) =>
      supabase
        .from("admission_confirmations")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", institutionId)
        .in("application_id", chunk)
        .eq("status", "CONFIRMED")
        .gte("confirmed_at", weekAgo),
    ),
  ]);

  const confirmedIds = new Set(
    population.applications
      .filter((app) => app.confirmationStatus === "CONFIRMED")
      .map((app) => app.id),
  );
  const programmeNames = new Map(names?.programmes ?? []);
  const counsellorNames = new Map(names?.counsellors ?? []);
  const programmeIds = [
    ...new Set(population.leads.map((lead) => lead.programmeId).filter((id): id is string => Boolean(id))),
  ].filter((id) => !programmeNames.has(id));
  if (programmeIds.length > 0) {
    const { data } = await supabase
      .from("programmes")
      .select("id, name")
      .eq("institution_id", institutionId)
      .in("id", programmeIds.slice(0, 200));
    for (const row of data ?? []) programmeNames.set(String(row.id), String(row.name));
  }
  const counsellorIds = [
    ...new Set(
      population.leads.map((lead) => lead.assignedToUserId).filter((id): id is string => Boolean(id)),
    ),
  ].filter((id) => !counsellorNames.has(id));
  if (counsellorIds.length > 0) {
    const { data } = await supabase
      .from("admissions_staff_memberships")
      .select("user_id, users!admissions_staff_memberships_user_id_fkey(full_name)")
      .eq("institution_id", institutionId)
      .in("user_id", counsellorIds.slice(0, 200));
    for (const row of data ?? []) {
      const user = Array.isArray(row.users) ? row.users[0] : row.users;
      counsellorNames.set(String(row.user_id), user?.full_name ?? "Team member");
    }
  }

  const completedFollowUpsByLead = new Map<string, number>();
  for (let offset = 0; offset < leadIds.length; offset += 100) {
    const chunk = leadIds.slice(offset, offset + 100);
    const { data, error } = await supabase
      .from("admission_lead_followups")
      .select("lead_id")
      .eq("institution_id", institutionId)
      .eq("status", "COMPLETED")
      .in("lead_id", chunk);
    if (error) throw new AppError("INTERNAL_ERROR", "Team performance could not be loaded.");
    for (const row of data ?? []) {
      const leadId = String(row.lead_id);
      completedFollowUpsByLead.set(leadId, (completedFollowUpsByLead.get(leadId) ?? 0) + 1);
    }
  }

  const bySource = new Map<string, { leads: number; confirmed: number }>();
  const byProgramme = new Map<string, { name: string; leads: number; confirmed: number }>();
  const byCounsellor = new Map<string, { name: string; assigned: number; followUps: number; overdue: number; apps: number; confirmed: number }>();

  for (const lead of population.leads) {
    const source = bySource.get(lead.source) ?? { leads: 0, confirmed: 0 };
    source.leads += 1;
    if (lead.convertedApplicationId && confirmedIds.has(lead.convertedApplicationId)) source.confirmed += 1;
    bySource.set(lead.source, source);

    if (lead.programmeId) {
      const programme = byProgramme.get(lead.programmeId) ?? {
        name: programmeNames.get(lead.programmeId) ?? "Programme",
        leads: 0,
        confirmed: 0,
      };
      programme.leads += 1;
      if (lead.convertedApplicationId && confirmedIds.has(lead.convertedApplicationId)) programme.confirmed += 1;
      byProgramme.set(lead.programmeId, programme);
    }

    if (lead.assignedToUserId) {
      const counsellor = byCounsellor.get(lead.assignedToUserId) ?? {
        name: counsellorNames.get(lead.assignedToUserId) ?? "Team member",
        assigned: 0,
        followUps: 0,
        overdue: 0,
        apps: 0,
        confirmed: 0,
      };
      counsellor.assigned += 1;
      counsellor.followUps += completedFollowUpsByLead.get(lead.id) ?? 0;
      if (lead.nextFollowUpAt && lead.nextFollowUpAt < todayStart && OPEN_LEAD_STATUSES.has(lead.status)) {
        counsellor.overdue += 1;
      }
      if (lead.convertedApplicationId) counsellor.apps += 1;
      if (lead.convertedApplicationId && confirmedIds.has(lead.convertedApplicationId)) counsellor.confirmed += 1;
      byCounsellor.set(lead.assignedToUserId, counsellor);
    }
  }

  const dateRangeLabel =
    filters.datePreset === "CUSTOM" && (filters.from || filters.to)
      ? `${filters.from ?? "…"} – ${filters.to ?? "…"}`
      : ADMISSION_DATE_RANGE_PRESET_LABELS[filters.datePreset];

  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const timeZone = (await getInstitutionTimezone(institutionId)) || "UTC";
  // Filtered dashboards must not mix institution-wide intelligence with a narrowed population.
  const intelligence = buildFilteredIntelligence({
    dateRangeLabel,
    timeZone,
    datePreset: filters.datePreset,
    customFrom: filters.from,
    customTo: filters.to,
    scope,
    leads: population.leads,
    applications: population.applications,
    snapshotById,
    todayStart,
    queues: {
      unassigned: openLeads.filter((lead) => lead.assignedToUserId == null).length,
      overdueFollowUps: openLeads.filter(
        (lead) => lead.nextFollowUpAt != null && lead.nextFollowUpAt < todayStart,
      ).length,
      newOlderThan3Days: openLeads.filter((lead) => {
        if (lead.status !== "NEW") return false;
        return Date.parse(lead.createdAt) < Date.parse(todayStart) - 3 * 86_400_000;
      }).length,
      confirmationPending: queueCounts.ROUND_5_CONFIRMATION ?? 0,
    },
  });

  const selected = populationSnapshots.filter((snapshot) => snapshot.selectionDecision === "SELECTED").length;
  const offersIssued = populationSnapshots.filter((snapshot) => snapshot.offerStatus === "ISSUED").length;
  const pendingEligibility = populationSnapshots.filter((snapshot) =>
    ["PENDING", "IN_REVIEW", "PENDING_INFORMATION"].includes(snapshot.eligibilityStatus ?? ""),
  ).length;
  const pendingHandovers = populationSnapshots.filter((snapshot) =>
    ["PENDING", "NEEDS_RETRY", "NEEDS_REVIEW", "FAILED"].includes(snapshot.handoverStatus ?? ""),
  ).length;

  return {
    kpis: {
      totalLeads: population.leads.length,
      newLeads: population.leads.filter((lead) => lead.status === "NEW").length,
      applications: overview.applications,
      selected,
      offersIssued,
      confirmedAdmissions: overview.confirmed,
      pendingDocuments,
      pendingEligibility,
      upcomingInterviews,
      pendingHandovers,
    },
    queues: {
      followUpsToday: openLeads.filter(
        (lead) => lead.nextFollowUpAt != null && lead.nextFollowUpAt >= todayStart && lead.nextFollowUpAt <= todayEnd,
      ).length,
      overdueFollowUps: openLeads.filter(
        (lead) => lead.nextFollowUpAt != null && lead.nextFollowUpAt < todayStart,
      ).length,
      unassignedLeads: openLeads.filter((lead) => lead.assignedToUserId == null).length,
      upcomingInterviews,
      pendingOffers: populationSnapshots.filter((snapshot) =>
        snapshot.offerStatus === "DRAFT" || snapshot.offerStatus === "ISSUED",
      ).length,
      recentConfirmations,
      openTasks,
      tasksDueToday,
      callbacksDue,
    },
    funnel: [],
    businessJourney: {
      overview: {
        totalLeads: population.leads.length,
        applications: overview.applications,
        inAdmissionRounds: overview.inAdmissionRounds,
        activeInJourney: overview.activeInJourney,
        readyToConfirm: overview.readyToConfirm,
        confirmed: overview.confirmed,
        conversionPercent: overview.conversionPercent,
      },
      seatHealth: computeSeatCapacityHealth({ capacities: [], confirmed: overview.confirmed }),
      scope: scope ?? {},
      funnel: buildBusinessFunnelStages(funnelCounts, scope),
      processQueue: BUSINESS_QUEUE_STAGE_ORDER.map((stage) => ({
        key: stage.key,
        label: stage.label,
        value: queueCounts[stage.key] ?? 0,
        href: `/admissions/applications?businessRound=${encodeURIComponent(stage.roundId)}`,
      })),
    },
    performance: {
      dateRangeLabel,
      topSources: [...bySource.entries()]
        .sort((a, b) => b[1].leads - a[1].leads)
        .slice(0, 5)
        .map(([source, row]) => ({
          source,
          leads: row.leads,
          confirmedAdmissions: row.confirmed,
        })),
      topProgrammes: [...byProgramme.entries()]
        .sort((a, b) => b[1].leads - a[1].leads)
        .slice(0, 5)
        .map(([programmeId, row]) => ({
          programmeId,
          programme: row.name,
          leads: row.leads,
          confirmed: row.confirmed,
          conversionRate: row.leads > 0 ? Math.round((row.confirmed / row.leads) * 1000) / 10 : 0,
        })),
      topCounsellors: [...byCounsellor.entries()]
        .sort((a, b) => b[1].assigned - a[1].assigned)
        .slice(0, 8)
        .map(([userId, row]) => ({
          counsellorUserId: userId,
          counsellor: row.name,
          assignedLeads: row.assigned,
          followUpsCompleted: row.followUps,
          overdueFollowUps: row.overdue,
          applications: row.apps,
          confirmedAdmissions: row.confirmed,
          conversionRate: row.assigned > 0 ? Math.round((row.confirmed / row.assigned) * 1000) / 10 : 0,
        })),
    },
    intelligence,
  };
}
