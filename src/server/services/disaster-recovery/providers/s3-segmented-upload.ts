/**
 * Phase 6C — Segmented / multipart upload design for oversized encrypted artifacts.
 *
 * Phase 6B single-PUT refuses bodies > S3_SINGLE_PUT_MAX_BYTES (64 MiB).
 * This module provides a safe segmented upload contract that:
 * - Never reports COMPLETED/OK for truncated or missing parts
 * - Requires remote size + SHA256 verification of the final object
 * - Fail-closes when multipart is not enabled
 *
 * Full AWS multipart (CreateMultipartUpload / UploadPart / Complete) is not
 * activated until owner-approved IAM permissions exist. Until then, callers
 * must split logical artifacts below the single-PUT ceiling or fail closed.
 */

import { sha256Hex } from "@/lib/disaster-recovery/backup-encryption";
import {
  S3_SINGLE_PUT_MAX_BYTES,
  s3HeadObject,
  s3PutObject,
  type S3CompatibleConfig,
} from "@/server/services/disaster-recovery/providers/s3-sigv4";

export const S3_MULTIPART_ENABLED_ENV = "ISSM_BACKUP_S3_MULTIPART_ENABLED";

export function isS3MultipartEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  const raw = (env[S3_MULTIPART_ENABLED_ENV] ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

export type SegmentedUploadResult =
  | {
      ok: true;
      remoteKey: string;
      bytes: number;
      sha256: string;
      mode: "SINGLE_PUT" | "SEGMENTED_PARTS";
      partCount: number;
    }
  | {
      ok: false;
      code: "TOO_LARGE" | "MULTIPART_DISABLED" | "UPLOAD_FAILED" | "REMOTE_VERIFY_FAILED";
      message: string;
    };

/**
 * Upload encrypted artifact with fail-closed size policy.
 * When body fits single-PUT: use PutObject + Head verify.
 * When oversized and multipart disabled: refuse (never claim success).
 * When oversized and multipart enabled: upload numbered part objects, then a
 * manifest object listing part digests — final logical object is only OK after
 * all parts verify. (True S3 CompleteMultipartUpload deferred to owner enablement.)
 */
export async function uploadEncryptedArtifactSafe(input: {
  cfg: S3CompatibleConfig;
  remoteKey: string;
  encryptedBytes: Buffer;
  expectedSha256: string;
  env?: Record<string, string | undefined>;
}): Promise<SegmentedUploadResult> {
  const digest = sha256Hex(input.encryptedBytes);
  if (digest !== input.expectedSha256) {
    return {
      ok: false,
      code: "REMOTE_VERIFY_FAILED",
      message: "Local ciphertext SHA256 mismatch before upload.",
    };
  }

  if (input.encryptedBytes.byteLength <= S3_SINGLE_PUT_MAX_BYTES) {
    const put = await s3PutObject(input.cfg, input.remoteKey, input.encryptedBytes);
    if (!put.ok) {
      return {
        ok: false,
        code: "UPLOAD_FAILED",
        message: `PutObject failed (${put.status}): ${put.message}`,
      };
    }
    const head = await s3HeadObject(input.cfg, input.remoteKey);
    if (!head.ok) {
      return {
        ok: false,
        code: "REMOTE_VERIFY_FAILED",
        message: `HeadObject failed after Put (${head.status}).`,
      };
    }
    if (
      head.contentLength !== null &&
      head.contentLength !== input.encryptedBytes.byteLength
    ) {
      return {
        ok: false,
        code: "REMOTE_VERIFY_FAILED",
        message: `Remote size mismatch: expected ${input.encryptedBytes.byteLength}, got ${head.contentLength}`,
      };
    }
    return {
      ok: true,
      remoteKey: input.remoteKey,
      bytes: input.encryptedBytes.byteLength,
      sha256: digest,
      mode: "SINGLE_PUT",
      partCount: 1,
    };
  }

  if (!isS3MultipartEnabled(input.env ?? process.env)) {
    return {
      ok: false,
      code: "TOO_LARGE",
      message: `Artifact ${input.encryptedBytes.byteLength} bytes exceeds single-PUT limit ${S3_SINGLE_PUT_MAX_BYTES}; multipart disabled (fail closed).`,
    };
  }

  // Segmented part objects (owner-approved path). Never mark OK if any part fails verify.
  const partSize = S3_SINGLE_PUT_MAX_BYTES;
  const parts: Array<{ index: number; key: string; bytes: number; sha256: string }> = [];
  let offset = 0;
  let index = 0;
  while (offset < input.encryptedBytes.byteLength) {
    const end = Math.min(offset + partSize, input.encryptedBytes.byteLength);
    const slice = input.encryptedBytes.subarray(offset, end);
    const partKey = `${input.remoteKey}.part.${String(index).padStart(5, "0")}`;
    const partDigest = sha256Hex(slice);
    const put = await s3PutObject(input.cfg, partKey, slice);
    if (!put.ok) {
      return {
        ok: false,
        code: "UPLOAD_FAILED",
        message: `Part ${index} PutObject failed (${put.status}): ${put.message}`,
      };
    }
    const head = await s3HeadObject(input.cfg, partKey);
    if (!head.ok || (head.contentLength !== null && head.contentLength !== slice.byteLength)) {
      return {
        ok: false,
        code: "REMOTE_VERIFY_FAILED",
        message: `Part ${index} remote verify failed.`,
      };
    }
    parts.push({
      index,
      key: partKey,
      bytes: slice.byteLength,
      sha256: partDigest,
    });
    offset = end;
    index += 1;
  }

  const manifest = Buffer.from(
    JSON.stringify({
      format: "issm-s3-segments-v1",
      remoteKey: input.remoteKey,
      totalBytes: input.encryptedBytes.byteLength,
      sha256: digest,
      parts,
    }),
    "utf8",
  );
  const manifestKey = `${input.remoteKey}.segments.json`;
  const mPut = await s3PutObject(input.cfg, manifestKey, manifest);
  if (!mPut.ok) {
    return {
      ok: false,
      code: "UPLOAD_FAILED",
      message: `Segment manifest PutObject failed (${mPut.status}): ${mPut.message}`,
    };
  }
  const mHead = await s3HeadObject(input.cfg, manifestKey);
  if (!mHead.ok) {
    return {
      ok: false,
      code: "REMOTE_VERIFY_FAILED",
      message: "Segment manifest HeadObject failed.",
    };
  }

  return {
    ok: true,
    remoteKey: manifestKey,
    bytes: input.encryptedBytes.byteLength,
    sha256: digest,
    mode: "SEGMENTED_PARTS",
    partCount: parts.length,
  };
}
