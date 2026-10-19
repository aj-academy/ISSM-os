import "server-only";

import {
  parseBackupEncryptionKey,
  toBackupKeyMaterial,
  type BackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";

export const BACKUP_ENCRYPTION_KEY_ENV = "ISSM_BACKUP_ENCRYPTION_KEY";

export type { BackupKeyMaterial };

/**
 * Load backup encryption key from environment.
 * Never logs the key. Returns null when not configured.
 * Does not auto-load local backup.key files.
 */
export function loadBackupEncryptionKey(): BackupKeyMaterial | null {
  const key = parseBackupEncryptionKey(process.env[BACKUP_ENCRYPTION_KEY_ENV]);
  if (!key) return null;
  return toBackupKeyMaterial(key);
}

export function isBackupEncryptionConfigured(): boolean {
  return loadBackupEncryptionKey() !== null;
}
