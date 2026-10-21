/**
 * Phase 6C — Backup failure alerts (dedupe, severity, ack, audit).
 * No live production notifications during development.
 */

export const BACKUP_ALERT_KINDS = [
  "BACKUP_FAILED",
  "BACKUP_OVERDUE",
  "WORKER_HEARTBEAT_MISSING",
  "STORAGE_COVERAGE_INCOMPLETE",
  "OFFSITE_VERIFICATION_FAILED",
  "RESTORE_DRILL_FAILED",
  "ENCRYPTION_KEY_UNAVAILABLE",
  "ARTIFACT_CORRUPTION",
  "CAPACITY_APPROACHING_LIMIT",
] as const;

export type BackupAlertKind = (typeof BACKUP_ALERT_KINDS)[number];

export const BACKUP_ALERT_SEVERITIES = ["INFO", "WARNING", "CRITICAL"] as const;
export type BackupAlertSeverity = (typeof BACKUP_ALERT_SEVERITIES)[number];

export type BackupAlertRecord = {
  id: string;
  kind: BackupAlertKind;
  severity: BackupAlertSeverity;
  dedupeKey: string;
  title: string;
  message: string;
  relatedJobId: string | null;
  acknowledged: boolean;
  acknowledgedAt: string | null;
  acknowledgedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
  /** Delivery is always deferred in Phase 6C — never auto-sends. */
  deliveryStatus: "SUPPRESSED_DEV" | "QUEUED" | "SENT" | "FAILED";
  audit: Array<{
    at: string;
    action: string;
    actorUserId: string | null;
    detail: string;
  }>;
};

export function severityForAlertKind(kind: BackupAlertKind): BackupAlertSeverity {
  switch (kind) {
    case "BACKUP_FAILED":
    case "OFFSITE_VERIFICATION_FAILED":
    case "RESTORE_DRILL_FAILED":
    case "ENCRYPTION_KEY_UNAVAILABLE":
    case "ARTIFACT_CORRUPTION":
      return "CRITICAL";
    case "BACKUP_OVERDUE":
    case "WORKER_HEARTBEAT_MISSING":
    case "STORAGE_COVERAGE_INCOMPLETE":
    case "CAPACITY_APPROACHING_LIMIT":
      return "WARNING";
    default:
      return "INFO";
  }
}

export function buildAlertDedupeKey(kind: BackupAlertKind, relatedJobId: string | null): string {
  return `${kind}:${relatedJobId ?? "none"}`;
}

export type AlertStore = {
  upsert(alert: Omit<BackupAlertRecord, "id" | "createdAt" | "updatedAt" | "audit" | "deliveryStatus" | "acknowledged" | "acknowledgedAt" | "acknowledgedByUserId"> & {
    id?: string;
    now?: Date;
  }): BackupAlertRecord;
  acknowledge(id: string, actorUserId: string | null, now?: Date): BackupAlertRecord | null;
  listOpen(): BackupAlertRecord[];
};

/**
 * In-memory alert store for unit tests / lab. Production persistence is migration-backed.
 * Never sends live notifications (deliveryStatus stays SUPPRESSED_DEV unless explicitly queued later).
 */
export function createInMemoryAlertStore(): AlertStore {
  const byDedupe = new Map<string, BackupAlertRecord>();

  return {
    upsert(input) {
      const now = (input.now ?? new Date()).toISOString();
      const existing = byDedupe.get(input.dedupeKey);
      if (existing && !existing.acknowledged) {
        const updated: BackupAlertRecord = {
          ...existing,
          title: input.title,
          message: input.message,
          severity: input.severity,
          relatedJobId: input.relatedJobId,
          updatedAt: now,
          audit: [
            ...existing.audit,
            {
              at: now,
              action: "DEDUPE_REFRESH",
              actorUserId: null,
              detail: "Duplicate alert suppressed; existing open alert refreshed.",
            },
          ],
        };
        byDedupe.set(input.dedupeKey, updated);
        return updated;
      }
      const id = input.id ?? `alert-${input.dedupeKey}-${Date.now()}`;
      const record: BackupAlertRecord = {
        id,
        kind: input.kind,
        severity: input.severity,
        dedupeKey: input.dedupeKey,
        title: input.title,
        message: input.message,
        relatedJobId: input.relatedJobId,
        acknowledged: false,
        acknowledgedAt: null,
        acknowledgedByUserId: null,
        createdAt: now,
        updatedAt: now,
        deliveryStatus: "SUPPRESSED_DEV",
        audit: [
          {
            at: now,
            action: "CREATED",
            actorUserId: null,
            detail: "Alert created; live notification suppressed in development.",
          },
        ],
      };
      byDedupe.set(input.dedupeKey, record);
      return record;
    },
    acknowledge(id, actorUserId, nowDate) {
      for (const [key, alert] of byDedupe) {
        if (alert.id !== id) continue;
        const now = (nowDate ?? new Date()).toISOString();
        const updated: BackupAlertRecord = {
          ...alert,
          acknowledged: true,
          acknowledgedAt: now,
          acknowledgedByUserId: actorUserId,
          updatedAt: now,
          audit: [
            ...alert.audit,
            {
              at: now,
              action: "ACKNOWLEDGED",
              actorUserId,
              detail: "Alert acknowledged by operator.",
            },
          ],
        };
        byDedupe.set(key, updated);
        return updated;
      }
      return null;
    },
    listOpen() {
      return [...byDedupe.values()].filter((a) => !a.acknowledged);
    },
  };
}

