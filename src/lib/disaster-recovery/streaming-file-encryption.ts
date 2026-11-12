/**
 * Phase 6B+ disk-backed streaming AES-256-GCM for large backup artifacts.
 *
 * Format: issm-bak-stream-v1 (explicitly versioned; coexists with issm-bak-v1 envelopes).
 * Memory: processes fixed-size chunks only — does not load the full plaintext into RAM.
 *
 * Layout (binary):
 *   magic[4]="ISBM"
 *   version[1]=1
 *   headerLen[u16be]
 *   headerJson (utf8): { format, kid, aad, plainSha256, totalPlainBytes }
 *   iv[12]
 *   ciphertext...
 *   tag[16]
 *
 * Plaintext cleanup after encrypt is best-effort unlink; OS/filesystem may leave
 * recoverable remnants — document and prefer encrypted volumes for staging.
 */

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { open, rename, unlink, writeFile, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import {
  backupKeyVersion,
  sha256Hex,
  type BackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";

export const BACKUP_STREAM_FORMAT = "issm-bak-stream-v1" as const;
export const BACKUP_STREAM_MAGIC = Buffer.from("ISBM");
export const BACKUP_STREAM_VERSION = 1;
export const DEFAULT_STREAM_CHUNK_BYTES = 1024 * 1024; // 1 MiB

export type StreamingBackupHeader = {
  format: typeof BACKUP_STREAM_FORMAT;
  kid: string;
  aad: string;
  plainSha256: string;
  totalPlainBytes: number;
};

export type StreamingEncryptResult = {
  format: typeof BACKUP_STREAM_FORMAT;
  outputPath: string;
  header: StreamingBackupHeader;
  /** SHA-256 of the complete artifact file (header + iv + ciphertext + tag). */
  artifactSha256: string;
  encryptedBytes: number;
};

function assertKey(keyMaterial: BackupKeyMaterial) {
  if (!keyMaterial?.key || keyMaterial.key.byteLength !== 32) {
    throw new Error("BACKUP_STREAM_BAD_KEY");
  }
}

async function sha256File(filePath: string, chunkBytes = DEFAULT_STREAM_CHUNK_BYTES): Promise<{
  hex: string;
  bytes: number;
}> {
  const hash = createHash("sha256");
  let bytes = 0;
  await pipeline(
    createReadStream(filePath, { highWaterMark: chunkBytes }),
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

/**
 * Encrypt a plaintext file to an atomic `.enc` artifact using streaming AES-256-GCM.
 * Partial outputs are written to `*.partial` and removed on failure.
 */
export async function encryptBackupFileStream(input: {
  plaintextPath: string;
  outputPath: string;
  keyMaterial: BackupKeyMaterial;
  aad: string;
  chunkBytes?: number;
}): Promise<StreamingEncryptResult> {
  assertKey(input.keyMaterial);
  const chunkBytes = input.chunkBytes ?? DEFAULT_STREAM_CHUNK_BYTES;
  const partialPath = `${input.outputPath}.partial`;

  await unlink(partialPath).catch(() => undefined);

  const plainMeta = await sha256File(input.plaintextPath, chunkBytes);
  const header: StreamingBackupHeader = {
    format: BACKUP_STREAM_FORMAT,
    kid: input.keyMaterial.keyVersion || backupKeyVersion(input.keyMaterial.key),
    aad: input.aad,
    plainSha256: plainMeta.hex,
    totalPlainBytes: plainMeta.bytes,
  };
  const headerJson = Buffer.from(JSON.stringify(header), "utf8");
  if (headerJson.byteLength > 0xffff) {
    throw new Error("BACKUP_STREAM_HEADER_TOO_LARGE");
  }

  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", input.keyMaterial.key, iv);
  cipher.setAAD(Buffer.from(input.aad, "utf8"));

  const out = createWriteStream(partialPath);
  const preamble = Buffer.alloc(4 + 1 + 2);
  BACKUP_STREAM_MAGIC.copy(preamble, 0);
  preamble.writeUInt8(BACKUP_STREAM_VERSION, 4);
  preamble.writeUInt16BE(headerJson.byteLength, 5);

  await new Promise<void>((resolve, reject) => {
    out.write(preamble, (err) => (err ? reject(err) : resolve()));
  });
  await new Promise<void>((resolve, reject) => {
    out.write(headerJson, (err) => (err ? reject(err) : resolve()));
  });
  await new Promise<void>((resolve, reject) => {
    out.write(iv, (err) => (err ? reject(err) : resolve()));
  });

  try {
    await pipeline(
      createReadStream(input.plaintextPath, { highWaterMark: chunkBytes }),
      new Transform({
        transform(chunk, _enc, cb) {
          try {
            cb(null, cipher.update(chunk));
          } catch (error) {
            cb(error as Error);
          }
        },
        flush(cb) {
          try {
            const finalCt = cipher.final();
            const tag = cipher.getAuthTag();
            this.push(Buffer.concat([finalCt, tag]));
            cb();
          } catch (error) {
            cb(error as Error);
          }
        },
      }),
      out,
    );
  } catch (error) {
    await unlink(partialPath).catch(() => undefined);
    throw error;
  }

  await rename(partialPath, input.outputPath);
  const artifactMeta = await sha256File(input.outputPath, chunkBytes);

  return {
    format: BACKUP_STREAM_FORMAT,
    outputPath: input.outputPath,
    header,
    artifactSha256: artifactMeta.hex,
    encryptedBytes: artifactMeta.bytes,
  };
}

/**
 * Decrypt a streaming backup artifact to a plaintext file (atomic `.partial` then rename).
 */
export async function decryptBackupFileStream(input: {
  encryptedPath: string;
  outputPath: string;
  keyMaterial: BackupKeyMaterial;
  chunkBytes?: number;
}): Promise<{ plainSha256: string; totalPlainBytes: number }> {
  assertKey(input.keyMaterial);
  const chunkBytes = input.chunkBytes ?? DEFAULT_STREAM_CHUNK_BYTES;
  const partialPath = `${input.outputPath}.partial`;
  await unlink(partialPath).catch(() => undefined);

  const fh = await open(input.encryptedPath, "r");
  try {
    const magic = Buffer.alloc(4);
    await fh.read(magic, 0, 4, 0);
    if (!magic.equals(BACKUP_STREAM_MAGIC)) {
      throw new Error("BACKUP_STREAM_BAD_MAGIC");
    }
    const verBuf = Buffer.alloc(1);
    await fh.read(verBuf, 0, 1, 4);
    if (verBuf.readUInt8(0) !== BACKUP_STREAM_VERSION) {
      throw new Error("BACKUP_STREAM_VERSION_MISMATCH");
    }
    const lenBuf = Buffer.alloc(2);
    await fh.read(lenBuf, 0, 2, 5);
    const headerLen = lenBuf.readUInt16BE(0);
    const headerBuf = Buffer.alloc(headerLen);
    await fh.read(headerBuf, 0, headerLen, 7);
    const header = JSON.parse(headerBuf.toString("utf8")) as StreamingBackupHeader;
    if (header.format !== BACKUP_STREAM_FORMAT) {
      throw new Error("BACKUP_STREAM_FORMAT_MISMATCH");
    }
    if (header.kid !== (input.keyMaterial.keyVersion || backupKeyVersion(input.keyMaterial.key))) {
      throw new Error("BACKUP_KEY_VERSION_MISMATCH");
    }

    const iv = Buffer.alloc(12);
    await fh.read(iv, 0, 12, 7 + headerLen);
    const fileStat = await fh.stat();
    const tagOffset = fileStat.size - 16;
    const cipherStart = 7 + headerLen + 12;
    if (tagOffset < cipherStart) {
      throw new Error("BACKUP_STREAM_TRUNCATED");
    }
    const tag = Buffer.alloc(16);
    await fh.read(tag, 0, 16, tagOffset);

    const decipher = createDecipheriv("aes-256-gcm", input.keyMaterial.key, iv);
    decipher.setAAD(Buffer.from(header.aad, "utf8"));
    decipher.setAuthTag(tag);

    const out = createWriteStream(partialPath);
    const plainHash = createHash("sha256");
    let plainBytes = 0;
    let offset = cipherStart;

    try {
      while (offset < tagOffset) {
        const toRead = Math.min(chunkBytes, tagOffset - offset);
        const buf = Buffer.alloc(toRead);
        const { bytesRead } = await fh.read(buf, 0, toRead, offset);
        if (bytesRead <= 0) break;
        const slice = buf.subarray(0, bytesRead);
        const pt = decipher.update(slice);
        plainBytes += pt.byteLength;
        plainHash.update(pt);
        await new Promise<void>((resolve, reject) => {
          out.write(pt, (err) => (err ? reject(err) : resolve()));
        });
        offset += bytesRead;
      }
      const finalPt = decipher.final();
      plainBytes += finalPt.byteLength;
      plainHash.update(finalPt);
      await new Promise<void>((resolve, reject) => {
        out.write(finalPt, (err) => (err ? reject(err) : resolve()));
      });
      await new Promise<void>((resolve, reject) => {
        out.end((err: Error | null | undefined) => (err ? reject(err) : resolve()));
      });
    } catch (error) {
      out.destroy();
      await unlink(partialPath).catch(() => undefined);
      throw error;
    }

    const digest = plainHash.digest("hex");
    if (digest !== header.plainSha256 || plainBytes !== header.totalPlainBytes) {
      await unlink(partialPath).catch(() => undefined);
      throw new Error("BACKUP_STREAM_PLAINTEXT_INTEGRITY_MISMATCH");
    }

    await rename(partialPath, input.outputPath);
    return { plainSha256: digest, totalPlainBytes: plainBytes };
  } finally {
    await fh.close();
  }
}

/** Best-effort plaintext cleanup. Not a secure wipe guarantee on all filesystems. */
export async function bestEffortUnlinkPlaintext(filePath: string): Promise<{
  removed: boolean;
  limitation: string;
}> {
  try {
    await unlink(filePath);
    return {
      removed: true,
      limitation:
        "unlink is best-effort; SSD/NTFS may retain recoverable remnants until overwritten.",
    };
  } catch {
    return {
      removed: false,
      limitation: "Failed to unlink plaintext; operator must securely delete staging files.",
    };
  }
}

export async function writeStreamingArtifactManifest(input: {
  manifestPath: string;
  encryptResult: StreamingEncryptResult;
  jobId: string;
  sourcePlaintextPath: string;
}): Promise<void> {
  const body = {
    version: 1,
    format: BACKUP_STREAM_FORMAT,
    jobId: input.jobId,
    createdAt: new Date().toISOString(),
    artifact: {
      path: path.basename(input.encryptResult.outputPath),
      encryptedBytes: input.encryptResult.encryptedBytes,
      artifactSha256: input.encryptResult.artifactSha256,
      kid: input.encryptResult.header.kid,
      aad: input.encryptResult.header.aad,
      plainSha256: input.encryptResult.header.plainSha256,
      totalPlainBytes: input.encryptResult.header.totalPlainBytes,
    },
    sourcePlaintextPath: path.basename(input.sourcePlaintextPath),
    physicalPurgeAuthorized: false,
  };
  const json = `${JSON.stringify(body, null, 2)}\n`;
  const partial = `${input.manifestPath}.partial`;
  await writeFile(partial, json, "utf8");
  await rename(partial, input.manifestPath);
}

export async function readStreamingArtifactManifest(manifestPath: string): Promise<{
  artifactSha256: string;
  plainSha256: string;
  kid: string;
}> {
  const raw = await readFile(manifestPath, "utf8");
  const parsed = JSON.parse(raw) as {
    artifact?: { artifactSha256?: string; plainSha256?: string; kid?: string };
  };
  const artifactSha256 = parsed.artifact?.artifactSha256;
  const plainSha256 = parsed.artifact?.plainSha256;
  const kid = parsed.artifact?.kid;
  if (!artifactSha256 || !plainSha256 || !kid) {
    throw new Error("BACKUP_STREAM_MANIFEST_INVALID");
  }
  return { artifactSha256, plainSha256, kid };
}

export async function verifyEncryptedArtifactSha256(
  encryptedPath: string,
  expectedArtifactSha256: string,
): Promise<boolean> {
  const st = await stat(encryptedPath);
  if (!st.isFile() || st.size < 4 + 1 + 2 + 12 + 16) return false;
  const { hex } = await sha256File(encryptedPath);
  return hex === expectedArtifactSha256;
}

export { sha256Hex };
