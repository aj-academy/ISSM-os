/**
 * Backup scheduler foundation (Phase 6B).
 * Suggested cadences only — production scheduling defaults OFF.
 * Never auto-starts from Next.js / Vercel.
 */

export type BackupScheduleKind =
  | "DAILY_DATABASE"
  | "DAILY_STORAGE"
  | "WEEKLY_INTEGRITY"
  | "RESTORE_READINESS";

export type BackupScheduleSpec = {
  kind: BackupScheduleKind;
  /** Cron-like description for operators (not executed here). */
  suggestedCron: string;
  backupType: "DATABASE" | "STORAGE_OBJECTS" | "COMBINED" | null;
  description: string;
};

/** Suggested schedules — informational. Do not activate in production without owner approval. */
export const SUGGESTED_BACKUP_SCHEDULES: readonly BackupScheduleSpec[] = [
  {
    kind: "DAILY_DATABASE",
    suggestedCron: "0 2 * * *",
    backupType: "DATABASE",
    description: "Daily encrypted PostgreSQL logical dump (authorized worker host).",
  },
  {
    kind: "DAILY_STORAGE",
    suggestedCron: "30 3 * * *",
    backupType: "STORAGE_OBJECTS",
    description: "Daily or suitably scheduled Storage object-byte backup.",
  },
  {
    kind: "WEEKLY_INTEGRITY",
    suggestedCron: "0 4 * * 0",
    backupType: null,
    description: "Weekly remote integrity verification of recent artifacts.",
  },
  {
    kind: "RESTORE_READINESS",
    suggestedCron: "0 5 * * 0",
    backupType: null,
    description: "Scheduled restore-readiness checks into an isolated lab database.",
  },
];

export type BackupEnvLike = Record<string, string | undefined>;

export function isBackupScheduleEnabled(
  env: BackupEnvLike = process.env,
): boolean {
  const raw = (env.ISSM_BACKUP_SCHEDULE_ENABLED ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

export function isBackupWorkerEnabled(
  env: BackupEnvLike = process.env,
): boolean {
  const raw = (env.ISSM_BACKUP_WORKER_ENABLED ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

/**
 * Fail closed: refuse to run scheduled work unless both worker + schedule flags are on
 * AND an explicit allow-run token is provided (CLI / Actions confirmation).
 */
export function assertWorkerMayRun(input: {
  env?: BackupEnvLike;
  confirmToken: string;
  allowProductionHosts?: boolean;
}): { ok: true } | { ok: false; reason: string } {
  const env = input.env ?? process.env;
  if (input.confirmToken !== "RUN_BACKUP") {
    return { ok: false, reason: "Confirmation token RUN_BACKUP required." };
  }
  if (!isBackupWorkerEnabled(env)) {
    return { ok: false, reason: "ISSM_BACKUP_WORKER_ENABLED is OFF (default)." };
  }
  if (!isBackupScheduleEnabled(env)) {
    return {
      ok: false,
      reason: "ISSM_BACKUP_SCHEDULE_ENABLED is OFF — refusing automated run.",
    };
  }
  if (env.VERCEL === "1" || env.VERCEL_ENV) {
    return {
      ok: false,
      reason: "Backup worker must not run inside the Vercel request/runtime lifecycle.",
    };
  }
  void input.allowProductionHosts;
  return { ok: true };
}
