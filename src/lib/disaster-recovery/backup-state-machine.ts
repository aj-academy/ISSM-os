/**
 * Phase 6A backup job state machine (pure).
 * Failed backups must never transition to COMPLETED.
 */

import {
  isBackupJobStatus,
  type BackupJobStatus,
} from "@/lib/disaster-recovery/backup-types";

const ALLOWED: Record<BackupJobStatus, readonly BackupJobStatus[]> = {
  PENDING: ["RUNNING", "CANCELLED"],
  RUNNING: ["VERIFYING", "FAILED", "CANCELLED"],
  VERIFYING: ["COMPLETED", "FAILED"],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: [],
};

export function canTransitionBackupStatus(
  from: BackupJobStatus,
  to: BackupJobStatus,
): boolean {
  return ALLOWED[from].includes(to);
}

export function transitionBackupStatus(
  from: BackupJobStatus,
  to: BackupJobStatus,
): BackupJobStatus {
  if (!canTransitionBackupStatus(from, to)) {
    throw new Error(`BACKUP_STATE_CONFLICT: cannot transition ${from} → ${to}`);
  }
  // Hard guard: never allow FAILED/CANCELLED/RUNNING to become COMPLETED.
  if (to === "COMPLETED" && from !== "VERIFYING") {
    throw new Error("BACKUP_STATE_CONFLICT: COMPLETED requires VERIFYING");
  }
  return to;
}

export function parseBackupJobStatus(value: unknown): BackupJobStatus | null {
  if (typeof value !== "string") return null;
  return isBackupJobStatus(value) ? value : null;
}
