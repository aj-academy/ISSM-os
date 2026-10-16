import "server-only";

import { createHash, randomUUID } from "node:crypto";
import {
  DOCUMENT_RECOVERY_MAX_FILE_BYTES,
  DOCUMENT_RECOVERY_ORIGINAL_BUCKET,
  DOCUMENT_RECOVERY_QUARANTINE_BUCKET,
} from "@/lib/data-protection/document-recovery";
import { logger } from "@/lib/logger/logger";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { assertDocumentRecoveryEnabled } from "@/server/services/data-protection/document-recovery-gate";

/**
 * Service-role Storage operations for Phase 4 document quarantine.
 *
 * Invariants:
 * - The original object is only ever read, never deleted or overwritten.
 * - Quarantine objects are never deleted here (failed copies are left for reconciliation).
 */

export type DocumentQuarantineStorageErrorKind =
  | "DOWNLOAD_FAILED"
  | "ORIGINAL_MISSING"
  | "UPLOAD_FAILED"
  | "CHECKSUM_MISMATCH"
  | "ORIGINAL_CHANGED"
  | "FILE_TOO_LARGE"
  | "INVALID_INPUT";

export class DocumentQuarantineStorageError extends Error {
  readonly kind: DocumentQuarantineStorageErrorKind;
  /** True when a quarantine object may exist (caller should flag NEEDS_RECONCILIATION). */
  readonly maybePartial: boolean;

  constructor(
    kind: DocumentQuarantineStorageErrorKind,
    options: { maybePartial?: boolean; cause?: unknown } = {},
  ) {
    super(`Document quarantine storage failure: ${kind}`, { cause: options.cause });
    this.name = "DocumentQuarantineStorageError";
    this.kind = kind;
    this.maybePartial = options.maybePartial ?? false;
  }
}

export type QuarantineCopyResult = {
  recoveryPath: string;
  checksum: string;
  fileSize: number;
  contentType: string;
  etag: string | null;
};

