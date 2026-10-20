/**
 * Phase 6B backup worker pipeline phases.
 * COMPLETE requires REMOTE_VERIFY success. Partial exports never equal COMPLETE.
 */

export const BACKUP_PIPELINE_PHASES = [
  "START",
  "PREFLIGHT",
  "DATABASE_EXPORT",
  "STORAGE_EXPORT",
  "ENCRYPT",
  "VERIFY",
  "STAGE",
  "UPLOAD",
  "REMOTE_VERIFY",
  "COMPLETE",
  "FAILED",
] as const;

export type BackupPipelinePhase = (typeof BACKUP_PIPELINE_PHASES)[number];

/** Distinct operational statuses — never conflate these in UI. */
export const BACKUP_VERIFICATION_STATUSES = [
  "BACKUP_COMPLETED",
  "OFFSITE_VERIFIED",
  "RESTORE_TESTED",
  "NOT_VERIFIED",
] as const;

export type BackupVerificationStatus = (typeof BACKUP_VERIFICATION_STATUSES)[number];

const ORDER: BackupPipelinePhase[] = [
  "START",
  "PREFLIGHT",
  "DATABASE_EXPORT",
  "STORAGE_EXPORT",
  "ENCRYPT",
  "VERIFY",
  "STAGE",
  "UPLOAD",
  "REMOTE_VERIFY",
  "COMPLETE",
];

export function canAdvancePipeline(
  from: BackupPipelinePhase,
  to: BackupPipelinePhase,
): boolean {
  if (to === "FAILED") return from !== "COMPLETE" && from !== "FAILED";
  if (from === "FAILED" || from === "COMPLETE") return false;
  const fi = ORDER.indexOf(from);
  const ti = ORDER.indexOf(to);
  if (fi < 0 || ti < 0) return false;
  // Allow skipping STORAGE_EXPORT when database-only, or DATABASE_EXPORT when storage-only.
  if (from === "PREFLIGHT" && (to === "DATABASE_EXPORT" || to === "STORAGE_EXPORT")) {
    return true;
  }
  if (from === "DATABASE_EXPORT" && (to === "STORAGE_EXPORT" || to === "ENCRYPT")) {
    return true;
  }
  if (from === "STORAGE_EXPORT" && to === "ENCRYPT") return true;
  return ti === fi + 1;
}

export function assertAdvancePipeline(
  from: BackupPipelinePhase,
  to: BackupPipelinePhase,
): BackupPipelinePhase {
  if (!canAdvancePipeline(from, to)) {
    throw new Error(`BACKUP_PIPELINE_CONFLICT: cannot advance ${from} → ${to}`);
  }
  return to;
}
