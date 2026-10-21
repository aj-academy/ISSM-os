/**
 * Phase 6A — Automated backup infrastructure (client-safe types).
 * pg_dump alone is never a complete Supabase platform backup.
 */

export const BACKUP_JOB_STATUSES = [
  "PENDING",
  "RUNNING",
  "VERIFYING",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;

export type BackupJobStatus = (typeof BACKUP_JOB_STATUSES)[number];

export const BACKUP_TYPES = ["DATABASE", "STORAGE_OBJECTS", "COMBINED"] as const;
export type BackupType = (typeof BACKUP_TYPES)[number];

export const BACKUP_COVERAGE_LEVELS = ["FULL", "PARTIAL", "UNSUPPORTED"] as const;
export type BackupCoverageLevel = (typeof BACKUP_COVERAGE_LEVELS)[number];

export const OFFSITE_PROVIDER_KINDS = [
  "NOT_CONFIGURED",
  "LOCAL_STAGING",
  "S3_COMPATIBLE",
  "GOOGLE_DRIVE",
] as const;
export type OffsiteProviderKind = (typeof OFFSITE_PROVIDER_KINDS)[number];

export type BackupCoverageEntry = {
  area: string;
  level: BackupCoverageLevel;
  notes: string;
};

/** Explicit coverage model — do not claim platform completeness from pg_dump alone. */
export const BACKUP_COVERAGE_CATALOG: readonly BackupCoverageEntry[] = [
  {
    area: "PostgreSQL application schema & tables",
    level: "FULL",
    notes: "Logical dump of public app schema via controlled adapter (when configured).",
  },
  {
    area: "Constraints, indexes, migration history (schema_migrations)",
    level: "FULL",
    notes: "Included when database dump adapter includes schema + supabase_migrations.",
  },
  {
    area: "Supabase Auth metadata",
    level: "PARTIAL",
    notes: "Only where accessible via authorized DB roles; Auth admin APIs are separate.",
  },
  {
    area: "Supabase Storage object bytes",
    level: "FULL",
    notes: "Object-byte adapter with pagination, checksums, and private-bucket handling.",
  },
  {
    area: "Storage path / bucket metadata",
    level: "FULL",
    notes: "Captured in storage manifest (bucket id, path, size, etag/sha256).",
  },
  {
    area: "Edge Functions / project secrets / dashboard config",
    level: "UNSUPPORTED",
    notes: "Not covered by Phase 6A. Requires separate platform export.",
  },
  {
    area: "PITR / WAL continuous recovery",
    level: "UNSUPPORTED",
    notes: "Supabase platform PITR is outside this app-managed backup engine.",
  },
  {
    area: "Complete Supabase platform backup from pg_dump alone",
    level: "UNSUPPORTED",
    notes: "Explicitly out of scope. Storage bytes and platform config require other adapters.",
  },
];

export type BackupManifestV1 = {
  version: 1;
  jobId: string;
  backupType: BackupType;
  createdAt: string;
  keyVersion: string;
  artifacts: Array<{
    name: string;
    sha256: string;
    bytes: number;
    coverage: BackupCoverageLevel;
    contentType: string;
  }>;
  storageObjectCount: number | null;
  storageMissingCount: number | null;
  databaseIncluded: boolean;
  physicalPurgeAuthorized: false;
  notes: string[];
};

export type BackupVerificationStatusUi =
  | "BACKUP_COMPLETED"
  | "OFFSITE_VERIFIED"
  | "RESTORE_TESTED"
  | "NOT_VERIFIED";

export type BackupJobSummary = {
  id: string;
  backupType: BackupType;
  status: BackupJobStatus;
  startedAt: string | null;
  completedAt: string | null;
  keyVersion: string | null;
  offsiteProvider: OffsiteProviderKind;
  offsiteVerified: boolean | null;
  restoreReadiness: "READY" | "NOT_READY" | "UNKNOWN" | "NOT_CONFIGURED";
  errorClass: string | null;
  artifactCount: number;
  coverageNotes: string[];
  /** Phase 6B — distinct from job.status; never treat as interchangeable PASS. */
  verificationStatus?: BackupVerificationStatusUi | null;
  pipelinePhase?: string | null;
  databaseExportStatus?: string | null;
  storageExportStatus?: string | null;
  encryptedBytesTotal?: number | null;
  durationMs?: number | null;
  lastVerifiedAt?: string | null;
  workerId?: string | null;
  failureClassification?: string | null;
};

export type RestoreDrillSummary = {
  id: string;
  backupJobId: string | null;
  status: "PENDING" | "RUNNING" | "PASSED" | "FAILED" | "CANCELLED";
  verificationStatus: BackupVerificationStatusUi;
  durationMs: number | null;
  databaseRestored: boolean;
  storageObjectsVerified: number;
  completedAt: string | null;
  errorClass: string | null;
};

export type BackupAlertSummary = {
  id: string;
  kind: string;
  severity: "INFO" | "WARNING" | "CRITICAL";
  title: string;
  message: string;
  acknowledged: boolean;
  deliveryStatus: string;
  createdAt: string;
};

export type DrCenterRpoRtoView = {
  targetRpoMs: number;
  targetRtoMs: number;
  recoveryPointAgeMs: number | null;
  measuredRestoreDurationMs: number | null;
  rpoWithinTarget: boolean | null;
  rtoWithinTarget: boolean | null;
  notes: string[];
};

export type DrCenterReadiness = {
  code: "OK" | "NOT_CONFIGURED" | "UNAVAILABLE";
  drCenterEnabled: boolean;
  encryptionConfigured: boolean;
  encryptionKeyVersion: string | null;
  offsiteProvider: OffsiteProviderKind;
  scheduleEnabled: boolean;
  workerEnabled: boolean;
  databaseAdapterConfigured: boolean;
  storageAdapterConfigured: boolean;
  lastSuccessfulBackupAt: string | null;
  lastSuccessfulDatabaseBackupAt: string | null;
  lastRestoreTestAt: string | null;
  lastRestoreTestStatus: BackupVerificationStatusUi | null;
  workerHeartbeatAt: string | null;
  backupFreshnessMs: number | null;
  overdueJobCount: number;
  failedJobCount: number;
  storageByteCoverage: "FULL" | "PARTIAL" | "NONE" | "NOT_CONFIGURED";
  offsiteVerificationHistoryCount: number;
  rpoRto: DrCenterRpoRtoView;
  openAlertCount: number;
  recentJobs: BackupJobSummary[];
  recentRestoreDrills: RestoreDrillSummary[];
  openAlerts: BackupAlertSummary[];
  coverage: BackupCoverageEntry[];
  coverageExclusions: BackupCoverageEntry[];
  warnings: string[];
};

export function isBackupJobStatus(value: string): value is BackupJobStatus {
  return (BACKUP_JOB_STATUSES as readonly string[]).includes(value);
}

export function isTerminalBackupStatus(status: BackupJobStatus): boolean {
  return status === "COMPLETED" || status === "FAILED" || status === "CANCELLED";
}

/** Fail-closed: only COMPLETED after VERIFYING may be treated as success. */
export function isSuccessfulBackupStatus(status: BackupJobStatus): boolean {
  return status === "COMPLETED";
}
