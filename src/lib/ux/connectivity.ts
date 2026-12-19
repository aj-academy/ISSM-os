/**
 * Connectivity state for the single application-wide status modal.
 * Browser offline, a failed lightweight health check, and an ordinary API
 * error are different states. This reducer never treats a business API
 * failure as an internet outage.
 */

export type ConnectivityPhase =
  | "online"
  | "offline"
  | "verifying"
  | "restored"
  | "unreachable"
  | "degraded";

export type ConnectivityState = {
  phase: ConnectivityPhase;
  reason: "browser" | "health" | null;
};

export type ConnectivityEvent =
  | { type: "browser-offline" }
  | { type: "browser-online" }
  | { type: "health-ok"; initial?: boolean }
  | { type: "health-failed"; initial?: boolean }
  | { type: "dismiss-restored" }
  | { type: "dismiss-unreachable" }
  | { type: "retry" };

export const INITIAL_CONNECTIVITY_STATE: ConnectivityState = {
  phase: "online",
  reason: null,
};

export function reduceConnectivity(
  state: ConnectivityState,
  event: ConnectivityEvent,
): ConnectivityState {
  switch (event.type) {
    case "browser-offline":
      return { phase: "offline", reason: "browser" };
    case "browser-online":
      if (state.phase === "offline" || state.phase === "degraded" || state.phase === "unreachable") {
        return { phase: "verifying", reason: "browser" };
      }
      return state;
    case "health-ok":
      if (state.phase === "offline") return state;
      if (event.initial) {
        if (state.phase === "verifying" || state.phase === "restored") return state;
        return { phase: "online", reason: null };
      }
      if (state.phase === "verifying" || state.phase === "unreachable" || state.phase === "degraded") {
        return { phase: "restored", reason: null };
      }
      return state;
    case "health-failed":
      if (state.phase === "offline") return state;
      if (event.initial && state.phase === "verifying") return state;
      if (state.phase === "online" || state.phase === "verifying" || state.phase === "degraded") {
        return { phase: "unreachable", reason: "health" };
      }
      return state;
    case "dismiss-restored":
      return state.phase === "restored" ? { phase: "online", reason: null } : state;
    case "dismiss-unreachable":
      return state.phase === "unreachable" ? { phase: "degraded", reason: "health" } : state;
    case "retry":
      if (state.phase === "unreachable" || state.phase === "degraded") {
        return { phase: "verifying", reason: "health" };
      }
      return state;
    default:
      return state;
  }
}

export function connectivityModalOpen(phase: ConnectivityPhase): boolean {
  return phase === "offline" || phase === "verifying" || phase === "restored" || phase === "unreachable";
}

/** One bounded probe. Callers must not put this on an interval. */
export async function checkApplicationHealth(signal: AbortSignal): Promise<"ok" | "unreachable"> {
  try {
    const response = await fetch("/api/health", {
      method: "GET",
      cache: "no-store",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!response.ok) return "unreachable";
    const body = (await response.json()) as { status?: unknown };
    return body?.status === "ok" ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  }
}
