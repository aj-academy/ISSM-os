/**
 * Phase 6A backup artifact encryption (AES-256-GCM).
 * Pure crypto module — key is passed in; never log key material.
 * Do not reuse local backup.key files automatically.
 */

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

export const BACKUP_ENVELOPE_VERSION = "issm-bak-v1" as const;

export type BackupEncryptedEnvelope = {
  __issm_bak: typeof BACKUP_ENVELOPE_VERSION;
  kid: string;
  iv: string;
  tag: string;
  ct: string;
  aad: string;
};

export type BackupKeyMaterial = {
  key: Buffer;
  keyVersion: string;
};

export function parseBackupEncryptionKey(raw: string | null | undefined): Buffer | null {
  const value = (raw ?? "").trim();
  if (!value) return null;
  const key = Buffer.from(value, "base64");
  return key.length === 32 ? key : null;
}

/** Non-reversible key version id for rotation bookkeeping — never the key. */
export function backupKeyVersion(key: Buffer): string {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

export function toBackupKeyMaterial(key: Buffer): BackupKeyMaterial {
  return { key, keyVersion: backupKeyVersion(key) };
}

export function backupArtifactAad(jobId: string, artifactName: string): string {
  return `issm-backup-artifact:${jobId}:${artifactName}`;
}

export function encryptBackupBytes(
  plaintext: Buffer,
  key: Buffer,
  aad: string,
): BackupEncryptedEnvelope {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    __issm_bak: BACKUP_ENVELOPE_VERSION,
    kid: backupKeyVersion(key),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
    aad,
  };
}

export function decryptBackupBytes(
  envelope: BackupEncryptedEnvelope,
  key: Buffer,
): Buffer {
  if (envelope.__issm_bak !== BACKUP_ENVELOPE_VERSION) {
    throw new Error("BACKUP_ENVELOPE_VERSION_MISMATCH");
  }
  if (envelope.kid !== backupKeyVersion(key)) {
    throw new Error("BACKUP_KEY_VERSION_MISMATCH");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(envelope.iv, "base64"));
  decipher.setAAD(Buffer.from(envelope.aad, "utf8"));
  decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(envelope.ct, "base64")),
    decipher.final(),
  ]);
}

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function hmacSha256Hex(data: Buffer | string, key: Buffer): string {
  return createHmac("sha256", key).update(data).digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function isBackupEncryptedEnvelope(value: unknown): value is BackupEncryptedEnvelope {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return (
    v.__issm_bak === BACKUP_ENVELOPE_VERSION &&
    typeof v.kid === "string" &&
    typeof v.iv === "string" &&
    typeof v.tag === "string" &&
    typeof v.ct === "string" &&
    typeof v.aad === "string"
  );
}
