/**
 * Bounded-memory S3-compatible upload/download for encrypted artifact files.
 * Uses custom SigV4 (no AWS SDK). Multipart aborts on failure.
 */

import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import {
  S3_SINGLE_PUT_MAX_BYTES,
  s3AbortMultipartUpload,
  s3CompleteMultipartUpload,
  s3CreateMultipartUpload,
  s3GetObjectToFile,
  s3HeadObject,
  s3PutObjectFromFile,
  s3UploadPart,
  type S3CompatibleConfig,
} from "@/server/services/disaster-recovery/providers/s3-sigv4";

/** AWS requires ≥5 MiB for non-final multipart parts; 8 MiB keeps memory bounded. */
export const S3_MULTIPART_PART_BYTES = 8 * 1024 * 1024;

function isS3MultipartEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const raw = (env.ISSM_BACKUP_S3_MULTIPART_ENABLED ?? "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes";
}

export type FileUploadResult =
  | {
      ok: true;
      remoteKey: string;
      bytes: number;
      sha256: string;
      mode: "SINGLE_PUT_FILE" | "MULTIPART";
      partCount: number;
    }
  | {
      ok: false;
      code:
        | "TOO_LARGE"
        | "MULTIPART_DISABLED"
        | "UPLOAD_FAILED"
        | "REMOTE_VERIFY_FAILED"
        | "LOCAL_INTEGRITY";
      message: string;
    };

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function withRetry<T>(
  fn: () => Promise<T>,
  opts: { maxRetries: number; backoffMs: number },
): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt <= opts.maxRetries; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (attempt === opts.maxRetries) break;
      await sleep(opts.backoffMs * (attempt + 1));
    }
  }
  throw last instanceof Error ? last : new Error("retry exhausted");
}

export async function sha256FileStreaming(filePath: string): Promise<{
  hex: string;
  bytes: number;
}> {
  const hash = createHash("sha256");
  let bytes = 0;
  await pipeline(
    createReadStream(filePath, { highWaterMark: 1024 * 1024 }),
    new Transform({
      transform(chunk, _enc, cb) {
        bytes += chunk.byteLength;
        hash.update(chunk);
        cb();
      },
    }),
  );
  return { hex: hash.digest("hex"), bytes };
}

