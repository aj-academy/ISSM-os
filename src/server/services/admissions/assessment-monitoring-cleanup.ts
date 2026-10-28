import "server-only";

import { getServerEnv, isServiceRoleConfigured } from "@/lib/env/server";
import { logger } from "@/lib/logger/logger";
import { ADMISSION_MET_MONITORING_BUCKET } from "@/lib/admissions/assessment-monitoring";
import { createServiceRoleClient } from "@/server/db/service-role-client";

export type MonitoringSnapshotCleanupSummary = {
  enabled: boolean;
  status: "COMPLETED" | "FAILED" | "SKIPPED";
  scannedCount: number;
  deletedObjectCount: number;
  markedPurgedCount: number;
  failedCount: number;
  skippedReason: string | null;
  runId: string | null;
};

function cleanupEnabled() {
  const raw = String(process.env.ADMISSIONS_MONITORING_SNAPSHOT_CLEANUP_ENABLED ?? "")
    .trim()
    .toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/**
 * Idempotent physical deletion of expired monitoring stills.
 * Requires ADMISSIONS_MONITORING_SNAPSHOT_CLEANUP_ENABLED=true.
 * Preserves attempt rows, monitoring event logs, and access audits.
 */
export async function purgeExpiredMonitoringSnapshots(options: {
  limit?: number;
} = {}): Promise<MonitoringSnapshotCleanupSummary> {
  if (!isServiceRoleConfigured()) {
    return {
      enabled: false,
      status: "SKIPPED",
      scannedCount: 0,
      deletedObjectCount: 0,
      markedPurgedCount: 0,
      failedCount: 0,
      skippedReason: "SERVICE_ROLE_MISSING",
      runId: null,
    };
  }
  const service = createServiceRoleClient();
  if (!cleanupEnabled()) {
    const { data: skipped } = await service
      .from("admission_met_monitoring_cleanup_runs")
      .insert({
        status: "SKIPPED",
        finished_at: new Date().toISOString(),
        skipped_reason: "RETENTION_POLICY_NOT_APPROVED",
        details: {
          flag: "ADMISSIONS_MONITORING_SNAPSHOT_CLEANUP_ENABLED",
          cronConfigured: Boolean(getServerEnv().CRON_SECRET),
        },
      })
      .select("id")
      .maybeSingle();
    return {
      enabled: false,
      status: "SKIPPED",
      scannedCount: 0,
      deletedObjectCount: 0,
      markedPurgedCount: 0,
      failedCount: 0,
      skippedReason: "RETENTION_POLICY_NOT_APPROVED",
      runId: (skipped?.id as string | undefined) ?? null,
    };
  }

  const { data: run, error: runError } = await service
    .from("admission_met_monitoring_cleanup_runs")
    .insert({ status: "RUNNING" })
    .select("id")
    .single();
  if (runError || !run) {
    logger.warn("Monitoring cleanup run could not start", { code: runError?.code ?? "UNKNOWN" });
    return {
      enabled: true,
      status: "FAILED",
      scannedCount: 0,
      deletedObjectCount: 0,
      markedPurgedCount: 0,
      failedCount: 1,
      skippedReason: null,
      runId: null,
    };
  }

  let scannedCount = 0;
  let deletedObjectCount = 0;
  let markedPurgedCount = 0;
  let failedCount = 0;
  try {
    const { data: expired, error } = await service.rpc("admissions_list_expired_monitoring_snapshots", {
      p_limit: options.limit ?? 100,
    });
    if (error) throw error;
    const rows = (expired ?? []) as Array<{
      snapshot_id: string;
      storage_bucket: string;
      storage_object_key: string;
    }>;
    scannedCount = rows.length;
    for (const row of rows) {
      const bucket = row.storage_bucket || ADMISSION_MET_MONITORING_BUCKET;
      const removed = await service.storage.from(bucket).remove([row.storage_object_key]);
      if (removed.error) {
        failedCount += 1;
        logger.warn("Monitoring snapshot object delete failed", {
          code: removed.error.message,
        });
        continue;
      }
      deletedObjectCount += 1;
      const { data: marked, error: markError } = await service.rpc(
        "admissions_mark_monitoring_snapshot_purged",
        { p_snapshot_id: row.snapshot_id },
      );
      if (markError || marked !== true) {
        failedCount += 1;
        continue;
      }
      markedPurgedCount += 1;
    }

    await service
      .from("admission_met_monitoring_cleanup_runs")
      .update({
        status: failedCount > 0 && markedPurgedCount === 0 ? "FAILED" : "COMPLETED",
        finished_at: new Date().toISOString(),
        scanned_count: scannedCount,
        deleted_object_count: deletedObjectCount,
        marked_purged_count: markedPurgedCount,
        failed_count: failedCount,
        details: { limit: options.limit ?? 100 },
      })
      .eq("id", run.id);

    return {
      enabled: true,
      status: failedCount > 0 && markedPurgedCount === 0 ? "FAILED" : "COMPLETED",
      scannedCount,
      deletedObjectCount,
      markedPurgedCount,
      failedCount,
      skippedReason: null,
      runId: run.id as string,
    };
  } catch (error) {
    await service
      .from("admission_met_monitoring_cleanup_runs")
      .update({
        status: "FAILED",
        finished_at: new Date().toISOString(),
        scanned_count: scannedCount,
        deleted_object_count: deletedObjectCount,
        marked_purged_count: markedPurgedCount,
        failed_count: failedCount + 1,
        details: { error: error instanceof Error ? error.name : "UNKNOWN" },
      })
      .eq("id", run.id);
    logger.warn("Monitoring snapshot cleanup failed", {
      code: error instanceof Error ? error.name : "UNKNOWN",
    });
    return {
      enabled: true,
      status: "FAILED",
      scannedCount,
      deletedObjectCount,
      markedPurgedCount,
      failedCount: failedCount + 1,
      skippedReason: null,
      runId: run.id as string,
    };
  }
}
