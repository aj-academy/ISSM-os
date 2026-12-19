/**
 * Academics soft-desk page cache — Admissions Lead Desk patterns without TanStack Query.
 *
 * Session-scoped (module memory only). Never persist protected rows to localStorage.
 * Cache keys MUST include authorized context supplied by the caller
 * (user/campus/role/dataClass/resource/filters/page/size/cursor).
 *
 * Security:
 * - No cross-user reuse (caller binds authKey from server-stamped session identity).
 * - Clear on sign-out / campus change / filter change (caller + clearAllSoftDeskCaches).
 * - Every network fetch still hits authenticated APIs (getUser + RLS unchanged).
 * - Cached rows are never treated as proof of current authorization.
 */

export type SoftDeskPageEntry<TRow> = {
  rows: TRow[];
  total: number;
  totalExact?: boolean;
  pageBoundaryId?: string | null;
  fetchedAt: number;
};

export type SoftDeskAuthStamp = {
  userId: string;
  sessionId?: string;
  institutionId: string;
  campusId: string;
  role: string;
  rolesSignature?: string;
  module: string;
  dataClass: string;
};

export type SoftDeskAuthContext = {
  /** Opaque session-bound key (userId + sessionId + institutionId + campusId + role + module + dataClass). */
  authKey: string;
  resource: string;
};

const MAX_ENTRIES_PER_RESOURCE = 32;
export const SOFT_DESK_DEFAULT_TTL_MS = 60_000;
const PLACEHOLDER_AUTH = "session";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const registry = new Set<SoftDeskPageCache<unknown>>();
const clearListeners = new Set<() => void>();

/** Extract validated single campus UUID from a stamped authKey (segment 4). */
export function parseCampusIdFromSoftDeskAuthKey(
  authKey: string | null | undefined,
): string | null {
  const trimmed = String(authKey ?? "").trim();
  if (!trimmed || trimmed === PLACEHOLDER_AUTH) return null;
  const parts = trimmed.split(":");
  if (parts.length < 4) return null;
  const candidate = parts[3]?.trim() ?? "";
  return UUID_RE.test(candidate) ? candidate : null;
}

/** Subscribe to global SoftDesk cache clears (e.g. campus switch or revocation). */
export function subscribeSoftDeskCacheClear(listener: () => void): () => void {
  clearListeners.add(listener);
  return () => {
    clearListeners.delete(listener);
  };
}

function filterKey(parts: Record<string, string | number | boolean | null | undefined>): string {
  return Object.keys(parts)
    .sort()
    .map((k) => {
      const raw = parts[k];
      const normalized = typeof raw === "string" ? raw.trim() : (raw ?? "");
      return `${k}=${normalized}`;
    })
    .join("&");
}

/** Build opaque authKey from server-stamped identity parts across all 7 isolation dimensions. */
export function buildSoftDeskAuthKey(stamp: SoftDeskAuthStamp): string {
  const rolePart = stamp.rolesSignature
    ? `${stamp.role || "role"}(${stamp.rolesSignature})`
    : stamp.role || "role";
  return [
    stamp.userId || "anon",
    stamp.sessionId || "nosess",
    stamp.institutionId || "inst",
    stamp.campusId || "campus",
    rolePart,
    stamp.module || "ACADEMICS",
    stamp.dataClass || "UNKNOWN",
  ].join(":");
}

export function buildSoftDeskPageKey(
  auth: SoftDeskAuthContext,
  query: Record<string, string | number | boolean | null | undefined>,
): string {
  const authKey = auth.authKey?.trim() || PLACEHOLDER_AUTH;
  return `${authKey}|${auth.resource}|${filterKey(query)}`;
}

export function assertSoftDeskAuthKey(authKey: string | null | undefined): string {
  const key = String(authKey ?? "").trim();
  if (!key || key === PLACEHOLDER_AUTH) {
    // Soft fail-open for gradual wiring — callers should pass stamped keys.
    return PLACEHOLDER_AUTH;
  }
  return key;
}

/**
 * Replace the campus segment (index 3) of a buildSoftDeskAuthKey string,
 * preserving userId, sessionId, institutionId, rolePart, module, and dataClass.
 */
export function withSoftDeskAuthCampus(authKey: string, campusId: string): string {
  if (!authKey || authKey === PLACEHOLDER_AUTH) return authKey;
  const parts = authKey.split(":");
  if (parts.length < 7) return authKey;
  const next = [...parts];
  next[3] = campusId || "campus";
  return next.join(":");
}

