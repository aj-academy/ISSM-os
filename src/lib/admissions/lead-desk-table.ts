import type { IssmDataTableSortState } from "@/lib/datatable/initialize-datatable";

/** Lead Desk DataTable page sizes (Lead Desk only). */
export const LEAD_DESK_PAGE_SIZES = [10, 20, 50, 100, 200] as const;
export type LeadDeskPageSize = (typeof LEAD_DESK_PAGE_SIZES)[number];
/** First open loads 50 rows. 100 and 200 stay in the page-size control. */
export const LEAD_DESK_DEFAULT_PAGE_SIZE: LeadDeskPageSize = 50;

/** Sortable column keys exposed in the Lead Desk table. */
export const LEAD_DESK_SORT_KEYS = [
  "lead_number",
  "name",
  "mobile",
  "programme",
  "source",
  "added_by",
  "assigned",
  "status",
  "journey",
  "follow_up",
  "updated_at",
  "created_at",
] as const;

export type LeadDeskSortKey = (typeof LEAD_DESK_SORT_KEYS)[number];

const SORT_KEY_SET = new Set<string>(LEAD_DESK_SORT_KEYS);

/** Map UI sort keys → admission_leads columns for PostgREST .order(). */
export const LEAD_DESK_SORT_COLUMN: Record<LeadDeskSortKey, string> = {
  lead_number: "lead_number",
  name: "first_name",
  mobile: "mobile",
  programme: "programme_id",
  source: "source",
  added_by: "created_by",
  assigned: "assigned_to_user_id",
  status: "status",
  journey: "converted_application_id",
  follow_up: "next_follow_up_at",
  updated_at: "updated_at",
  created_at: "created_at",
};

export function normalizeLeadDeskPageSize(value: unknown): LeadDeskPageSize {
  const n = typeof value === "number" ? value : Number(value);
  if ((LEAD_DESK_PAGE_SIZES as readonly number[]).includes(n)) {
    return n as LeadDeskPageSize;
  }
  return LEAD_DESK_DEFAULT_PAGE_SIZE;
}

/** Encode sort for URL: `updated_at` or `-updated_at`. */
export function encodeLeadDeskSortParam(sort: IssmDataTableSortState): string | null {
  if (!sort?.key || !SORT_KEY_SET.has(sort.key)) return null;
  return sort.direction === "desc" ? `-${sort.key}` : sort.key;
}

/** Parse URL sort param into IssmDataTable sort state. */
export function parseLeadDeskSortParam(raw: unknown): IssmDataTableSortState {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const desc = trimmed.startsWith("-");
  const key = desc ? trimmed.slice(1) : trimmed;
  if (!SORT_KEY_SET.has(key)) return null;
  return { key, direction: desc ? "desc" : "asc" };
}

export type LeadDeskQueueCountKey =
  | "ALL"
  | "MY"
  | "UNASSIGNED"
  | "ASSIGNED"
  | "NEEDS_FOLLOW_UP"
  | "OVERDUE"
  | "QUALIFIED"
  | "CONVERTED";

export type LeadDeskQueueCounts = Record<LeadDeskQueueCountKey, number>;

/**
 * Filters beyond the active queue (search, status, programme, date ranges, …).
 * Queue alone must NOT force the list into the page-size heuristic total.
 */