export function sha256Hex(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

type StorageClient = ReturnType<typeof createServiceRoleClient>;

async function downloadObject(
  client: StorageClient,
  bucket: string,
  objectPath: string,
  kind: DocumentQuarantineStorageErrorKind = "DOWNLOAD_FAILED",
): Promise<{ bytes: Buffer; contentType: string }> {
  const { data, error } = await client.storage.from(bucket).download(objectPath);
  if (error || !data) {
    logger.error("Document recovery storage download failed", {
      bucket,
      pathPresent: Boolean(objectPath),
      code: error?.message ?? "EMPTY",
    });
    throw new DocumentQuarantineStorageError(kind, { cause: error });
  }
  const bytes = Buffer.from(await data.arrayBuffer());
  return { bytes, contentType: data.type || "application/octet-stream" };
}

/** Best-effort ETag lookup; returns null when metadata is unavailable. */
async function readObjectEtag(client: StorageClient, bucket: string, objectPath: string) {
  try {
    const slash = objectPath.lastIndexOf("/");
    const folder = slash >= 0 ? objectPath.slice(0, slash) : "";
    const name = slash >= 0 ? objectPath.slice(slash + 1) : objectPath;
    const { data, error } = await client.storage.from(bucket).list(folder, { search: name, limit: 5 });
    if (error || !data) return null;
    const match = data.find((entry) => entry.name === name);
    const meta = match?.metadata as Record<string, unknown> | null | undefined;
    const etag = meta?.eTag ?? meta?.etag;
    return typeof etag === "string" ? etag : null;
  } catch {
    return null;
  }
}

function assertScopedInput(input: {
  institutionId: string;
  recoveryId: string;
  originalBucket: string;
  originalPath: string;
}) {
  if (
    !input.institutionId ||
    !input.recoveryId ||
    !input.originalPath ||
    input.originalBucket !== DOCUMENT_RECOVERY_ORIGINAL_BUCKET ||
    !input.originalPath.startsWith(`${input.institutionId}/`)
  ) {
    throw new DocumentQuarantineStorageError("INVALID_INPUT");
  }
}

/**
 * Copies an Admissions document into the private quarantine bucket and verifies it.
 * The original object is re-read after the copy to prove it was not mutated. It is never deleted.
 */
export async function copyAdmissionDocumentToQuarantine(input: {
  institutionId: string;
  recoveryId: string;
  originalBucket: string;
  originalPath: string;
}): Promise<QuarantineCopyResult> {
  assertDocumentRecoveryEnabled();
  assertScopedInput(input);
  const client = createServiceRoleClient();

  const original = await downloadObject(
    client,
    input.originalBucket,
    input.originalPath,
    "ORIGINAL_MISSING",
  );
  if (original.bytes.byteLength > DOCUMENT_RECOVERY_MAX_FILE_BYTES) {
    throw new DocumentQuarantineStorageError("FILE_TOO_LARGE");
  }
  const checksum = sha256Hex(original.bytes);
  const recoveryPath = `${input.institutionId}/recovery/${input.recoveryId}/${randomUUID()}`;

  const { error: uploadError } = await client.storage
    .from(DOCUMENT_RECOVERY_QUARANTINE_BUCKET)
    .upload(recoveryPath, original.bytes, {
      contentType: original.contentType,
      upsert: false,
    });
  if (uploadError) {
    logger.error("Document quarantine upload failed", { code: uploadError.message });
    // An upload error can still leave an object behind (e.g. timeout after write).
    throw new DocumentQuarantineStorageError("UPLOAD_FAILED", {
      maybePartial: true,
      cause: uploadError,
    });
  }

  // From here on a quarantine object exists; any failure may need reconciliation.
  await verifyQuarantineCopy({
    recoveryBucket: DOCUMENT_RECOVERY_QUARANTINE_BUCKET,
    recoveryPath,
    expectedChecksum: checksum,
  });

  let originalAgain: { bytes: Buffer };
  try {
    originalAgain = await downloadObject(client, input.originalBucket, input.originalPath);
  } catch (error) {
    throw new DocumentQuarantineStorageError("DOWNLOAD_FAILED", {
      maybePartial: true,
      cause: error,
    });
  }
  if (sha256Hex(originalAgain.bytes) !== checksum) {
    throw new DocumentQuarantineStorageError("ORIGINAL_CHANGED", { maybePartial: true });
  }

  const etag = await readObjectEtag(client, input.originalBucket, input.originalPath);

  return {
    recoveryPath,
    checksum,
    fileSize: original.bytes.byteLength,
    contentType: original.contentType,
    etag,
  };
}

/** Re-downloads the quarantine copy and checks its SHA-256 digest. */
export async function verifyQuarantineCopy(input: {
  recoveryBucket: string;
  recoveryPath: string;
  expectedChecksum: string;
}): Promise<{ checksum: string; fileSize: number }> {
  if (
    input.recoveryBucket !== DOCUMENT_RECOVERY_QUARANTINE_BUCKET ||
    !input.recoveryPath ||
    !input.expectedChecksum
  ) {
    throw new DocumentQuarantineStorageError("INVALID_INPUT");
  }
  const client = createServiceRoleClient();
  let copy: { bytes: Buffer };
  try {
    copy = await downloadObject(client, input.recoveryBucket, input.recoveryPath);
  } catch (error) {
    throw new DocumentQuarantineStorageError("DOWNLOAD_FAILED", {
      maybePartial: true,
      cause: error,
    });
  }
  const checksum = sha256Hex(copy.bytes);
  if (checksum !== input.expectedChecksum.toLowerCase()) {
    throw new DocumentQuarantineStorageError("CHECKSUM_MISMATCH", { maybePartial: true });
  }
  return { checksum, fileSize: copy.bytes.byteLength };
}

/**
 * Restore-time destination check. The original object is expected to still exist (Phase 4 never
 * deletes it). If it is missing, it is re-created from the verified quarantine copy using
 * `upsert: false`; an existing object is never overwritten or deleted.
 */
export async function ensureOriginalObjectMatches(input: {
  originalBucket: string;
  originalPath: string;
  recoveryBucket: string;
  recoveryPath: string;
  expectedChecksum: string;
  contentType: string | null;
}): Promise<{ restoredFromQuarantine: boolean }> {
  assertDocumentRecoveryEnabled();
  if (
    input.originalBucket !== DOCUMENT_RECOVERY_ORIGINAL_BUCKET ||
    input.recoveryBucket !== DOCUMENT_RECOVERY_QUARANTINE_BUCKET
  ) {
    throw new DocumentQuarantineStorageError("INVALID_INPUT");
  }
  const client = createServiceRoleClient();
  const expected = input.expectedChecksum.toLowerCase();

  const { data, error } = await client.storage
    .from(input.originalBucket)
    .download(input.originalPath);
  if (data && !error) {
    const bytes = Buffer.from(await data.arrayBuffer());
    if (sha256Hex(bytes) !== expected) {
      throw new DocumentQuarantineStorageError("ORIGINAL_CHANGED");
    }
    return { restoredFromQuarantine: false };
  }

  const copy = await downloadObject(client, input.recoveryBucket, input.recoveryPath);
  if (sha256Hex(copy.bytes) !== expected) {
    throw new DocumentQuarantineStorageError("CHECKSUM_MISMATCH", { maybePartial: true });
  }
  const { error: uploadError } = await client.storage
    .from(input.originalBucket)
    .upload(input.originalPath, copy.bytes, {
      contentType: input.contentType ?? copy.contentType,
      upsert: false,
    });
  if (uploadError) {
    throw new DocumentQuarantineStorageError("UPLOAD_FAILED", { cause: uploadError });
  }
  const verify = await downloadObject(client, input.originalBucket, input.originalPath);
  if (sha256Hex(verify.bytes) !== expected) {
    throw new DocumentQuarantineStorageError("CHECKSUM_MISMATCH", { maybePartial: true });
  }
  return { restoredFromQuarantine: true };
}
