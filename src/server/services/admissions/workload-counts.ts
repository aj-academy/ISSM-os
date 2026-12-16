import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { isStatementTimeoutError } from "@/lib/network/statement-timeout";
import { isServiceRoleConfigured } from "@/server/db/service-role-client";
import {
  applyLeadReadAccess,
  loadServiceLeadReadAccess,
} from "@/server/services/admissions/lead-read-access";
import { ACTIVE_WORKLOAD_STATUSES } from "@/types/admissions";

const WORKLOAD_COUNT_CACHE_TTL_MS = 30_000;
const WORKLOAD_WAVE_SIZE = 6;

const workloadCountCache = new Map<string, { at: number; count: number }>();

function cacheKey(institutionId: string, actorUserId: string, targetUserId: string): string {
  return `${institutionId}:${actorUserId}:${targetUserId}`;
}

function readCachedCount(key: string): number | null {
  const hit = workloadCountCache.get(key);
  if (!hit || Date.now() - hit.at > WORKLOAD_COUNT_CACHE_TTL_MS) return null;
  return hit.count;
}

function writeCachedCount(key: string, count: number): void {
  if (workloadCountCache.size > 2000) {
    const now = Date.now();
    for (const [k, entry] of workloadCountCache.entries()) {
      if (now - entry.at > WORKLOAD_COUNT_CACHE_TTL_MS) {
        workloadCountCache.delete(k);
      }
    }
  }
  workloadCountCache.set(key, { at: Date.now(), count });
}

export function clearWorkloadCountCacheForTests(): void {
  workloadCountCache.clear();
}

export function invalidateWorkloadCountsForInstitution(institutionId: string): void {
  if (!institutionId) return;
  const prefix = `${institutionId}:`;
  for (const key of workloadCountCache.keys()) {
    if (key.startsWith(prefix)) {
      workloadCountCache.delete(key);
    }
  }
}

/**
 * Counts active assigned leads per staff user using indexed `head: true, count: "exact"`
 * queries (0 row payload transferred) with actor-scoped 30s caching.
 *
 * Replaces full-table `SELECT assigned_to_user_id FROM admission_leads` scans that
 * hit PostgreSQL 57014 statement timeouts and PostgREST's 1,000-row cap at scale.
 */
export async function countActiveAssignedLeadsByUsers(input: {
  institutionId: string;
  actorUserId: string;
  userIds: string[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST client
  fallbackClient: { from: (table: string) => any };
}): Promise<Map<string, number>> {
  const uniqueIds = [...new Set(input.userIds.filter(Boolean))];
  const counts = new Map<string, number>();
  if (uniqueIds.length === 0) return counts;

  const missingIds: string[] = [];
  for (const userId of uniqueIds) {
    const cached = readCachedCount(cacheKey(input.institutionId, input.actorUserId, userId));
    if (cached !== null) {
      counts.set(userId, cached);
    } else {
      missingIds.push(userId);
    }
  }
  if (missingIds.length === 0) return counts;

  const startedAt = Date.now();
  const access = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(input.institutionId, input.actorUserId).catch(() => null)
    : null;

  if (access?.empty) {
    for (const userId of missingIds) {
      counts.set(userId, 0);
      writeCachedCount(cacheKey(input.institutionId, input.actorUserId, userId), 0);
    }
    return counts;
  }

  // Prefer single-pass scoped PostgreSQL GROUP BY RPC when deployed.
  if (access && typeof access.supabase.rpc === "function") {
    const { data: rpcCounts, error: rpcError } = await access.supabase.rpc(
      "admissions_staff_workload_counts_agg",
      {
        p_institution_id: input.institutionId,
        p_user_ids: missingIds,
        p_assigned_to_user_id: access.assignedToUserId ?? null,
        p_scope_ids: access.scopeIds,
        p_include_unscoped: access.includeUnscoped,
      },
    );
    if (!rpcError && rpcCounts && typeof rpcCounts === "object") {
      const map = rpcCounts as Record<string, number>;
      for (const userId of missingIds) {
        const value = Number(map[userId] ?? 0);
        const safeCount = Number.isFinite(value) ? value : 0;
        counts.set(userId, safeCount);
        writeCachedCount(cacheKey(input.institutionId, input.actorUserId, userId), safeCount);
      }
      return counts;
    }
    if (rpcError && isStatementTimeoutError(rpcError)) {
      logger.warn("Admissions active workload RPC timed out", { code: rpcError.code });
      throw new AppError(
        "INTERNAL_ERROR",
        "Staff workload is taking too long under current load. Please retry.",
      );
    }
  }

  const client = access?.supabase ?? input.fallbackClient;
  const activeStatuses = [...ACTIVE_WORKLOAD_STATUSES];

  for (let i = 0; i < missingIds.length; i += WORKLOAD_WAVE_SIZE) {
    const wave = missingIds.slice(i, i + WORKLOAD_WAVE_SIZE);
    const waveResults = await Promise.all(
      wave.map(async (userId) => {
        if (access?.assignedToUserId && access.assignedToUserId !== userId) {
          return { userId, count: 0, error: null };
        }
        let q = client
          .from("admission_leads")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", input.institutionId)
          .eq("assigned_to_user_id", userId)
          .is("deleted_at", null)
          .in("status", activeStatuses);
        if (access) {
          q = applyLeadReadAccess(q, access);
        }
        const { count, error } = await q;
        return {
          userId,
          count: typeof count === "number" && Number.isFinite(count) ? count : 0,
          error,
        };
      }),
    );

    for (const res of waveResults) {
      if (res.error) {
        logger.warn("Admissions active workload count failed", {
          code: res.error.code ?? "UNKNOWN",
          userId: res.userId,
        });
        counts.set(res.userId, 0);
      } else {
        counts.set(res.userId, res.count);
        writeCachedCount(cacheKey(input.institutionId, input.actorUserId, res.userId), res.count);
      }
    }
  }

  const durationMs = Date.now() - startedAt;
  if (durationMs >= 1_500) {
    logger.warn("Admissions active workload count slow", {
      durationMs,
      staffCount: missingIds.length,
    });
  }

  return counts;
}
