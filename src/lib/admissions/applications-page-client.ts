import type { AdmissionApplicationListItem } from "@/types/admissions";

export type ApplicationsPageClientErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "INTERNAL_ERROR"
  | "NETWORK"
  | "ABORTED";

export type ApplicationsPageResult = {
  ok: boolean;
  message?: string;
  code?: ApplicationsPageClientErrorCode;
  rows: AdmissionApplicationListItem[];
  total: number;
  page: number;
  pageSize: number;
};

function emptyResult(
  partial: Partial<ApplicationsPageResult> & { ok: boolean },
): ApplicationsPageResult {
  return {
    ok: partial.ok,
    message: partial.message,
    code: partial.code,
    rows: partial.rows ?? [],
    total: partial.total ?? 0,
    page: partial.page ?? 1,
    pageSize: partial.pageSize ?? 25,
  };
}

function classifyHttpStatus(status: number): ApplicationsPageClientErrorCode {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  return "INTERNAL_ERROR";
}

/**
 * Fetch one Applications list page via JSON route (AbortSignal-capable).
 * Used for page / pageSize / search flips without full RSC remount.
 */
export async function fetchApplicationsPageClient(
  input: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<ApplicationsPageResult> {
  try {
    const response = await fetch("/api/admissions/applications/desk-page", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(input),
      signal,
      credentials: "same-origin",
      cache: "no-store",
    });

    let payload: Partial<ApplicationsPageResult> = {};
    try {
      payload = (await response.json()) as Partial<ApplicationsPageResult>;
    } catch {
      payload = {};
    }

    if (response.status === 401 || payload.code === "UNAUTHENTICATED") {
      return emptyResult({
        ok: false,
        code: "UNAUTHENTICATED",
        message: payload.message ?? "Sign in required.",
      });
    }

    if (!response.ok) {
      return emptyResult({
        ok: false,
        code: classifyHttpStatus(response.status),
        message: payload.message ?? "Applications page request failed.",
      });
    }

    return emptyResult({
      ok: true,
      rows: Array.isArray(payload.rows) ? payload.rows : [],
      total: typeof payload.total === "number" ? payload.total : 0,
      page: typeof payload.page === "number" ? payload.page : 1,
      pageSize: typeof payload.pageSize === "number" ? payload.pageSize : 25,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
      return emptyResult({ ok: false, code: "ABORTED", message: "aborted" });
    }
    return emptyResult({
      ok: false,
      code: "NETWORK",
      message: "Network error while loading applications.",
    });
  }
}
