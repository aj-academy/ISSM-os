/**
 * Worker-safe encryption key loader (no server-only / Next.js imports).
 * Never auto-loads historical local backup.key files.
 * Never logs key material.
 */

import {
  parseBackupEncryptionKey,
  toBackupKeyMaterial,
  type BackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";

export const BACKUP_ENCRYPTION_KEY_ENV = "ISSM_BACKUP_ENCRYPTION_KEY";

export function loadWorkerBackupEncryptionKey(
  env: NodeJS.ProcessEnv = process.env,
): BackupKeyMaterial | null {
  const key = parseBackupEncryptionKey(env[BACKUP_ENCRYPTION_KEY_ENV]);
  if (!key) return null;
  return toBackupKeyMaterial(key);
}
