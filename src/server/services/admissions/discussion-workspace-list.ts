import "server-only";

import { chunkIds } from "@/lib/admissions/application-search";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import { admissionsListOffset } from "@/lib/validation/admissions";
import type { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  loadBusinessJourneySnapshots,
  type BusinessJourneySnapshotApplication,
} from "@/server/services/admissions/business-journey-snapshots";
import type { AdmissionApplicationStatus } from "@/types/admissions";

export const DISCUSSION_WORKSPACE_SCAN_BATCH_SIZE = 250;
/** Soft cap for AWAITING journey stub scans before hydrate (counselling / fee desks). */
export const DISCUSSION_WORKSPACE_SCAN_MAX_ROWS = 400;
export const DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE = 1000;
export const DISCUSSION_WORKSPACE_IN_CHUNK = 150;

export const COUNSELLOR_DISCUSSION_WORKSPACE_SELECT =
  "id, application_id, status, scheduled_at, discussed_at, next_action_notes, updated_at, created_at";
export const FEE_DISCUSSION_WORKSPACE_SELECT =
  "id, application_id, status, scheduled_at, discussed_at, updated_at, created_at";

export function discussionWorkspaceDiscussionSelect(
  table: "admission_counsellor_discussions" | "admission_fee_discussions",
): string {
  return table === "admission_fee_discussions"
    ? FEE_DISCUSSION_WORKSPACE_SELECT
    : COUNSELLOR_DISCUSSION_WORKSPACE_SELECT;
}

/** Lightweight application row for journey scan (no applicant/programme hydrate). */
export const DISCUSSION_WORKSPACE_STUB_SELECT = `
  id, application_number, status, awarding_university_id, admission_program_offering_id,
  updated_at, created_at, applicant_id,
  admission_program_offerings!admission_applications_admission_program_offering_id_fkey!inner (
    id, programme_id, admission_intake_id
  )
`;

type SupabaseClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

export type DiscussionWorkspaceApplicationFilters = {
  programmeId?: string;
  intakeId?: string;
  /** Raw filter value (`NONE` = unset university). */
  awardingUniversityId?: string;
  universityUnset: string;
  applicationIds?: string[] | null;
};

