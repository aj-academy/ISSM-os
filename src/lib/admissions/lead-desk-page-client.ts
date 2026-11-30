import type { AdmissionLeadListItem } from "@/types/admissions";
import {
  LEAD_DESK_DEFAULT_PAGE_SIZE,
  type LeadDeskQueueCounts,
} from "@/lib/admissions/lead-desk-table";
import type { LeadDeskCataloguesPayload } from "@/components/admissions/lead-desk-deferred-sync";
import type { LeadWorkspaceDeskData } from "@/components/admissions/lead-workspace-drawer";

export type LeadDeskPageCursor = { createdAt: string; id: string };

export type LeadDeskPageResult = {
  ok: boolean;
  message?: string;
  rows: AdmissionLeadListItem[];
  total: number;
  /** Exact filtered COUNT from service-role list (authoritative footer total). */
  totalExact?: boolean;
  page: number;
  pageSize: number;
  nextCursor: LeadDeskPageCursor | null;
};

export type LeadDeskBootstrapResult = LeadDeskPageResult & {
  queueCounts: LeadDeskQueueCounts | null;
  queueCountsUnavailable: boolean;
  catalogues: LeadDeskCataloguesPayload | null;
};

/**
 * Fetch one Lead Desk page via JSON route (AbortSignal-capable).
 * Falls back to server action if the route is unavailable.
 */
export async function fetchLeadDeskPageClient(
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<LeadDeskPageResult> {
  try {
    const response = await fetch("/api/admissions/leads/desk-page", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      signal,
      credentials: "same-origin",
      cache: "no-store",
    });
    const payload = (await response.json()) as LeadDeskPageResult;
    if (!response.ok && payload?.ok !== false) {
      return {
        ok: false,
        message: payload?.message ?? "Lead Desk page request failed.",
        rows: [],
        total: 0,
        page: 1,
        pageSize: LEAD_DESK_DEFAULT_PAGE_SIZE,
        nextCursor: null,
      };
    }
    return {
      ok: Boolean(payload.ok),
      message: payload.message,
      rows: Array.isArray(payload.rows) ? payload.rows : [],
      total: typeof payload.total === "number" ? payload.total : 0,
      totalExact: Boolean(payload.totalExact),
      page: typeof payload.page === "number" ? payload.page : 1,
      pageSize: typeof payload.pageSize === "number" ? payload.pageSize : LEAD_DESK_DEFAULT_PAGE_SIZE,
      nextCursor: payload.nextCursor ?? null,
    };
  } catch {
    if (signal?.aborted) {
      return {
        ok: false,
        message: "aborted",
        rows: [],
        total: 0,
        page: 1,
        pageSize: LEAD_DESK_DEFAULT_PAGE_SIZE,
        nextCursor: null,
      };
    }
    // Fallback: server action (no AbortSignal).
    const { fetchLeadDeskPageAction } = await import(
      "@/server/actions/admissions-leads"
    );
    const result = await fetchLeadDeskPageAction(input);
    const last = result.rows[result.rows.length - 1];
    return {
      ok: result.ok,
      message: "message" in result ? result.message : undefined,
      rows: result.rows,
      total: result.total,
      totalExact: "totalExact" in result ? Boolean(result.totalExact) : false,
      page: result.page,
      pageSize: result.pageSize,
      nextCursor:
        last?.created_at && last?.id
          ? { createdAt: last.created_at, id: last.id }
          : null,
    };
  }
}

export function leadDeskCursorFromRows(
  rows: AdmissionLeadListItem[],
): LeadDeskPageCursor | null {
  const last = rows[rows.length - 1];
  if (!last?.created_at || !last?.id) return null;
  return { createdAt: last.created_at, id: last.id };
}

export type LeadDeskDrawerResult = {
  ok: boolean;
  message?: string;
  data: LeadWorkspaceDeskData | null;
};

/** Lead workspace drawer payload without remounting Lead Desk RSC. */
export async function fetchLeadDeskDrawerClient(
  leadId: string,
  signal?: AbortSignal,
  options?: { includeLifecycle?: boolean },
): Promise<LeadDeskDrawerResult> {
  try {
    const params = new URLSearchParams({ leadId });
    if (options?.includeLifecycle) params.set("includeLifecycle", "1");
    const response = await fetch(`/api/admissions/leads/desk?${params.toString()}`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
      credentials: "same-origin",
      cache: "no-store",
    });
    const payload = (await response.json()) as LeadDeskDrawerResult;
    if (!response.ok && payload?.ok !== false) {
      return {
        ok: false,
        message: payload?.message ?? "Lead desk request failed.",
        data: null,
      };
    }
    return {
      ok: Boolean(payload.ok),
      message: payload.message,
      data: payload.data ?? null,
    };
  } catch {
    if (signal?.aborted) {
      return { ok: false, message: "aborted", data: null };
    }
    return { ok: false, message: "Lead desk request failed.", data: null };
  }
}

/**
 * Post-shell bootstrap: first page + exact total + queue KPIs + catalogues.
 * Used so `/admissions/leads` RSC document does not stay open streaming Suspense.
 */
export async function fetchLeadDeskBootstrapClient(
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<LeadDeskBootstrapResult> {
  try {
    const response = await fetch("/api/admissions/leads/desk-bootstrap", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      signal,
      credentials: "same-origin",
      cache: "no-store",
    });
    const payload = (await response.json()) as LeadDeskBootstrapResult;
    if (!response.ok && payload?.ok !== false) {
      return {
        ok: false,
        message: payload?.message ?? "Lead Desk bootstrap failed.",
        rows: [],
        total: 0,
        page: 1,
        pageSize: LEAD_DESK_DEFAULT_PAGE_SIZE,
        nextCursor: null,
        queueCounts: null,
        queueCountsUnavailable: true,
        catalogues: null,
      };
    }
    return {
      ok: Boolean(payload.ok),
      message: payload.message,
      rows: Array.isArray(payload.rows) ? payload.rows : [],
      total: typeof payload.total === "number" ? payload.total : 0,
      totalExact: Boolean(payload.totalExact),
      page: typeof payload.page === "number" ? payload.page : 1,
      pageSize: typeof payload.pageSize === "number" ? payload.pageSize : LEAD_DESK_DEFAULT_PAGE_SIZE,
      nextCursor: payload.nextCursor ?? null,
      queueCounts: payload.queueCounts ?? null,
      queueCountsUnavailable: Boolean(payload.queueCountsUnavailable),
      catalogues: payload.catalogues ?? null,
    };
  } catch {
    if (signal?.aborted) {
      return {
        ok: false,
        message: "aborted",
        rows: [],
        total: 0,
        page: 1,
        pageSize: LEAD_DESK_DEFAULT_PAGE_SIZE,
        nextCursor: null,
        queueCounts: null,
        queueCountsUnavailable: true,
        catalogues: null,
      };
    }
    // Fallback: list-only via desk-page (no catalogues/KPIs).
    const page = await fetchLeadDeskPageClient(
      { ...input, skipAttribution: true, skipCount: false },
      signal,
    );
    return {
      ...page,
      queueCounts: null,
      queueCountsUnavailable: true,
      catalogues: null,
    };
  }
}
