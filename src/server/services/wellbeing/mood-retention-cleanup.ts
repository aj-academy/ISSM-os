import "server-only";

import { getServerEnv, isServiceRoleConfigured } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";
import { STAFF_MOOD_RETENTION_DAYS } from "@/lib/wellbeing/mood-checkin";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { isStaffMoodRelationMissing } from "@/server/services/wellbeing/schema";

export type StaffMoodRetentionCleanupSummary = {
  enabled: boolean;
  status: "COMPLETED" | "FAILED" | "SKIPPED";
  deletedCount: number;
  institutionsAffected: number;
  skippedReason: string | null;
  retentionDays: number;
};

function retentionCleanupEnabled() {
  const raw = String(process.env.ISSM_STAFF_MOOD_RETENTION_CLEANUP_ENABLED ?? "")
    .trim()
    .toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/**
 * Idempotent deletion of mood check-ins older than the approved 30-day retention.
 * CRON + service role only. Touches staff_mood_checkins exclusively via purge RPC.
 * Independent of ISSM_STAFF_MOOD_CHECKIN_ENABLED (feature UI flag stays OFF by default).
 */
export async function purgeExpiredStaffMoodCheckins(options: {
  limit?: number;
  retentionDays?: number;
} = {}): Promise<StaffMoodRetentionCleanupSummary> {
  const retentionDays = options.retentionDays ?? STAFF_MOOD_RETENTION_DAYS;
  if (!isServiceRoleConfigured()) {
    return {
      enabled: false,
      status: "SKIPPED",
      deletedCount: 0,
      institutionsAffected: 0,
      skippedReason: "SERVICE_ROLE_MISSING",
      retentionDays,
    };
  }
  if (!retentionCleanupEnabled()) {
    return {
      enabled: false,
      status: "SKIPPED",
      deletedCount: 0,
      institutionsAffected: 0,
      skippedReason: "RETENTION_CLEANUP_NOT_ENABLED",
      retentionDays,
    };
  }

  const service = createServiceRoleClient();
  const { data, error } = await service.rpc("staff_mood_checkin_purge_expired", {
    p_retention_days: retentionDays,
    p_limit: options.limit ?? 500,
  });

  if (error) {
    if (isStaffMoodRelationMissing(error)) {
      return {
        enabled: true,
        status: "SKIPPED",
        deletedCount: 0,
        institutionsAffected: 0,
        skippedReason: "SCHEMA_NOT_APPLIED",
        retentionDays,
      };
    }
    logger.warn("Staff mood retention purge failed", {
      code: error.code ?? "UNKNOWN",
      cronConfigured: Boolean(getServerEnv().CRON_SECRET),
    });
    return {
      enabled: true,
      status: "FAILED",
      deletedCount: 0,
      institutionsAffected: 0,
      skippedReason: null,
      retentionDays,
    };
  }

  const rows = (data ?? []) as Array<{
    institution_id: string;
    cutoff_date: string;
    deleted_count: number | string;
  }>;
  const deletedCount = rows.reduce((sum, row) => sum + (Number(row.deleted_count) || 0), 0);

  return {
    enabled: true,
    status: "COMPLETED",
    deletedCount,
    institutionsAffected: rows.length,
    skippedReason: null,
    retentionDays,
  };
}