export function evaluateBackupAlerts(input: {
  store: AlertStore;
  encryptionConfigured: boolean;
  lastSuccessfulBackupAt: string | null;
  targetRpoMs: number;
  workerHeartbeatAt: string | null;
  workerStaleAfterMs: number;
  failedJobs: Array<{ id: string; errorClass: string | null }>;
  storageIncompleteJobIds: string[];
  offsiteVerifyFailedJobIds: string[];
  restoreDrillFailedJobIds: string[];
  capacityRatio: number | null;
  now?: Date;
}): BackupAlertRecord[] {
  const now = input.now ?? new Date();
  const raised: BackupAlertRecord[] = [];

  if (!input.encryptionConfigured) {
    raised.push(
      input.store.upsert({
        kind: "ENCRYPTION_KEY_UNAVAILABLE",
        severity: severityForAlertKind("ENCRYPTION_KEY_UNAVAILABLE"),
        dedupeKey: buildAlertDedupeKey("ENCRYPTION_KEY_UNAVAILABLE", null),
        title: "Encryption key unavailable",
        message: "Backup encryption key is NOT CONFIGURED.",
        relatedJobId: null,
        now,
      }),
    );
  }

  if (input.lastSuccessfulBackupAt) {
    const age = now.getTime() - Date.parse(input.lastSuccessfulBackupAt);
    if (Number.isFinite(age) && age > input.targetRpoMs) {
      raised.push(
        input.store.upsert({
          kind: "BACKUP_OVERDUE",
          severity: severityForAlertKind("BACKUP_OVERDUE"),
          dedupeKey: buildAlertDedupeKey("BACKUP_OVERDUE", null),
          title: "Backup overdue",
          message: `Last offsite-verified backup age ${age}ms exceeds target RPO ${input.targetRpoMs}ms.`,
          relatedJobId: null,
          now,
        }),
      );
    }
  }

  if (
    !input.workerHeartbeatAt ||
    now.getTime() - Date.parse(input.workerHeartbeatAt) > input.workerStaleAfterMs
  ) {
    raised.push(
      input.store.upsert({
        kind: "WORKER_HEARTBEAT_MISSING",
        severity: severityForAlertKind("WORKER_HEARTBEAT_MISSING"),
        dedupeKey: buildAlertDedupeKey("WORKER_HEARTBEAT_MISSING", null),
        title: "Worker heartbeat missing",
        message: "No recent worker heartbeat within the stale threshold.",
        relatedJobId: null,
        now,
      }),
    );
  }

  for (const job of input.failedJobs) {
    raised.push(
      input.store.upsert({
        kind: "BACKUP_FAILED",
        severity: severityForAlertKind("BACKUP_FAILED"),
        dedupeKey: buildAlertDedupeKey("BACKUP_FAILED", job.id),
        title: "Backup failed",
        message: job.errorClass ?? "Backup job failed.",
        relatedJobId: job.id,
        now,
      }),
    );
  }

  for (const id of input.storageIncompleteJobIds) {
    raised.push(
      input.store.upsert({
        kind: "STORAGE_COVERAGE_INCOMPLETE",
        severity: severityForAlertKind("STORAGE_COVERAGE_INCOMPLETE"),
        dedupeKey: buildAlertDedupeKey("STORAGE_COVERAGE_INCOMPLETE", id),
        title: "Storage coverage incomplete",
        message: "Storage export reported PARTIAL or missing objects.",
        relatedJobId: id,
        now,
      }),
    );
  }

  for (const id of input.offsiteVerifyFailedJobIds) {
    raised.push(
      input.store.upsert({
        kind: "OFFSITE_VERIFICATION_FAILED",
        severity: severityForAlertKind("OFFSITE_VERIFICATION_FAILED"),
        dedupeKey: buildAlertDedupeKey("OFFSITE_VERIFICATION_FAILED", id),
        title: "Offsite verification failed",
        message: "Remote integrity verification did not succeed.",
        relatedJobId: id,
        now,
      }),
    );
  }

  for (const id of input.restoreDrillFailedJobIds) {
    raised.push(
      input.store.upsert({
        kind: "RESTORE_DRILL_FAILED",
        severity: severityForAlertKind("RESTORE_DRILL_FAILED"),
        dedupeKey: buildAlertDedupeKey("RESTORE_DRILL_FAILED", id),
        title: "Restore drill failed",
        message: "Isolated restore verification failed.",
        relatedJobId: id,
        now,
      }),
    );
  }

  if (input.capacityRatio !== null && input.capacityRatio >= 0.85) {
    raised.push(
      input.store.upsert({
        kind: "CAPACITY_APPROACHING_LIMIT",
        severity: severityForAlertKind("CAPACITY_APPROACHING_LIMIT"),
        dedupeKey: buildAlertDedupeKey("CAPACITY_APPROACHING_LIMIT", null),
        title: "Backup capacity approaching limit",
        message: `Capacity ratio ${input.capacityRatio.toFixed(2)} >= 0.85.`,
        relatedJobId: null,
        now,
      }),
    );
  }

  return raised;
}