function oneJoin<T>(value: T | T[] | null | undefined): T | null {
  if (value == null) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

interface DiscussionPostgrestFilterChain {
  eq(column: string, value: unknown): this;
  is(column: string, value: null | boolean): this;
  in(column: string, values: readonly unknown[]): this;
  gte(column: string, value: unknown): this;
  lte(column: string, value: unknown): this;
  order(column: string, options?: { ascending?: boolean; nullsFirst?: boolean }): this;
}

export function applyDiscussionWorkspaceApplicationFilters<
  T extends DiscussionPostgrestFilterChain,
>(
  request: T,
  filters: DiscussionWorkspaceApplicationFilters,
  nestedPrefix = "",
): T {
  const prefix = nestedPrefix ? `${nestedPrefix}.` : "";
  if (filters.programmeId) {
    request = request.eq(
      `${prefix}admission_program_offerings.programme_id`,
      filters.programmeId,
    );
  }
  if (filters.intakeId) {
    request = request.eq(
      `${prefix}admission_program_offerings.admission_intake_id`,
      filters.intakeId,
    );
  }
  if (filters.awardingUniversityId === filters.universityUnset) {
    request = request.is(`${prefix}awarding_university_id`, null);
  } else if (filters.awardingUniversityId) {
    request = request.eq(`${prefix}awarding_university_id`, filters.awardingUniversityId);
  }
  const applicationIds = filters.applicationIds;
  if (applicationIds) {
    if (applicationIds.length === 0) {
      return request.in(`${prefix}id`, ["00000000-0000-0000-0000-000000000000"]);
    }
    request = request.in(`${prefix}id`, applicationIds);
  }
  return request;
}

/**
 * Resolve institution-scoped application IDs for discussion workspace search.
 */
export async function resolveDiscussionWorkspaceSearchApplicationIds(
  supabase: SupabaseClient,
  institutionId: string,
  rawSearch: string,
): Promise<string[]> {
  const term = sanitizeSearchTerm(rawSearch);
  if (!term) return [];

  const applicantFilters = postgrestIlikeOr(
    ["first_name", "middle_name", "last_name", "email", "mobile"],
    term,
  );
  const applicationNumberFilter = postgrestIlikeOr(["application_number"], term);
  if (!applicantFilters && !applicationNumberFilter) return [];

  const applicantIds: string[] = [];
  if (applicantFilters) {
    for (let from = 0; ; from += DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("admission_applicants")
        .select("id")
        .eq("institution_id", institutionId)
        .or(applicantFilters)
        .order("id", { ascending: true })
        .range(from, from + DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE - 1);
      if (error) {
        logger.error("Discussion workspace applicant search failed", {
          code: error.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      const page = data ?? [];
      for (const row of page) applicantIds.push(String(row.id));
      if (page.length < DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE) break;
    }
  }

  const applicationIds = new Set<string>();

  if (applicationNumberFilter) {
    for (let from = 0; ; from += DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("admission_applications")
        .select("id")
        .eq("institution_id", institutionId)
        .or(applicationNumberFilter)
        .order("id", { ascending: true })
        .range(from, from + DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE - 1);
      if (error) {
        logger.error("Discussion workspace application-number search failed", {
          code: error.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      const page = data ?? [];
      for (const row of page) applicationIds.add(String(row.id));
      if (page.length < DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE) break;
    }
  }

  for (const applicantChunk of chunkIds(applicantIds, DISCUSSION_WORKSPACE_IN_CHUNK)) {
    for (let from = 0; ; from += DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE) {
      const { data, error } = await supabase
        .from("admission_applications")
        .select("id")
        .eq("institution_id", institutionId)
        .in("applicant_id", applicantChunk)
        .order("id", { ascending: true })
        .range(from, from + DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE - 1);
      if (error) {
        logger.error("Discussion workspace applicant-linked application search failed", {
          code: error.code ?? "UNKNOWN",
        });
        throw new AppError("INTERNAL_ERROR");
      }
      const page = data ?? [];
      for (const row of page) applicationIds.add(String(row.id));
      if (page.length < DISCUSSION_WORKSPACE_SEARCH_PAGE_SIZE) break;
    }
  }

  return [...applicationIds];
}

export type PersistedDiscussionStatus = "SCHEDULED" | "COMPLETED" | "CANCELLED";

type DiscussionCounts = Record<PersistedDiscussionStatus, number>;

async function headDiscussionStatusCount(
  supabase: SupabaseClient,
  institutionId: string,
  table: "admission_counsellor_discussions" | "admission_fee_discussions",
  status: PersistedDiscussionStatus,
  applicationFilters: DiscussionWorkspaceApplicationFilters,
  counsellorApplicationIds: string[] | null,
): Promise<number> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  let request: any = supabase
    .from(table)
    .select("id, admission_applications!inner(id)", { count: "estimated", head: true })
    .eq("institution_id", institutionId)
    .eq("status", status);
  request = applyDiscussionWorkspaceApplicationFilters(
    request,
    applicationFilters,
    "admission_applications",
  );
  if (counsellorApplicationIds) {
    if (counsellorApplicationIds.length === 0) return 0;
    request = request.in("application_id", counsellorApplicationIds);
  }
  const { count, error } = await request;
  if (error) {
    logger.error("Discussion workspace tab count failed", {
      code: error.code ?? "UNKNOWN",
      status,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return count ?? 0;
}

export async function fetchPersistedDiscussionTabCounts(
  supabase: SupabaseClient,
  institutionId: string,
  table: "admission_counsellor_discussions" | "admission_fee_discussions",
  applicationFilters: DiscussionWorkspaceApplicationFilters,
  counsellorApplicationIds: string[] | null,
): Promise<DiscussionCounts> {
  const [scheduled, completed, cancelled] = await Promise.all([
    headDiscussionStatusCount(
      supabase,
      institutionId,
      table,
      "SCHEDULED",
      applicationFilters,
      counsellorApplicationIds,
    ),
    headDiscussionStatusCount(
      supabase,
      institutionId,
      table,
      "COMPLETED",
      applicationFilters,
      counsellorApplicationIds,
    ),
    headDiscussionStatusCount(
      supabase,
      institutionId,
      table,
      "CANCELLED",
      applicationFilters,
      counsellorApplicationIds,
    ),
  ]);
  return { SCHEDULED: scheduled, COMPLETED: completed, CANCELLED: cancelled };
}

export async function resolveCounsellorApplicationIds(
  supabase: SupabaseClient,
  institutionId: string,
  counsellorId: string,
): Promise<string[]> {
  const { data, error } = await supabase
    .from("admission_leads")
    .select("converted_application_id")
    .eq("institution_id", institutionId)
    .eq("assigned_to_user_id", counsellorId)
    .not("converted_application_id", "is", null)
    .limit(5000);
  if (error) {
    logger.error("Discussion workspace counsellor scope failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? [])
    .map((row) => row.converted_application_id as string | null)
    .filter((id): id is string => Boolean(id));
}

function applyDiscussionDateFilters<T extends DiscussionPostgrestFilterChain>(
  request: T,
  status: PersistedDiscussionStatus,
  scheduledFrom: string,
  scheduledTo: string,
  completedFrom: string,
  completedTo: string,
): T {
  if (scheduledFrom && (status === "SCHEDULED" || status === "CANCELLED")) {
    request = request.gte("scheduled_at", scheduledFrom);
  }
  if (scheduledTo && (status === "SCHEDULED" || status === "CANCELLED")) {
    request = request.lte("scheduled_at", scheduledTo);
  }
  if (completedFrom && (status === "COMPLETED" || status === "CANCELLED")) {
    request = request.gte("discussed_at", completedFrom);
  }
  if (completedTo && (status === "COMPLETED" || status === "CANCELLED")) {
    request = request.lte("discussed_at", completedTo);
  }
  return request;
}

function orderDiscussionPersistedRows<T extends DiscussionPostgrestFilterChain>(
  request: T,
  status: PersistedDiscussionStatus,
): T {
  if (status === "SCHEDULED") {
    return request
      .order("scheduled_at", { ascending: true, nullsFirst: false })
      .order("application_id", { ascending: true });
  }
  if (status === "COMPLETED") {
    return request
      .order("discussed_at", { ascending: false, nullsFirst: false })
      .order("application_id", { ascending: true });
  }
  return request
    .order("updated_at", { ascending: false, nullsFirst: false })
    .order("application_id", { ascending: true });
}

export type DiscussionWorkspacePersistedPageInput = {
  supabase: SupabaseClient;
  institutionId: string;
  table: "admission_counsellor_discussions" | "admission_fee_discussions";
  discussionListSelect: string;
  status: PersistedDiscussionStatus;
  page: number;
  pageSize: number;
  applicationFilters: DiscussionWorkspaceApplicationFilters;
  counsellorId?: string;
  scheduledFrom: string;
  scheduledTo: string;
  completedFrom: string;
  completedTo: string;
};

export async function listDiscussionWorkspacePersistedPage(
  input: DiscussionWorkspacePersistedPageInput,
): Promise<{
  discussionRows: Record<string, unknown>[];
  applicationRows: Record<string, unknown>[];
  total: number;
}> {
  const from = admissionsListOffset({ page: input.page, pageSize: input.pageSize });
  const counsellorApplicationIds = input.counsellorId
    ? await resolveCounsellorApplicationIds(
        input.supabase,
        input.institutionId,
        input.counsellorId,
      )
    : null;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  const buildFiltered = (forCount: boolean): any => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
    let request: any = input.supabase
      .from(input.table)
      .select(
        forCount
          ? "id, admission_applications!inner(id)"
          : input.discussionListSelect,
        forCount ? { count: "exact", head: true } : undefined,
      )
      .eq("institution_id", input.institutionId)
      .eq("status", input.status);
    request = applyDiscussionWorkspaceApplicationFilters(
      request,
      input.applicationFilters,
      "admission_applications",
    );
    if (counsellorApplicationIds) {
      if (counsellorApplicationIds.length === 0) {
        return forCount ? request.in("application_id", ["00000000-0000-0000-0000-000000000000"]) : request;
      }
      request = request.in("application_id", counsellorApplicationIds);
    }
    request = applyDiscussionDateFilters(
      request,
      input.status,
      input.scheduledFrom,
      input.scheduledTo,
      input.completedFrom,
      input.completedTo,
    );
  if (!forCount) {
    request = orderDiscussionPersistedRows(request, input.status).range(
      from,
      from + input.pageSize - 1,
    );
  }
  return request;
  };

  const [countResult, dataResult] = await Promise.all([
    buildFiltered(true),
    buildFiltered(false),
  ]);

  if (countResult.error || dataResult.error) {
    logger.error("Discussion workspace persisted page failed", {
      code: (countResult.error ?? dataResult.error)?.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const rawRows = (dataResult.data ?? []) as Record<string, unknown>[];
  const applicationRows: Record<string, unknown>[] = [];
  const discussionRows: Record<string, unknown>[] = [];

  for (const row of rawRows) {
    discussionRows.push(row);
    const application = oneJoin(
      row.admission_applications as Record<string, unknown> | Record<string, unknown>[] | null,
    );
    if (application) applicationRows.push(application);
  }

  return {
    discussionRows,
    applicationRows,
    total: countResult.count ?? 0,
  };
}

export type DiscussionWorkspaceScanInput<TQueueStatus extends string, TItem> = {
  supabase: SupabaseClient;
  institutionId: string;
  applicationListSelect: string;
  discussionTable: "admission_counsellor_discussions" | "admission_fee_discussions";
  applicationFilters: DiscussionWorkspaceApplicationFilters;
  status: TQueueStatus;
  page: number;
  pageSize: number;
  counsellorId?: string;
  scheduledFrom: string;
  scheduledTo: string;
  completedFrom: string;
  completedTo: string;
  classifyQueueStatus: (
    snapshot: import("@/lib/admissions/business-journey").BusinessJourneySnapshot,
    discussionStatus: string | null,
  ) => TQueueStatus | null;
  buildListItem: (input: {
    applicationRow: Record<string, unknown>;
    discussion: Record<string, unknown> | null;
    snapshot: import("@/lib/admissions/business-journey").BusinessJourneySnapshot;
    counsellor: { id: string | null; name: string | null };
  }) => TItem | null;
  sortRows: (rows: TItem[], status: TQueueStatus) => TItem[];
  countsSeed: Record<TQueueStatus, number>;
  inDateRange: (value: string | null, from: string, to: string) => boolean;
  pickDiscussionStatus: (discussion: Record<string, unknown> | null) => string | null;
  passesExtraFilters: (input: {
    item: TItem;
    discussion: Record<string, unknown> | null;
    counsellorId: string | undefined;
    scheduledFrom: string;
    scheduledTo: string;
    completedFrom: string;
    completedTo: string;
  }) => boolean;
};

async function loadSubmittedApplicationStubs(
  supabase: SupabaseClient,
  institutionId: string,
  applicationFilters: DiscussionWorkspaceApplicationFilters,
): Promise<Record<string, unknown>[]> {
  // Manual paging keeps a partial sample when the safety cap is hit (unlike
  // collectBoundedPages, which throws and would discard the sample).
  const stubs: Record<string, unknown>[] = [];
  const maxPages = Math.ceil(
    DISCUSSION_WORKSPACE_SCAN_MAX_ROWS / DISCUSSION_WORKSPACE_SCAN_BATCH_SIZE,
  );

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const rangeFrom = pageIndex * DISCUSSION_WORKSPACE_SCAN_BATCH_SIZE;
    const rangeTo = rangeFrom + DISCUSSION_WORKSPACE_SCAN_BATCH_SIZE - 1;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
    let request: any = supabase
      .from("admission_applications")
      .select(DISCUSSION_WORKSPACE_STUB_SELECT)
      .eq("institution_id", institutionId)
      .eq("status", "SUBMITTED")
      .order("updated_at", { ascending: false })
      .order("id", { ascending: false });
    request = applyDiscussionWorkspaceApplicationFilters(request, applicationFilters);
    const { data, error } = await request.range(rangeFrom, rangeTo);
    if (error) {
      logger.error("Discussion workspace stub collect failed", {
        code: error.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }
    const page = (data ?? []) as Record<string, unknown>[];
    stubs.push(...page);
    if (stubs.length >= DISCUSSION_WORKSPACE_SCAN_MAX_ROWS) {
      stubs.length = DISCUSSION_WORKSPACE_SCAN_MAX_ROWS;
      logger.warn("Discussion workspace stub collect capped", {
        maxRows: DISCUSSION_WORKSPACE_SCAN_MAX_ROWS,
      });
      break;
    }
    if (page.length < DISCUSSION_WORKSPACE_SCAN_BATCH_SIZE) break;
  }

  return stubs;
}

async function hydrateDiscussionApplications(
  supabase: SupabaseClient,
  institutionId: string,
  applicationListSelect: string,
  applicationIds: string[],
): Promise<Map<string, Record<string, unknown>>> {
  const map = new Map<string, Record<string, unknown>>();
  if (applicationIds.length === 0) return map;
  for (const idsChunk of chunkIds(applicationIds, DISCUSSION_WORKSPACE_IN_CHUNK)) {
    const { data, error } = await supabase
      .from("admission_applications")
      .select(applicationListSelect)
      .eq("institution_id", institutionId)
      .in("id", idsChunk);
    if (error) {
      logger.error("Discussion workspace application hydrate failed", {
        code: error.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of data ?? []) {
      map.set(String((row as unknown as Record<string, unknown>).id), row as unknown as Record<string, unknown>);
    }
  }
  return map;
}

export async function scanDiscussionWorkspaceQueue<TQueueStatus extends string, TItem>(
  input: DiscussionWorkspaceScanInput<TQueueStatus, TItem>,
): Promise<{
  rows: TItem[];
  total: number;
  counts: Record<TQueueStatus, number>;
}> {
  const from = admissionsListOffset({ page: input.page, pageSize: input.pageSize });
  const stubRows = await loadSubmittedApplicationStubs(
    input.supabase,
    input.institutionId,
    input.applicationFilters,
  );

  const counts = { ...input.countsSeed };
  const classifiedForStatus: TItem[] = [];

  for (const stubChunk of chunkIds(
    stubRows.map((row) => String(row.id)),
    DISCUSSION_WORKSPACE_IN_CHUNK,
  )) {
    const appsInChunk = stubRows.filter((row) => stubChunk.includes(String(row.id)));
    const applicationIds = appsInChunk.map((row) => String(row.id));

    const snapshotApps: BusinessJourneySnapshotApplication[] = appsInChunk.map((row) => ({
      id: String(row.id),
      status: row.status as AdmissionApplicationStatus,
      offeringId: (row.admission_program_offering_id as string | null) ?? null,
    }));

    const [snapshots, discussionsResult, leadsResult] = await Promise.all([
      loadBusinessJourneySnapshots({
        institutionId: input.institutionId,
        applications: snapshotApps,
      }),
      input.supabase
        .from(input.discussionTable)
        .select(discussionWorkspaceDiscussionSelect(input.discussionTable))
        .eq("institution_id", input.institutionId)
        .in("application_id", applicationIds),
      input.supabase
        .from("admission_leads")
        .select(
          "converted_application_id, assigned_to_user_id, users!admission_leads_assigned_to_user_id_fkey ( full_name )",
        )
        .eq("institution_id", input.institutionId)
        .in("converted_application_id", applicationIds),
    ]);

    if (discussionsResult.error || leadsResult.error) {
      logger.error("Discussion workspace scan batch failed", {
        code: (discussionsResult.error ?? leadsResult.error)?.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }

    const discussionByApp = new Map<string, Record<string, unknown>>();
    for (const row of (discussionsResult.data ?? []) as unknown as Array<Record<string, unknown>>) {
      discussionByApp.set(String(row.application_id), row);
    }

    const counsellorByApp = new Map<string, { id: string | null; name: string | null }>();
    for (const row of leadsResult.data ?? []) {
      const appId = row.converted_application_id as string | null;
      if (!appId) continue;
      const user = oneJoin(
        row.users as { full_name: string } | { full_name: string }[] | null,
      );
      counsellorByApp.set(appId, {
        id: (row.assigned_to_user_id as string | null) ?? null,
        name: user?.full_name ?? null,
      });
    }

    for (const applicationRow of appsInChunk) {
      const applicationId = String(applicationRow.id);
      const snapshot = snapshots.get(applicationId);
      if (!snapshot) continue;

      const discussion = discussionByApp.get(applicationId) ?? null;
      const discussionStatus = input.pickDiscussionStatus(discussion);
      const queueStatus = input.classifyQueueStatus(snapshot, discussionStatus);
      if (!queueStatus) continue;

      const counsellor = counsellorByApp.get(applicationId) ?? { id: null, name: null };
      if (input.counsellorId && counsellor.id !== input.counsellorId) {
        continue;
      }

      const scheduledAt = (discussion?.scheduled_at as string | null) ?? null;
      const completedAt = (discussion?.discussed_at as string | null) ?? null;
      if (
        (input.scheduledFrom || input.scheduledTo) &&
        !input.inDateRange(scheduledAt, input.scheduledFrom, input.scheduledTo)
      ) {
        continue;
      }
      if (
        (input.completedFrom || input.completedTo) &&
        !input.inDateRange(completedAt, input.completedFrom, input.completedTo)
      ) {
        continue;
      }

      const item = input.buildListItem({
        applicationRow,
        discussion,
        snapshot,
        counsellor,
      });
      if (!item) continue;
      if (
        !input.passesExtraFilters({
          item,
          discussion,
          counsellorId: input.counsellorId,
          scheduledFrom: input.scheduledFrom,
          scheduledTo: input.scheduledTo,
          completedFrom: input.completedFrom,
          completedTo: input.completedTo,
        })
      ) {
        continue;
      }

      counts[queueStatus] += 1;
      if (queueStatus === input.status) {
        classifiedForStatus.push(item);
      }
    }
  }

  const sorted = input.sortRows(classifiedForStatus, input.status);
  const pageSlice = sorted.slice(from, from + input.pageSize);

  // Rebuild page rows from hydrated applications + preserved discussion/counsellor/snapshot.
  const pageHits = pageSlice
    .map((sortItem) => {
      const applicationId = (sortItem as { application_id: string }).application_id;
      return { applicationId, sortItem };
    })
    .filter((entry) => Boolean(entry.applicationId));

  const pageIds = pageHits.map((entry) => entry.applicationId);

  const [hydrated, snapshots, discussionsResult, leadsByApp] = await Promise.all([
    hydrateDiscussionApplications(
      input.supabase,
      input.institutionId,
      input.applicationListSelect,
      pageIds,
    ),
    loadBusinessJourneySnapshots({
      institutionId: input.institutionId,
      applications: pageIds.map((id) => {
        const stub = stubRows.find((row) => String(row.id) === id);
        return {
          id,
          status: (stub?.status as AdmissionApplicationStatus) ?? "SUBMITTED",
          offeringId: (stub?.admission_program_offering_id as string | null) ?? null,
        };
      }),
    }),
    pageIds.length > 0
      ? input.supabase
          .from(input.discussionTable)
          .select(discussionWorkspaceDiscussionSelect(input.discussionTable))
          .eq("institution_id", input.institutionId)
          .in("application_id", pageIds)
      : Promise.resolve({ data: [], error: null }),
    loadLeadsForApplicationIds(input.supabase, input.institutionId, pageIds),
  ]);

  if (discussionsResult.error) {
    logger.error("Discussion workspace page discussions failed", {
      code: discussionsResult.error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const discussionByAppPage = new Map<string, Record<string, unknown>>();
  for (const row of (discussionsResult.data ?? []) as unknown as Array<Record<string, unknown>>) {
    discussionByAppPage.set(String(row.application_id), row);
  }

  const rows: TItem[] = [];
  for (const { applicationId, sortItem } of pageHits) {
    const applicationRow = hydrated.get(applicationId);
    if (!applicationRow) {
      rows.push(sortItem);
      continue;
    }
    const discussion = discussionByAppPage.get(applicationId) ?? null;
    const snapshot = snapshots.get(applicationId);
    if (!snapshot) {
      rows.push(sortItem);
      continue;
    }
    const counsellor = leadsByApp.get(applicationId) ?? { id: null, name: null };
    const item = input.buildListItem({ applicationRow, discussion, snapshot, counsellor });
    rows.push(item ?? sortItem);
  }

  return {
    rows,
    total: sorted.length,
    counts,
  };
}

export async function scanDiscussionWorkspaceCounts<TQueueStatus extends string>(
  input: Omit<
    DiscussionWorkspaceScanInput<TQueueStatus, unknown>,
  "buildListItem" | "sortRows" | "passesExtraFilters"
  > & {
    passesExtraFilters?: DiscussionWorkspaceScanInput<TQueueStatus, unknown>["passesExtraFilters"];
  },
): Promise<Record<TQueueStatus, number>> {
  const stubRows = await loadSubmittedApplicationStubs(
    input.supabase,
    input.institutionId,
    input.applicationFilters,
  );
  const counts = { ...input.countsSeed };
  const passesExtra =
    input.passesExtraFilters ??
    (() => {
      return true;
    });

  for (const stubChunk of chunkIds(
    stubRows.map((row) => String(row.id)),
    DISCUSSION_WORKSPACE_IN_CHUNK,
  )) {
    const appsInChunk = stubRows.filter((row) => stubChunk.includes(String(row.id)));
    const applicationIds = appsInChunk.map((row) => String(row.id));
    const snapshotApps: BusinessJourneySnapshotApplication[] = appsInChunk.map((row) => ({
      id: String(row.id),
      status: row.status as AdmissionApplicationStatus,
      offeringId: (row.admission_program_offering_id as string | null) ?? null,
    }));

    const [snapshots, discussionsResult, leadsResult] = await Promise.all([
      loadBusinessJourneySnapshots({
        institutionId: input.institutionId,
        applications: snapshotApps,
      }),
      input.supabase
        .from(input.discussionTable)
        .select("id, application_id, status, scheduled_at, discussed_at, updated_at, created_at")
        .eq("institution_id", input.institutionId)
        .in("application_id", applicationIds),
      input.supabase
        .from("admission_leads")
        .select("converted_application_id, assigned_to_user_id")
        .eq("institution_id", input.institutionId)
        .in("converted_application_id", applicationIds),
    ]);

    if (discussionsResult.error || leadsResult.error) {
      logger.error("Discussion workspace count scan batch failed", {
        code: (discussionsResult.error ?? leadsResult.error)?.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }

    const discussionByApp = new Map<string, Record<string, unknown>>();
    for (const row of (discussionsResult.data ?? []) as unknown as Array<Record<string, unknown>>) {
      discussionByApp.set(String(row.application_id), row);
    }

    const counsellorByApp = new Map<string, { id: string | null; name: string | null }>();
    for (const row of leadsResult.data ?? []) {
      const appId = row.converted_application_id as string | null;
      if (!appId) continue;
      counsellorByApp.set(appId, {
        id: (row.assigned_to_user_id as string | null) ?? null,
        name: null,
      });
    }

    for (const applicationRow of appsInChunk) {
      const applicationId = String(applicationRow.id);
      const snapshot = snapshots.get(applicationId);
      if (!snapshot) continue;

      const discussion = discussionByApp.get(applicationId) ?? null;
      const discussionStatus = input.pickDiscussionStatus(discussion);
      const queueStatus = input.classifyQueueStatus(snapshot, discussionStatus);
      if (!queueStatus) continue;

      const counsellor = counsellorByApp.get(applicationId) ?? { id: null, name: null };
      if (input.counsellorId && counsellor.id !== input.counsellorId) {
        continue;
      }

      const scheduledAt = (discussion?.scheduled_at as string | null) ?? null;
      const completedAt = (discussion?.discussed_at as string | null) ?? null;
      if (
        (input.scheduledFrom || input.scheduledTo) &&
        !input.inDateRange(scheduledAt, input.scheduledFrom, input.scheduledTo)
      ) {
        continue;
      }
      if (
        (input.completedFrom || input.completedTo) &&
        !input.inDateRange(completedAt, input.completedFrom, input.completedTo)
      ) {
        continue;
      }

      if (
        !passesExtra({
          item: { application_id: applicationId } as unknown,
          discussion,
          counsellorId: input.counsellorId,
          scheduledFrom: input.scheduledFrom,
          scheduledTo: input.scheduledTo,
          completedFrom: input.completedFrom,
          completedTo: input.completedTo,
        })
      ) {
        continue;
      }

      counts[queueStatus] += 1;
    }
  }

  return counts;
}

export async function loadLeadsForApplicationIds(
  supabase: SupabaseClient,
  institutionId: string,
  applicationIds: string[],
): Promise<Map<string, { id: string | null; name: string | null }>> {
  const map = new Map<string, { id: string | null; name: string | null }>();
  if (applicationIds.length === 0) return map;

  for (const chunk of chunkIds(applicationIds, DISCUSSION_WORKSPACE_IN_CHUNK)) {
    const { data, error } = await supabase
      .from("admission_leads")
      .select(
        "converted_application_id, assigned_to_user_id, users!admission_leads_assigned_to_user_id_fkey ( full_name )",
      )
      .eq("institution_id", institutionId)
      .in("converted_application_id", chunk);
    if (error) {
      logger.error("Discussion workspace leads batch failed", {
        code: error.code ?? "UNKNOWN",
      });
      throw new AppError("INTERNAL_ERROR");
    }
    for (const row of data ?? []) {
      const appId = row.converted_application_id as string | null;
      if (!appId) continue;
      const user = oneJoin(
        row.users as { full_name: string } | { full_name: string }[] | null,
      );
      map.set(appId, {
        id: (row.assigned_to_user_id as string | null) ?? null,
        name: user?.full_name ?? null,
      });
    }
  }
  return map;
}