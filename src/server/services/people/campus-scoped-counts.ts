import "server-only";

import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

const COUNT_CACHE_TTL_MS = 60_000;
/** Opt-in slow path only (offline truth scripts). Never default for dashboard/list. */
const COUNT_PAGE = 50;
const MAX_KEYSET_PAGES = 200;

type CountCacheEntry = { total: number; at: number; complete: boolean };
/** Per-user campus count cache — never shared across users. */
const studentCountCache = new Map<string, CountCacheEntry>();
/**
 * In-flight coalescing for identical authorization-scoped count keys.
 * Same actor+campus+filters share one promise; distinct users never share.
 */
const studentCountInflight = new Map<string, Promise<CampusStudentCountResult>>();
/** Process-local: avoid repeatedly calling a missing/unavailable count RPC. */
let countRpcUnavailableUntil = 0;
/** Short backoff after miss/timeout; cleared on success. Do not use multi-minute blocks after SQL apply. */
const RPC_MISS_BACKOFF_MS = 15_000;
/** Same backoff for the exact head count used when the RPC is not installed. */
let headCountUnavailableUntil = 0;

export type CountCacheStats = {
  hits: number;
  misses: number;
  coalesced: number;
};

const countCacheStats: CountCacheStats = { hits: 0, misses: 0, coalesced: 0 };

export function getCampusStudentCountCacheStats(): CountCacheStats {
  return { ...countCacheStats };
}

export function resetCampusStudentCountCacheStats() {
  countCacheStats.hits = 0;
  countCacheStats.misses = 0;
  countCacheStats.coalesced = 0;
}

/** Clear count caches and RPC miss backoff (e.g. after QA installs campus_active_student_count). */
export function resetCampusStudentCountRuntimeState() {
  studentCountCache.clear();
  studentCountInflight.clear();
  countRpcUnavailableUntil = 0;
  headCountUnavailableUntil = 0;
}

function cacheKey(parts: string[]) {
  return parts.join("|");
}

function isTimeoutError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return (
    error.code === "57014" ||
    /statement timeout|canceling statement/i.test(error.message ?? "")
  );
}

function isMissingRpcError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  return (
    error.code === "PGRST202" ||
    error.code === "42883" ||
    /could not find the function|function .* does not exist/i.test(error.message ?? "")
  );
}

export type CampusStudentSearchEq = {
  column: "register_number" | "official_email";
  value: string;
};

export type CampusStudentCountResult = {
  total: number;
  /** False when exact total is unavailable (do not treat total as final). */
  complete: boolean;
  source: "rpc" | "eq_head" | "head" | "keyset" | "cache" | "unavailable";
};

export function invalidateCampusStudentCountCache(input?: {
  actorUserId?: string;
  institutionId?: string;
  campusId?: string;
}) {
  if (!input?.actorUserId && !input?.campusId) {
    studentCountCache.clear();
    return;
  }
  for (const key of studentCountCache.keys()) {
    const parts = key.split("|");
    const actor = parts[0];
    const institution = parts[1];
    const campus = parts[2];
    if (input.actorUserId && actor !== input.actorUserId) continue;
    if (input.institutionId && institution !== input.institutionId) continue;
    if (input.campusId && campus !== input.campusId) continue;
    studentCountCache.delete(key);
  }
}

/**
 * Exact student count under RLS.
 * Fast path: SECURITY INVOKER RPC `campus_active_student_count` (QA SQL packet).
 * Equality search: PostgREST head count.
 * Default: NO multi-page keyset walk (that path was 21–26s / 24–36 API batches).
 * Opt-in `allowSlowKeysetWalk` only for offline measurement scripts.
 */
export async function countCampusStudentsByIdPages(
  supabase: SupabaseClient,
  input: {
    actorUserId: string;
    institutionId: string;
    campusId: string;
    status: string;
    searchEq?: CampusStudentSearchEq | null;
    allowSlowKeysetWalk?: boolean;
  },
): Promise<number> {
  const result = await countCampusStudentsDetailed(supabase, input);
  if (!result.complete) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Student total could not be completed. Exact count is unavailable; try again or narrow filters.",
    );
  }
  return result.total;
}

function assertCompleteCount(result: CampusStudentCountResult): number {
  if (!result.complete) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Student total could not be completed. Exact count is unavailable; try again or narrow filters.",
    );
  }
  return result.total;
}