function nonCampusAuthSignature(authKey: string | null): string | null {
  if (!authKey || authKey === PLACEHOLDER_AUTH) return null;
  const parts = authKey.split(":");
  if (parts.length < 7) return null;
  return [parts[0], parts[1], parts[2], parts[4], parts[5], parts[6]].join(":");
}

export class SoftDeskPageCache<TRow> {
  private readonly map = new Map<string, SoftDeskPageEntry<TRow>>();
  private readonly inflight = new Map<string, Promise<SoftDeskPageEntry<TRow> | null>>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private authBound: string | null = null;
  private generation = 0;

  constructor(options?: { ttlMs?: number; maxEntries?: number }) {
    this.ttlMs = options?.ttlMs ?? SOFT_DESK_DEFAULT_TTL_MS;
    this.maxEntries = options?.maxEntries ?? MAX_ENTRIES_PER_RESOURCE;
    registry.add(this as SoftDeskPageCache<unknown>);
  }

  private isKeyAllowedForBoundAuth(key: string): boolean {
    if (
      this.authBound === PLACEHOLDER_AUTH &&
      !key.startsWith(`${PLACEHOLDER_AUTH}|`) &&
      key.includes("|")
    ) {
      return false;
    }
    if (
      this.authBound &&
      this.authBound !== PLACEHOLDER_AUTH &&
      !key.startsWith(`${this.authBound}|`)
    ) {
      return false;
    }
    return true;
  }

  /**
   * Bind auth identity. If only campusId changed for the same verified identity
   * (user/session/institution/role/module/dataClass), retain campus-partitioned entries
   * (hidden behind isKeyAllowedForBoundAuth) while invalidating in-flight loads.
   * Any non-campus identity change wipes the cache completely.
   */
  bindAuthKey(authKey: string) {
    const next = assertSoftDeskAuthKey(authKey);
    if (this.authBound !== next) {
      if (this.authBound) {
        const prevSig = nonCampusAuthSignature(this.authBound);
        const nextSig = nonCampusAuthSignature(next);
        if (prevSig !== null && prevSig === nextSig) {
          this.generation += 1;
          this.inflight.clear();
        } else {
          this.clear();
        }
      } else {
        this.generation += 1;
      }
    }
    this.authBound = next;
  }

  get(key: string): SoftDeskPageEntry<TRow> | null {
    if (!this.isKeyAllowedForBoundAuth(key)) {
      return null;
    }
    const hit = this.map.get(key);
    if (!hit) return null;
    if (Date.now() - hit.fetchedAt > this.ttlMs) {
      this.map.delete(key);
      return null;
    }
    return hit;
  }

  set(key: string, entry: Omit<SoftDeskPageEntry<TRow>, "fetchedAt">) {
    if (!this.isKeyAllowedForBoundAuth(key)) {
      return;
    }
    this.map.set(key, { ...entry, fetchedAt: Date.now() });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  clear() {
    this.generation += 1;
    this.map.clear();
    this.inflight.clear();
  }

  dispose() {
    this.clear();
    registry.delete(this as SoftDeskPageCache<unknown>);
  }

  isInflight(key: string): boolean {
    return this.inflight.has(key);
  }

  /** Deduped in-flight fetch; returns null when aborted, invalidated mid-flight, or loader returns null. */
  async load(
    key: string,
    loader: () => Promise<Omit<SoftDeskPageEntry<TRow>, "fetchedAt"> | null>,
  ): Promise<SoftDeskPageEntry<TRow> | null> {
    if (!this.isKeyAllowedForBoundAuth(key)) {
      return null;
    }
    const cached = this.get(key);
    if (cached) return cached;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const startGen = this.generation;
    const startAuth = this.authBound;
    const promise = (async () => {
      try {
        const value = await loader();
        if (!value) return null;
        if (
          this.generation !== startGen ||
          this.authBound !== startAuth ||
          !this.isKeyAllowedForBoundAuth(key)
        ) {
          return null;
        }
        this.set(key, value);
        return this.get(key);
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, promise);
    return promise;
  }

  stats() {
    return { size: this.map.size, inflight: this.inflight.size, authBound: this.authBound };
  }
}

/** Clear every SoftDesk cache in this browser tab (sign-out / campus switch). */
export function clearAllSoftDeskCaches() {
  for (const cache of registry) {
    cache.clear();
  }
  for (const listener of clearListeners) {
    try {
      listener();
    } catch {
      // One subscriber error must not prevent other workspaces from aborting in-flight work.
    }
  }
}

/** Replace URL without RSC remount (Lead Desk pattern). */
export function softReplaceUrl(href: string) {
  if (typeof window === "undefined") return;
  window.history.replaceState(window.history.state, "", href);
}
