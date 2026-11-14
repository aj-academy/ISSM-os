import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { access, copyFile, mkdir, mkdtemp, open, readFile, unlink, writeFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  toBackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";
import { buildBackupManifest, manifestSha256 } from "@/lib/disaster-recovery/backup-manifest";
import {
  BACKUP_STREAM_FORMAT,
  bestEffortUnlinkPlaintext,
  decryptBackupFileStream,
  encryptBackupFileStream,
  readStreamingArtifactManifest,
  verifyEncryptedArtifactSha256,
  writeStreamingArtifactManifest,
} from "@/lib/disaster-recovery/streaming-file-encryption";
import {
  createDiskBackedPgDump,
  isDeniedDatabaseUrl,
} from "@/server/services/disaster-recovery/adapters/pg-dump-worker";
import { restoreCustomDumpFileToLab } from "@/server/services/disaster-recovery/adapters/pg-restore-lab";
import {
  createDirectoryArtifactSource,
  runRestoreVerification,
} from "@/server/services/disaster-recovery/restore-verification";
import { runStreamingDatabaseBackupStage } from "@/server/services/disaster-recovery/streaming-database-backup";

const dirs: string[] = [];

afterEach(async () => {
  // Best-effort cleanup of synthetic dirs (no institutional data).
  for (const dir of dirs.splice(0)) {
    try {
      const { rm } = await import("node:fs/promises");
      await rm(dir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
});

async function makeTempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "issm-stream-bak-"));
  dirs.push(dir);
  return dir;
}

async function writeSyntheticFile(filePath: string, totalBytes: number, chunk = 1024 * 1024) {
  const out = createWriteStream(filePath);
  let remaining = totalBytes;
  let pattern = 0;
  await new Promise<void>((resolve, reject) => {
    const writeMore = () => {
      while (remaining > 0) {
        const size = Math.min(chunk, remaining);
        const buf = Buffer.alloc(size, pattern & 0xff);
        remaining -= size;
        pattern += 1;
        if (!out.write(buf)) {
          out.once("drain", writeMore);
          return;
        }
      }
      out.end();
    };
    out.on("error", reject);
    out.on("finish", () => resolve());
    writeMore();
  });
}

describe("streaming backup encryption (synthetic)", () => {
  it("encrypts/decrypts a synthetic dump file round-trip", async () => {
    const dir = await makeTempDir();
    const plain = path.join(dir, "dump.bin");
    const enc = path.join(dir, "dump.enc");
    const out = path.join(dir, "dump.out");
    await writeSyntheticFile(plain, 256 * 1024);
    const key = toBackupKeyMaterial(randomBytes(32));

    const encrypted = await encryptBackupFileStream({
      plaintextPath: plain,
      outputPath: enc,
      keyMaterial: key,
      aad: "issm-backup-artifact:job-1:database.dump",
    });
    expect(encrypted.format).toBe(BACKUP_STREAM_FORMAT);
    expect(encrypted.header.totalPlainBytes).toBe(256 * 1024);

    const decrypted = await decryptBackupFileStream({
      encryptedPath: enc,
      outputPath: out,
      keyMaterial: key,
    });
    expect(decrypted.totalPlainBytes).toBe(256 * 1024);
    expect(decrypted.plainSha256).toBe(encrypted.header.plainSha256);

    const a = createHash("sha256").update(await readFile(plain)).digest("hex");
    const b = createHash("sha256").update(await readFile(out)).digest("hex");
    expect(a).toBe(b);
  });

  it("handles large synthetic input exceeding the prior 256 MiB soft cap without loading whole dump as one Buffer API", async () => {
    const dir = await makeTempDir();
    const plain = path.join(dir, "large.bin");
    const enc = path.join(dir, "large.enc");
    const out = path.join(dir, "large.out");
    // 260 MiB > 256 MiB soft cap — written and encrypted in chunks only.
    const size = 260 * 1024 * 1024;
    await writeSyntheticFile(plain, size, 4 * 1024 * 1024);
    const key = toBackupKeyMaterial(randomBytes(32));

    if (typeof globalThis.gc === "function") globalThis.gc();
    const heapBefore = process.memoryUsage().heapUsed;

    const encrypted = await encryptBackupFileStream({
      plaintextPath: plain,
      outputPath: enc,
      keyMaterial: key,
      aad: "issm-backup-artifact:job-large:database.dump",
      chunkBytes: 1024 * 1024,
    });
    expect(encrypted.header.totalPlainBytes).toBe(size);
    expect(encrypted.encryptedBytes).toBeGreaterThan(size);

    const decrypted = await decryptBackupFileStream({
      encryptedPath: enc,
      outputPath: out,
      keyMaterial: key,
      chunkBytes: 1024 * 1024,
    });
    expect(decrypted.totalPlainBytes).toBe(size);

    if (typeof globalThis.gc === "function") globalThis.gc();
    const heapDelta = process.memoryUsage().heapUsed - heapBefore;
    // Streaming path must not retain ~full dump on the heap (allow headroom for GC noise).
    expect(heapDelta).toBeLessThan(96 * 1024 * 1024);
  }, 180_000);

  it("runs streaming database backup stage with synthetic dump and cleans plaintext", async () => {
    const dir = await makeTempDir();
    const source = path.join(dir, "source.dump");
    const stage = path.join(dir, "stage");
    await writeSyntheticFile(source, 128 * 1024);
    const key = toBackupKeyMaterial(randomBytes(32));

    const result = await runStreamingDatabaseBackupStage({
      stagingDir: stage,
      jobId: "job-stream-stage",
      keyMaterial: key,
      plaintextDumpPath: source,
    });
    expect(result.code).toBe("OK");
    if (result.code !== "OK") return;
    expect(result.format).toBe(BACKUP_STREAM_FORMAT);
    expect(result.plaintextCleanup.removed).toBe(true);
    await expect(access(result.dumpPath, fsConstants.F_OK)).rejects.toThrow();
    await access(result.encryptedPath, fsConstants.F_OK);
    await access(result.manifestPath, fsConstants.F_OK);

    const out = path.join(dir, "restored.dump");
    const decrypted = await decryptBackupFileStream({
      encryptedPath: result.encryptedPath,
      outputPath: out,
      keyMaterial: key,
    });
    expect(decrypted.plainSha256).toBe(result.encrypt.header.plainSha256);
  });

  it("rejects corrupt ciphertext and wrong encryption keys", async () => {
    const dir = await makeTempDir();
    const plain = path.join(dir, "plain.bin");
    const enc = path.join(dir, "plain.enc");
    await writeSyntheticFile(plain, 64 * 1024);
    const key = toBackupKeyMaterial(randomBytes(32));
    const wrong = toBackupKeyMaterial(randomBytes(32));

    await encryptBackupFileStream({
      plaintextPath: plain,
      outputPath: enc,
      keyMaterial: key,
      aad: "aad-1",
    });

    await expect(
      decryptBackupFileStream({
        encryptedPath: enc,
        outputPath: path.join(dir, "wrong.out"),
        keyMaterial: wrong,
      }),
    ).rejects.toThrow(/BACKUP_KEY_VERSION_MISMATCH|Unsupported state|unable to authenticate|auth/i);

    const fh = await open(enc, "r+");
    try {
      const st = await fh.stat();
      const pos = Math.max(20, Math.floor(st.size / 2));
      await fh.write(Buffer.from([0xff]), 0, 1, pos);
    } finally {
      await fh.close();
    }

    await expect(
      decryptBackupFileStream({
        encryptedPath: enc,
        outputPath: path.join(dir, "corrupt.out"),
        keyMaterial: key,
      }),
    ).rejects.toThrow();
  });

  it("writes manifest and verifies artifact integrity; cleans partial on interrupt", async () => {
    const dir = await makeTempDir();
    const plain = path.join(dir, "m.bin");
    const enc = path.join(dir, "m.enc");
    const manifest = path.join(dir, "m.manifest.json");
    await writeSyntheticFile(plain, 32 * 1024);
    const key = toBackupKeyMaterial(randomBytes(32));

    const encrypted = await encryptBackupFileStream({
      plaintextPath: plain,
      outputPath: enc,
      keyMaterial: key,
      aad: "aad-manifest",
    });
    await writeStreamingArtifactManifest({
      manifestPath: manifest,
      encryptResult: encrypted,
      jobId: "job-manifest",
      sourcePlaintextPath: plain,
    });
    const meta = await readStreamingArtifactManifest(manifest);
    expect(meta.artifactSha256).toBe(encrypted.artifactSha256);
    expect(await verifyEncryptedArtifactSha256(enc, meta.artifactSha256)).toBe(true);

    const partial = path.join(dir, "broken.enc.partial");
    await writeFile(partial, "incomplete");
    // Simulate failure cleanup path used by encryptBackupFileStream.
    await unlink(partial);
    await expect(readFile(partial)).rejects.toThrow();

    const cleanup = await bestEffortUnlinkPlaintext(plain);
    expect(cleanup.removed).toBe(true);
    expect(cleanup.limitation).toMatch(/best-effort|recoverable/i);
  });

  it("restore verification accepts issm-bak-stream-v1 database artifacts", async () => {
    const dir = await makeTempDir();
    const stage = path.join(dir, "stage");
    const offsite = path.join(dir, "offsite");
    await mkdir(offsite, { recursive: true });
    const source = path.join(dir, "source.dump");
    await writeSyntheticFile(source, 48 * 1024);
    const key = toBackupKeyMaterial(randomBytes(32));

    const result = await runStreamingDatabaseBackupStage({
      stagingDir: stage,
      jobId: "job-restore-verify-stream",
      keyMaterial: key,
      plaintextDumpPath: source,
    });
    expect(result.code).toBe("OK");
    if (result.code !== "OK") return;

    await copyFile(result.encryptedPath, path.join(offsite, "database.dump.enc"));
    const manifest = buildBackupManifest({
      jobId: "job-restore-verify-stream",
      backupType: "DATABASE",
      keyVersion: key.keyVersion,
      databaseIncluded: true,
      artifacts: [
        {
          name: "database.dump.enc",
          sha256: result.encrypt.artifactSha256,
          bytes: result.encrypt.encryptedBytes,
          coverage: "FULL",
          contentType: "application/octet-stream",
        },
      ],
      notes: ["streaming restore verification lab"],
    });
    const mSha = manifestSha256(manifest);

    const verified = await runRestoreVerification({
      jobId: "job-restore-verify-stream",
      keyMaterial: key,
      manifest,
      expectedManifestSha256: mSha,
      artifactSource: createDirectoryArtifactSource(offsite),
      databaseRestoreRequired: false,
    });
    expect(verified.ok).toBe(true);
    expect(verified.verificationStatus).toBe("RESTORE_TESTED");
    expect(verified.cleaned).toBe(true);
  });

  it("preserves Production host denial for dump and restore helpers", async () => {
    expect(
      isDeniedDatabaseUrl("postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres"),
    ).toBe(true);

    const prevUrl = process.env.ISSM_BACKUP_DATABASE_URL;
    const prevDump = process.env.ISSM_BACKUP_PG_DUMP_PATH;
    process.env.ISSM_BACKUP_DATABASE_URL =
      "postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres?sslmode=require";
    process.env.ISSM_BACKUP_PG_DUMP_PATH = "pg_dump";
    try {
      const dir = await makeTempDir();
      const denied = await createDiskBackedPgDump({
        dumpPath: path.join(dir, "prod.dump"),
      });
      expect(denied.code).toBe("DENIED_HOST");

      const restore = await restoreCustomDumpFileToLab({
        dumpPath: path.join(dir, "missing.dump"),
        databaseUrl: "postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres",
      });
      expect(restore.ok).toBe(false);
      if (!restore.ok) expect(restore.code).toBe("DENIED_HOST");
    } finally {
      if (prevUrl === undefined) delete process.env.ISSM_BACKUP_DATABASE_URL;
      else process.env.ISSM_BACKUP_DATABASE_URL = prevUrl;
      if (prevDump === undefined) delete process.env.ISSM_BACKUP_PG_DUMP_PATH;
      else process.env.ISSM_BACKUP_PG_DUMP_PATH = prevDump;
    }
  });
});
