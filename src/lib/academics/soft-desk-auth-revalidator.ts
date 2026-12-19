import {
  clearAllSoftDeskCaches,
  parseCampusIdFromSoftDeskAuthKey,
} from "@/lib/academics/soft-desk-page-cache";

export type SoftDeskAuthCheckResult =
  | { ok: true; authKey: string; campusId: string | null }
  | { ok: false; status: number; code: string; message: string };

/**
 * Explicit cache authorization contract:
 * Previously cached rows can only be rendered synchronously within 30s of a
 * live server-verified response (RSC render, SoftDesk POST, or auth-check), and
 * never if that authKey has received a 401/403 revocation in this tab.
 */
export const SOFT_DESK_MAX_UNVERIFIED_CACHE_MS = 30_000;

const inflightChecks = new Map<string, Promise<SoftDeskAuthCheckResult>>();
const lastVerifiedAt = new Map<string, number>();
const revokedAuthKeys = new Set<string>();

/** Record that a stamped authKey was just verified by a live server response. */
export function markSoftDeskAuthVerified(authKey: string | null | undefined, now = Date.now()) {
  const key = String(authKey ?? "").trim();
  if (!key || key === "session" || revokedAuthKeys.has(key)) return;
  lastVerifiedAt.set(key, now);
}

/** Record explicit server revocation (401/403) so stale keys stay blocked. */
export function markSoftDeskAuthRevoked(authKey: string | null | undefined) {
  const key = String(authKey ?? "").trim();
  if (!key || key === "session") return;
  lastVerifiedAt.delete(key);
  revokedAuthKeys.add(key);
  clearAllSoftDeskCaches();
}

export function isSoftDeskAuthRevoked(authKey: string | null | undefined): boolean {
  const key = String(authKey ?? "").trim();
  if (!key || key === "session") return false;
  return revokedAuthKeys.has(key);
}

/** True only when the key is not revoked and was verified within SOFT_DESK_MAX_UNVERIFIED_CACHE_MS. */
export function isSoftDeskCacheWithinAuthContract(
  authKey: string | null | undefined,
  now = Date.now(),
): boolean {
  const key = String(authKey ?? "").trim();
  if (!key || key === "session") return true;
  if (revokedAuthKeys.has(key)) return false;
  const verifiedAt = lastVerifiedAt.get(key);
  if (verifiedAt === undefined) return false;
  return now - verifiedAt <= SOFT_DESK_MAX_UNVERIFIED_CACHE_MS;
}

/**
 * Revalidates a client SoftDesk authKey against live server authorization.
 * Transient network/5xx failures do not impersonate revocation (per connectivity rules).
 */
export async function validateSoftDeskAuthScope(
  expectedAuthKey: string,
  options?: { force?: boolean; minIntervalMs?: number },
): Promise<SoftDeskAuthCheckResult> {
  const key = String(expectedAuthKey ?? "").trim();
  if (!key || key === "session") {
    return { ok: true, authKey: "session", campusId: null };
  }
  if (revokedAuthKeys.has(key)) {
    return {
      ok: false,
      status: 403,
      code: "CAMPUS_ACCESS_REVOKED",
      message: "Your campus access has changed. Refreshing workspace.",
    };
  }

  const expectedCampusId = parseCampusIdFromSoftDeskAuthKey(key);
  const minIntervalMs = options?.minIntervalMs ?? 0;
  if (!options?.force && minIntervalMs > 0) {
    const last = lastVerifiedAt.get(key) ?? 0;
    if (Date.now() - last < minIntervalMs) {
      return { ok: true, authKey: key, campusId: expectedCampusId };
    }
  }

  const existing = inflightChecks.get(key);
  if (existing) return existing;

  const promise = (async (): Promise<SoftDeskAuthCheckResult> => {
    try {
      const res = await fetch("/api/academics/soft-desk/auth-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          expectedAuthKey: key,
          expectedCampusId,
        }),
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        authKey?: string;
        campusId?: string | null;
        code?: string;
        message?: string;
      } | null;

      if (res.status === 401 || res.status === 403) {
        markSoftDeskAuthRevoked(key);
        return {
          ok: false,
          status: res.status,
          code: json?.code || (res.status === 401 ? "UNAUTHENTICATED" : "FORBIDDEN"),
          message: json?.message || "Your campus access has changed. Refreshing workspace.",
        };
      }

      if (!res.ok || !json) {
        return { ok: true, authKey: key, campusId: expectedCampusId };
      }

      if (json.ok === false) {
        markSoftDeskAuthRevoked(key);
        return {
          ok: false,
          status: res.status,
          code: json.code || "FORBIDDEN",
          message: json.message || "Your campus access has changed. Refreshing workspace.",
        };
      }

      lastVerifiedAt.set(key, Date.now());
      return {
        ok: true,
        authKey: json.authKey || key,
        campusId: json.campusId ?? expectedCampusId,
      };
    } catch {
      // Transient connectivity issue — keep local cache intact unless server rejects authz.
      return { ok: true, authKey: key, campusId: expectedCampusId };
    } finally {
      inflightChecks.delete(key);
    }
  })();

  inflightChecks.set(key, promise);
  return promise;
}