export function leadDeskHasExtraFilters(filters: {
  search?: string | null;
  status?: string | null;
  source?: string | null;
  closingSource?: string | null;
  assignedToUserId?: string | null;
  programmeId?: string | null;
  followUpDue?: string | null;
  journey?: string | null;
  campaign?: string | null;
  createdPreset?: string | null;
  createdFrom?: string | null;
  createdTo?: string | null;
  activityPreset?: string | null;
  activityFrom?: string | null;
  activityTo?: string | null;
  followUpPreset?: string | null;
  followUpFrom?: string | null;
  followUpTo?: string | null;
  createdByUserId?: string | null;
  vendor?: string | null;
  creationMethod?: string | null;
  importPreset?: string | null;
  importFrom?: string | null;
  importTo?: string | null;
  ids?: string | null;
}): boolean {
  return Boolean(
    (filters.search ?? "").trim() ||
      (filters.status && filters.status !== "ALL") ||
      (filters.source && filters.source !== "ALL") ||
      (filters.closingSource && filters.closingSource !== "ALL") ||
      filters.assignedToUserId ||
      filters.programmeId ||
      (filters.followUpDue && filters.followUpDue !== "ALL") ||
      (filters.journey && filters.journey !== "ALL") ||
      filters.campaign ||
      (filters.createdPreset && filters.createdPreset !== "ALL") ||
      filters.createdFrom ||
      filters.createdTo ||
      (filters.activityPreset && filters.activityPreset !== "ALL") ||
      filters.activityFrom ||
      filters.activityTo ||
      (filters.followUpPreset && filters.followUpPreset !== "ALL") ||
      filters.followUpFrom ||
      filters.followUpTo ||
      filters.createdByUserId ||
      (filters.vendor && filters.vendor !== "ALL") ||
      (filters.creationMethod && filters.creationMethod !== "ALL") ||
      (filters.importPreset && filters.importPreset !== "ALL") ||
      filters.importFrom ||
      filters.importTo ||
      (filters.ids ?? "").trim(),
  );
}

/**
 * DataTable footer / pagination total.
 * Prefer exact listTotal from the desk page API when present (service-role COUNT).
 * Else prefer queue-card KPI totals for queue-only views.
 * Last resort: has-more page heuristic (never show a fake "of pageSize+1" when
 * an authoritative total is available).
 */
export function resolveLeadDeskListTotal(input: {
  listTotal: number;
  /** When true, listTotal is an exact filtered COUNT — always trust it for footer/pages. */
  listTotalExact?: boolean;
  queue?: string | null;
  queueCounts?: Partial<LeadDeskQueueCounts> | null;
  queueCountsUnavailable?: boolean;
  hasExtraFilters: boolean;
  pageRowCount: number;
  page: number;
  pageSize: number;
}): number {
  const listTotal = Math.max(0, Math.floor(input.listTotal) || 0);
  const page = Math.max(1, Math.floor(input.page) || 1);
  const pageSize = Math.max(1, Math.floor(input.pageSize) || LEAD_DESK_DEFAULT_PAGE_SIZE);
  const from = (page - 1) * pageSize;
  const pageFull = input.pageRowCount >= pageSize;

  // Keep "Next" reachable when the window is full (has-more heuristic).
  const heuristicFloor = pageFull ? from + pageSize + 1 : from + Math.max(0, input.pageRowCount);

  if (input.listTotalExact) {
    return listTotal;
  }

  if (
    !input.hasExtraFilters &&
    !input.queueCountsUnavailable &&
    input.queueCounts
  ) {
    const queueRaw = (input.queue ?? "ALL").trim() || "ALL";
    if (queueRaw !== "HISTORY") {
      const key = (
        [
          "ALL",
          "MY",
          "UNASSIGNED",
          "ASSIGNED",
          "NEEDS_FOLLOW_UP",
          "OVERDUE",
          "QUALIFIED",
          "CONVERTED",
        ] as const
      ).includes(queueRaw as LeadDeskQueueCountKey)
        ? (queueRaw as LeadDeskQueueCountKey)
        : "ALL";
      const fromQueue = Number(input.queueCounts[key] ?? 0);
      if (Number.isFinite(fromQueue) && fromQueue >= 0) {
        // Trust streamed/indexed KPI totals. Do not mix in the page heuristic
        // (e.g. page 6 → "of 1201") when cards already know ~5001.
        return Math.max(listTotal, fromQueue);
      }
    }
  }

  return Math.max(listTotal, heuristicFloor);
}