async function readFileSlice(
  filePath: string,
  offset: number,
  length: number,
): Promise<Buffer> {
  const fh = await open(filePath, "r");
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

/**
 * Upload an already-encrypted artifact file with bounded memory.
 * - ≤64 MiB: single PutObject streamed from disk (hash precomputed in a first pass)
 * - >64 MiB: real S3 multipart when ISSM_BACKUP_S3_MULTIPART_ENABLED; else fail closed
 */
export async function uploadEncryptedArtifactFromFileSafe(input: {
  cfg: S3CompatibleConfig;
  remoteKey: string;
  encryptedPath: string;
  expectedSha256: string;
  env?: Record<string, string | undefined>;
  maxRetries?: number;
  backoffMs?: number;
  partBytes?: number;
  /** Override single-PUT ceiling (tests / specialized hosts only). */
  singlePutMaxBytes?: number;
}): Promise<FileUploadResult> {
  const maxRetries = input.maxRetries ?? 2;
  const backoffMs = input.backoffMs ?? 250;
  const partBytes = input.partBytes ?? S3_MULTIPART_PART_BYTES;
  const singlePutMax = input.singlePutMaxBytes ?? S3_SINGLE_PUT_MAX_BYTES;

  let local: { hex: string; bytes: number };
  try {
    local = await sha256FileStreaming(input.encryptedPath);
  } catch (error) {
    return {
      ok: false,
      code: "LOCAL_INTEGRITY",
      message: error instanceof Error ? error.message : "Unable to hash encrypted file.",
    };
  }
  if (local.hex !== input.expectedSha256) {
    return {
      ok: false,
      code: "LOCAL_INTEGRITY",
      message: "Local ciphertext SHA256 mismatch before upload.",
    };
  }
  if (local.bytes <= 0) {
    return { ok: false, code: "LOCAL_INTEGRITY", message: "Encrypted artifact is empty." };
  }

  if (local.bytes <= singlePutMax) {
    const put = await withRetry(
      async () => {
        const result = await s3PutObjectFromFile(input.cfg, input.remoteKey, input.encryptedPath, {
          payloadSha256Hex: local.hex,
          contentLength: local.bytes,
          maxBytes: singlePutMax,
        });
        if (!result.ok) {
          throw new Error(`PutObject failed (${result.status}): ${result.message}`);
        }
        return result;
      },
      { maxRetries, backoffMs },
    ).catch((error: Error) => ({ ok: false as const, message: error.message }));

    if (!("ok" in put) || put.ok !== true) {
      return {
        ok: false,
        code: "UPLOAD_FAILED",
        message: "message" in put ? put.message : "PutObject failed.",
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
    if (head.contentLength !== null && head.contentLength !== local.bytes) {
      return {
        ok: false,
        code: "REMOTE_VERIFY_FAILED",
        message: `Remote size mismatch: expected ${local.bytes}, got ${head.contentLength}`,
      };
    }
    return {
      ok: true,
      remoteKey: input.remoteKey,
      bytes: local.bytes,
      sha256: local.hex,
      mode: "SINGLE_PUT_FILE",
      partCount: 1,
    };
  }

  if (!isS3MultipartEnabled(input.env ?? process.env)) {
    return {
      ok: false,
      code: "TOO_LARGE",
      message: `Artifact ${local.bytes} bytes exceeds single-PUT limit ${singlePutMax}; multipart disabled (fail closed).`,
    };
  }

  const created = await s3CreateMultipartUpload(input.cfg, input.remoteKey);
  if (!created.ok) {
    return {
      ok: false,
      code: "UPLOAD_FAILED",
      message: `CreateMultipartUpload failed (${created.status}): ${created.message}`,
    };
  }

  const uploadId = created.uploadId;
  const completedParts: Array<{ partNumber: number; etag: string }> = [];

  try {
    let offset = 0;
    let partNumber = 1;
    while (offset < local.bytes) {
      const length = Math.min(partBytes, local.bytes - offset);
      // Enforce AWS ≥5 MiB rule for non-final parts when using production-sized parts.
      if (
        partBytes >= 5 * 1024 * 1024 &&
        length < 5 * 1024 * 1024 &&
        offset + length < local.bytes
      ) {
        throw new Error("Non-final multipart part below 5 MiB AWS minimum.");
      }
      const slice = await readFileSlice(input.encryptedPath, offset, length);
      const uploaded = await withRetry(
        async () => {
          const result = await s3UploadPart(input.cfg, input.remoteKey, uploadId, partNumber, slice);
          if (!result.ok) {
            throw new Error(
              `UploadPart ${partNumber} failed (${result.status}): ${result.message}`,
            );
          }
          return result;
        },
        { maxRetries, backoffMs },
      );
      completedParts.push({ partNumber, etag: uploaded.etag });
      offset += length;
      partNumber += 1;
    }

    const completed = await s3CompleteMultipartUpload(
      input.cfg,
      input.remoteKey,
      uploadId,
      completedParts,
    );
    if (!completed.ok) {
      throw new Error(
        `CompleteMultipartUpload failed (${completed.status}): ${completed.message}`,
      );
    }

    const head = await s3HeadObject(input.cfg, input.remoteKey);
    if (!head.ok) {
      throw new Error(`HeadObject failed after multipart (${head.status}).`);
    }
    if (head.contentLength !== null && head.contentLength !== local.bytes) {
      throw new Error(
        `Remote size mismatch after multipart: expected ${local.bytes}, got ${head.contentLength}`,
      );
    }

    return {
      ok: true,
      remoteKey: input.remoteKey,
      bytes: local.bytes,
      sha256: local.hex,
      mode: "MULTIPART",
      partCount: completedParts.length,
    };
  } catch (error) {
    await s3AbortMultipartUpload(input.cfg, input.remoteKey, uploadId).catch(() => undefined);
    return {
      ok: false,
      code: "UPLOAD_FAILED",
      message: error instanceof Error ? error.message : "Multipart upload failed.",
    };
  }
}

/** Download encrypted object to disk and verify SHA-256 without retaining full Buffer. */
export async function downloadAndVerifyEncryptedArtifact(input: {
  cfg: S3CompatibleConfig;
  remoteKey: string;
  destinationPath: string;
  expectedSha256: string;
  expectedBytes?: number;
}): Promise<
  | { ok: true; bytes: number; sha256: string }
  | { ok: false; code: "NOT_FOUND" | "MISMATCH" | "DOWNLOAD_FAILED"; message: string }
> {
  const head = await s3HeadObject(input.cfg, input.remoteKey);
  if (!head.ok) {
    return {
      ok: false,
      code: head.status === 404 ? "NOT_FOUND" : "DOWNLOAD_FAILED",
      message: `HeadObject failed (${head.status})`,
    };
  }
  if (
    input.expectedBytes !== undefined &&
    head.contentLength !== null &&
    head.contentLength !== input.expectedBytes
  ) {
    return {
      ok: false,
      code: "MISMATCH",
      message: `Remote size mismatch before download: expected ${input.expectedBytes}, got ${head.contentLength}`,
    };
  }

  const got = await s3GetObjectToFile(input.cfg, input.remoteKey, input.destinationPath);
  if (!got.ok) {
    return {
      ok: false,
      code: got.status === 404 ? "NOT_FOUND" : "DOWNLOAD_FAILED",
      message: `GetObject failed (${got.status})`,
    };
  }
  if (got.sha256 !== input.expectedSha256) {
    return { ok: false, code: "MISMATCH", message: "Remote ciphertext SHA256 mismatch." };
  }
  if (input.expectedBytes !== undefined && got.bytes !== input.expectedBytes) {
    return {
      ok: false,
      code: "MISMATCH",
      message: `Downloaded size mismatch: expected ${input.expectedBytes}, got ${got.bytes}`,
    };
  }
  return { ok: true, bytes: got.bytes, sha256: got.sha256 };
}

/** Test helper: copy local file through hash/size checks used by upload path. */
export async function assertEncryptedFileReady(filePath: string, expectedSha256: string) {
  const st = await stat(filePath);
  if (!st.isFile() || st.size <= 0) throw new Error("Encrypted file missing or empty.");
  const digest = await sha256FileStreaming(filePath);
  if (digest.hex !== expectedSha256) throw new Error("Encrypted file SHA256 mismatch.");
  return digest;
}

