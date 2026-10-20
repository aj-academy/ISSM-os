/**
 * Phase 6B chunked AES-256-GCM for large backup artifacts.
 * Each chunk has a unique nonce. Manifest binds chunk digests.
 */

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import {
  BACKUP_ENVELOPE_VERSION,
  backupKeyVersion,
  sha256Hex,
  type BackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";

export const BACKUP_CHUNK_FORMAT = "issm-bak-chunks-v1" as const;
export const DEFAULT_BACKUP_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MiB

export type BackupChunkEnvelope = {
  __issm_bak: typeof BACKUP_ENVELOPE_VERSION;
  format: typeof BACKUP_CHUNK_FORMAT;
  kid: string;
  index: number;
  iv: string;
  tag: string;
  ct: string;
  aad: string;
  plainSha256: string;
};

export type BackupChunkPackage = {
  format: typeof BACKUP_CHUNK_FORMAT;
  kid: string;
  aadPrefix: string;
  chunkCount: number;
  totalPlainBytes: number;
  chunks: BackupChunkEnvelope[];
  packageSha256: string;
};

export function encryptBackupChunks(
  plaintext: Buffer,
  keyMaterial: BackupKeyMaterial,
  aadPrefix: string,
  chunkBytes = DEFAULT_BACKUP_CHUNK_BYTES,
): BackupChunkPackage {
  const chunks: BackupChunkEnvelope[] = [];
  let offset = 0;
  let index = 0;
  while (offset < plaintext.byteLength) {
    const end = Math.min(offset + chunkBytes, plaintext.byteLength);
    const slice = plaintext.subarray(offset, end);
    const aad = `${aadPrefix}:chunk:${index}`;
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", keyMaterial.key, iv);
    cipher.setAAD(Buffer.from(aad, "utf8"));
    const ct = Buffer.concat([cipher.update(slice), cipher.final()]);
    chunks.push({
      __issm_bak: BACKUP_ENVELOPE_VERSION,
      format: BACKUP_CHUNK_FORMAT,
      kid: keyMaterial.keyVersion,
      index,
      iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
      ct: ct.toString("base64"),
      aad,
      plainSha256: sha256Hex(slice),
    });
    offset = end;
    index += 1;
  }
  const pkg: Omit<BackupChunkPackage, "packageSha256"> = {
    format: BACKUP_CHUNK_FORMAT,
    kid: keyMaterial.keyVersion,
    aadPrefix,
    chunkCount: chunks.length,
    totalPlainBytes: plaintext.byteLength,
    chunks,
  };
  const serialized = Buffer.from(JSON.stringify(pkg), "utf8");
  return { ...pkg, packageSha256: sha256Hex(serialized) };
}

export function decryptBackupChunks(
  pkg: BackupChunkPackage,
  keyMaterial: BackupKeyMaterial,
): Buffer {
  if (pkg.format !== BACKUP_CHUNK_FORMAT) {
    throw new Error("BACKUP_CHUNK_FORMAT_MISMATCH");
  }
  if (pkg.kid !== keyMaterial.keyVersion || pkg.kid !== backupKeyVersion(keyMaterial.key)) {
    throw new Error("BACKUP_KEY_VERSION_MISMATCH");
  }
  const ordered = [...pkg.chunks].sort((a, b) => a.index - b.index);
  if (ordered.length !== pkg.chunkCount) {
    throw new Error("BACKUP_CHUNK_COUNT_MISMATCH");
  }
  const parts: Buffer[] = [];
  for (let i = 0; i < ordered.length; i += 1) {
    const chunk = ordered[i];
    if (!chunk || chunk.index !== i) {
      throw new Error("BACKUP_CHUNK_INDEX_MISMATCH");
    }
    const decipher = createDecipheriv(
      "aes-256-gcm",
      keyMaterial.key,
      Buffer.from(chunk.iv, "base64"),
    );
    decipher.setAAD(Buffer.from(chunk.aad, "utf8"));
    decipher.setAuthTag(Buffer.from(chunk.tag, "base64"));
    const plain = Buffer.concat([
      decipher.update(Buffer.from(chunk.ct, "base64")),
      decipher.final(),
    ]);
    if (sha256Hex(plain) !== chunk.plainSha256) {
      throw new Error("BACKUP_CHUNK_PLAIN_DIGEST_MISMATCH");
    }
    parts.push(plain);
  }
  const out = Buffer.concat(parts);
  if (out.byteLength !== pkg.totalPlainBytes) {
    throw new Error("BACKUP_CHUNK_SIZE_MISMATCH");
  }
  return out;
}
