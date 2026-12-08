import type { ApplicationDetailTabId } from "@/lib/admissions/application-tab-ids";

export type ApplicationTabClientErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INTERNAL_ERROR"
  | "NETWORK"
  | "ABORTED";

export type ApplicationTabResult = {
  ok: boolean;
  message?: string;
  code?: ApplicationTabClientErrorCode;
  tab: ApplicationDetailTabId;
  payload: Record<string, unknown> | null;
};

function emptyResult(
  partial: Partial<ApplicationTabResult> & { ok: boolean; tab: ApplicationDetailTabId },
): ApplicationTabResult {
  return {
    ok: partial.ok,
    message: partial.message,
    code: partial.code,
    tab: partial.tab,
    payload: partial.payload ?? null,
  };
}

function classifyHttpStatus(status: number): ApplicationTabClientErrorCode {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  return "INTERNAL_ERROR";
}

/**
 * Fetch one application detail tab payload (AbortSignal-capable).
 * Used so tab switches do not remount the force-dynamic RSC page.
 */
export async function fetchApplicationTabClient(
  applicationId: string,
  tab: ApplicationDetailTabId,
  signal?: AbortSignal,
): Promise<ApplicationTabResult> {
  try {
    const response = await fetch(
      `/api/admissions/applications/${encodeURIComponent(applicationId)}/tab`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ tab }),
        signal,
        credentials: "same-origin",
        cache: "no-store",
      },
    );

    let payload: Partial<ApplicationTabResult> & { data?: Record<string, unknown> } = {};
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      payload = {};
    }

    if (response.status === 401 || payload.code === "UNAUTHENTICATED") {
      return emptyResult({
        ok: false,
        tab,
        code: "UNAUTHENTICATED",
        message: payload.message ?? "Sign in required.",
      });
    }

    if (!response.ok) {
      return emptyResult({
        ok: false,
        tab,
        code: classifyHttpStatus(response.status),
        message: payload.message ?? "Application tab request failed.",
      });
    }

    return emptyResult({
      ok: true,
      tab,
      payload: (payload.payload ?? payload.data ?? null) as Record<string, unknown> | null,
    });
  } catch (error) {
    if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
      return emptyResult({ ok: false, tab, code: "ABORTED", message: "aborted" });
    }
    return emptyResult({
      ok: false,
      tab,
      code: "NETWORK",
      message: "Network error while loading application tab.",
    });
  }
}