async function countCampusStudentsDetailedUncached(
  supabase: SupabaseClient,
  input: {
    actorUserId: string;
    institutionId: string;
    campusId: string;
    status: string;
    searchEq?: CampusStudentSearchEq | null;
    allowSlowKeysetWalk?: boolean;
  },
  key: string,
): Promise<CampusStudentCountResult> {
  if (input.searchEq) {
    let request = supabase
      .from("student_profiles")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", input.institutionId)
      .eq("current_campus_id", input.campusId)
      .eq(input.searchEq.column, input.searchEq.value);
    if (input.status !== "ALL") {
      request = request.eq("status", input.status);
    }
    const { count, error } = await request;
    if (error) {
      logger.error("Campus student eq-count failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Student total could not be loaded.");
    }
    const total = count ?? 0;
    studentCountCache.set(key, { total, at: Date.now(), complete: true });
    return { total, complete: true, source: "eq_head" };
  }

  // Permanent fast path once QA installs campus_active_student_count (SECURITY INVOKER).
  if (input.status === "ACTIVE" && Date.now() >= countRpcUnavailableUntil) {
    const { data, error } = await supabase.rpc("campus_active_student_count", {
      p_campus_id: input.campusId,
    });
    if (!error && typeof data === "number" && Number.isFinite(data) && data >= 0) {
      countRpcUnavailableUntil = 0;
      const total = Math.trunc(data);
      studentCountCache.set(key, { total, at: Date.now(), complete: true });
      return { total, complete: true, source: "rpc" };
    }
    if (error && isMissingRpcError(error)) {
      countRpcUnavailableUntil = Date.now() + RPC_MISS_BACKOFF_MS;
      logger.error("Campus student count RPC missing; backoff before retry", {
        code: error.code,
      });
    } else if (error && isTimeoutError(error)) {
      countRpcUnavailableUntil = Date.now() + RPC_MISS_BACKOFF_MS;
      logger.error("Campus student count RPC timed out; backoff before retry", {
        code: error.code,
      });
    } else if (error) {
      logger.error("Campus student count RPC failed", { code: error.code });
    }
  }

  // Without the RPC, one exact head count under RLS keeps directory totals correct.
  // A statement timeout backs off and reports the total as unavailable, never as zero.
  if (!input.allowSlowKeysetWalk && Date.now() >= headCountUnavailableUntil) {
    let request = supabase
      .from("student_profiles")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", input.institutionId)
      .eq("current_campus_id", input.campusId);
    if (input.status !== "ALL") {
      request = request.eq("status", input.status);
    }
    const { count, error } = await request;
    if (!error && typeof count === "number") {
      studentCountCache.set(key, { total: count, at: Date.now(), complete: true });
      return { total: count, complete: true, source: "head" };
    }
    headCountUnavailableUntil = Date.now() + RPC_MISS_BACKOFF_MS;
    logger.error("Campus student head count failed", { code: error?.code ?? "NO_COUNT" });
  }

  if (!input.allowSlowKeysetWalk) {
    // Do not burn 24–36 sequential page requests on every dashboard/list navigation.
    return { total: 0, complete: false, source: "unavailable" };
  }

  let total = 0;
  let lastId: string | null = null;
  let complete = false;
  for (let page = 0; page < MAX_KEYSET_PAGES; page++) {
    let request = supabase
      .from("student_profiles")
      .select("id")
      .eq("institution_id", input.institutionId)
      .eq("current_campus_id", input.campusId)
      .order("id", { ascending: true })
      .limit(COUNT_PAGE);
    if (input.status !== "ALL") {
      request = request.eq("status", input.status);
    }
    if (lastId) {
      request = request.gt("id", lastId);
    }
    const { data, error } = await request;
    if (error) {
      logger.error("Campus student page-count failed", { code: error.code });
      if (isTimeoutError(error)) {
        throw new AppError(
          "INTERNAL_ERROR",
          "Student total could not be calculated in time. Try again or narrow the search.",
        );
      }
      throw new AppError("INTERNAL_ERROR", "Student total could not be loaded.");
    }
    const rows = data ?? [];
    total += rows.length;
    if (rows.length < COUNT_PAGE) {
      complete = true;
      break;
    }
    lastId = String(rows[rows.length - 1]?.id ?? "");
    if (!lastId) {
      complete = true;
      break;
    }
  }

  if (!complete) {
    logger.error("Campus student page-count hit page cap before completion", {
      total,
      maxPages: MAX_KEYSET_PAGES,
    });
    return { total, complete: false, source: "keyset" };
  }

  studentCountCache.set(key, { total, at: Date.now(), complete: true });
  return { total, complete: true, source: "keyset" };
}

export async function countCampusStudentsDetailed(
  supabase: SupabaseClient,
  input: {
    actorUserId: string;
    institutionId: string;
    campusId: string;
    status: string;
    searchEq?: CampusStudentSearchEq | null;
    allowSlowKeysetWalk?: boolean;
  },
): Promise<CampusStudentCountResult> {
  const key = cacheKey([
    input.actorUserId,
    input.institutionId,
    input.campusId,
    input.status,
    input.searchEq ? `${input.searchEq.column}=${input.searchEq.value}` : "",
  ]);
  const hit = studentCountCache.get(key);
  if (hit && Date.now() - hit.at < COUNT_CACHE_TTL_MS && hit.complete) {
    countCacheStats.hits += 1;
    return { total: hit.total, complete: true, source: "cache" };
  }

  const existing = studentCountInflight.get(key);
  if (existing) {
    countCacheStats.coalesced += 1;
    return existing;
  }

  countCacheStats.misses += 1;
  const pending = countCampusStudentsDetailedUncached(supabase, input, key).finally(() => {
    studentCountInflight.delete(key);
  });
  studentCountInflight.set(key, pending);
  return pending;
}

type CountInput = {
  actorUserId: string;
  institutionId: string;
  campusId: string;
  status: string;
  searchEq?: CampusStudentSearchEq | null;
  allowSlowKeysetWalk?: boolean;
};

/** Request-scoped detailed count — dashboard + list share one attempt. */
export const countCampusStudentsDetailedCached = cache(
  async (supabase: SupabaseClient, input: CountInput) =>
    countCampusStudentsDetailed(supabase, input),
);

/** Request-scoped number count; throws if exact total unavailable. */
export const countCampusStudentsCached = cache(
  async (supabase: SupabaseClient, input: CountInput) =>
    assertCompleteCount(await countCampusStudentsDetailedCached(supabase, input)),
);

export function isPostgrestTimeout(error: { code?: string; message?: string } | null | undefined) {
  return isTimeoutError(error);
}
