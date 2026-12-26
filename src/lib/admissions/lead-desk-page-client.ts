import type { AdmissionLeadListItem } from "@/types/admissions";
import {
  LEAD_DESK_DEFAULT_PAGE_SIZE,
  type LeadDeskQueueCounts,
} from "@/lib/admissions/lead-desk-table";
import type { LeadDeskCataloguesPayload } from "@/components/admissions/lead-desk-deferred-sync";
import type { LeadWorkspaceDeskData } from "@/components/admissions/lead-workspace-drawer";

export type LeadDeskPageCursor = { createdAt: string; id: string };

/** Client-facing failure class — never treat NETWORK/INTERNAL as logout. */
export type LeadDeskClientErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "INTERNAL_ERROR"
  | "NETWORK"
  | "ABORTED";

export type LeadDeskPageResult = {
  ok: boolean;
  message?: string;
  code?: LeadDeskClientErrorCode;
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

function emptyPageResult(
  partial: Partial<LeadDeskPageResult> & { ok: boolean },
): LeadDeskPageResult {
  return {
    ok: partial.ok,
    message: partial.message,
    code: partial.code,
    rows: partial.rows ?? [],
    total: partial.total ?? 0,
    totalExact: partial.totalExact,
    page: partial.page ?? 1,
    pageSize: partial.pageSize ?? LEAD_DESK_DEFAULT_PAGE_SIZE,
    nextCursor: partial.nextCursor ?? null,
  };
}

function classifyHttpStatus(status: number): LeadDeskClientErrorCode {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  return "INTERNAL_ERROR";
}

function normalizePayloadCode(
  payloadCode: unknown,
  httpStatus: number,
): LeadDeskClientErrorCode | undefined {
  if (
    payloadCode === "UNAUTHENTICATED" ||
    payloadCode === "FORBIDDEN" ||
    payloadCode === "INTERNAL_ERROR" ||
    payloadCode === "NETWORK" ||
    payloadCode === "ABORTED"
  ) {
    return payloadCode;
  }
  if (!httpStatus || httpStatus < 400) return undefined;
  return classifyHttpStatus(httpStatus);
}

/**
 * Fetch one Lead Desk page via JSON route (AbortSignal-capable).
 * Falls back to server action only for non-auth failures when the route is unavailable.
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

    let payload: Partial<LeadDeskPageResult> = {};
    try {
      payload = (await response.json()) as Partial<LeadDeskPageResult>;
    } catch {
      payload = {};
    }

    const code = normalizePayloadCode(payload.code, response.status);

    if (response.status === 401 || code === "UNAUTHENTICATED") {
      return emptyPageResult({
        ok: false,
        code: "UNAUTHENTICATED",
        message: payload.message ?? "Sign in required.",
      });
    }

    if (!response.ok) {
      return emptyPageResult({
        ok: false,
        code: code ?? classifyHttpStatus(response.status),
        message: payload.message ?? "Lead Desk page request failed.",
      });
    }

    return emptyPageResult({
      ok: Boolean(payload.ok),
      message: payload.message,
      code: payload.ok === false ? code ?? "INTERNAL_ERROR" : undefined,
      rows: Array.isArray(payload.rows) ? payload.rows : [],
      total: typeof payload.total === "number" ? payload.total : 0,
      totalExact: Boolean(payload.totalExact),
      page: typeof payload.page === "number" ? payload.page : 1,
      pageSize:
        typeof payload.pageSize === "number" ? payload.pageSize : LEAD_DESK_DEFAULT_PAGE_SIZE,
      nextCursor: payload.nextCursor ?? null,
    });
  } catch {
    if (signal?.aborted) {
      return emptyPageResult({ ok: false, code: "ABORTED", message: "aborted" });
    }
    // Fallback: server action (no AbortSignal). Never used after an explicit 401.
    try {
      const { fetchLeadDeskPageAction } = await import("@/server/actions/admissions-leads");
      const result = await fetchLeadDeskPageAction(input);
      const last = result.rows[result.rows.length - 1];
      const message = "message" in result ? result.message : undefined;
      const looksUnauth =
        !result.ok &&
        typeof message === "string" &&
        /sign in|session|unauthor/i.test(message);
      return emptyPageResult({
        ok: result.ok,
        message,
        code: !result.ok
          ? looksUnauth
            ? "UNAUTHENTICATED"
            : "INTERNAL_ERROR"
          : undefined,
        rows: result.rows,
        total: result.total,
        totalExact: "totalExact" in result ? Boolean(result.totalExact) : false,
        page: result.page,
        pageSize: result.pageSize,
        nextCursor:
          last?.created_at && last?.id
            ? { createdAt: last.created_at, id: last.id }
            : null,
      });
    } catch {
      return emptyPageResult({
        ok: false,
        code: "NETWORK",
        message: "Lead Desk page request failed.",
      });
    }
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
  code?: LeadDeskClientErrorCode;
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
    let payload: Partial<LeadDeskDrawerResult> = {};
    try {
      payload = (await response.json()) as Partial<LeadDeskDrawerResult>;
    } catch {
      payload = {};
    }
    const code = normalizePayloadCode(payload.code, response.status);
    if (response.status === 401 || code === "UNAUTHENTICATED") {
      return {
        ok: false,
        code: "UNAUTHENTICATED",
        message: payload.message ?? "Sign in required.",
        data: null,
      };
    }
    if (!response.ok && payload?.ok !== false) {
      return {
        ok: false,
        code: code ?? classifyHttpStatus(response.status),
        message: payload?.message ?? "Lead Desk could not be loaded.",
        data: null,
      };
    }
    return {
      ok: Boolean(payload.ok),
      message: payload.message,
      code: payload.ok === false ? code ?? "INTERNAL_ERROR" : undefined,
      data: payload.data ?? null,
    };
  } catch {
    if (signal?.aborted) {
      return { ok: false, code: "ABORTED", message: "aborted", data: null };
    }
    return {
      ok: false,
      code: "NETWORK",
      message: "Lead Desk could not be loaded.",
      data: null,
    };
  }
}

function emptyBootstrapResult(
  partial: Partial<LeadDeskBootstrapResult> & { ok: boolean },
): LeadDeskBootstrapResult {
  return {
    ...emptyPageResult(partial),
    queueCounts: partial.queueCounts ?? null,
    queueCountsUnavailable: partial.queueCountsUnavailable ?? true,
    catalogues: partial.catalogues ?? null,
  };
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
    let payload: Partial<LeadDeskBootstrapResult> = {};
    try {
      payload = (await response.json()) as Partial<LeadDeskBootstrapResult>;
    } catch {
      payload = {};
    }
    const code = normalizePayloadCode(payload.code, response.status);

    if (response.status === 401 || code === "UNAUTHENTICATED") {
      return emptyBootstrapResult({
        ok: false,
        code: "UNAUTHENTICATED",
        message: payload.message ?? "Sign in required.",
      });
    }

    if (!response.ok) {
      return emptyBootstrapResult({
        ok: false,
        code: code ?? classifyHttpStatus(response.status),
        message: payload.message ?? "Lead Desk bootstrap failed.",
      });
    }

    return emptyBootstrapResult({
      ok: Boolean(payload.ok),
      message: payload.message,
      code: payload.ok === false ? code ?? "INTERNAL_ERROR" : undefined,
      rows: Array.isArray(payload.rows) ? payload.rows : [],
      total: typeof payload.total === "number" ? payload.total : 0,
      totalExact: Boolean(payload.totalExact),
      page: typeof payload.page === "number" ? payload.page : 1,
      pageSize:
        typeof payload.pageSize === "number" ? payload.pageSize : LEAD_DESK_DEFAULT_PAGE_SIZE,
      nextCursor: payload.nextCursor ?? null,
      queueCounts: payload.queueCounts ?? null,
      queueCountsUnavailable: Boolean(payload.queueCountsUnavailable),
      catalogues: payload.catalogues ?? null,
    });
  } catch {
    if (signal?.aborted) {
      return emptyBootstrapResult({ ok: false, code: "ABORTED", message: "aborted" });
    }
    // Fallback: list-only via desk-page (no catalogues/KPIs). Never after an explicit 401.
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

/** True when Lead Desk should send the user to sign-in instead of Retry. */
export function isLeadDeskAuthFailure(
  result:
    | Pick<LeadDeskPageResult, "code" | "message">
    | (Pick<LeadDeskPageResult, "code" | "message"> & { ok?: boolean })
    | null
    | undefined,
): boolean {
  if (!result) return false;
  if ("ok" in result && result.ok) return false;
  if (result.code === "UNAUTHENTICATED") return true;
  const message = (result.message ?? "").toLowerCase();
  return message.includes("sign in required") || message.includes("session expired");
}
