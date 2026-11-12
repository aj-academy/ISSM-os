import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm, writeFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toBackupKeyMaterial } from "@/lib/disaster-recovery/backup-encryption";
import {
  decryptBackupFileStream,
  encryptBackupFileStream,
} from "@/lib/disaster-recovery/streaming-file-encryption";
import { createSyntheticDatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import { createRealStorageBackupAdapter } from "@/server/services/disaster-recovery/adapters/storage-object-worker";
import { createS3CompatibleProvider } from "@/server/services/disaster-recovery/providers/s3-compatible";
import {
  downloadAndVerifyEncryptedArtifact,
  uploadEncryptedArtifactFromFileSafe,
} from "@/server/services/disaster-recovery/providers/s3-file-upload";
import {
  s3AbortMultipartUpload,
  s3CreateMultipartUpload,
  type S3CompatibleConfig,
} from "@/server/services/disaster-recovery/providers/s3-sigv4";
import { runWorkerBackupJob } from "@/server/services/disaster-recovery/worker/orchestrator";

type StoredObject = { body: Buffer; etag: string };

const dirs: string[] = [];
const originalFetch = globalThis.fetch;

afterEach(async () => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  delete process.env.ISSM_BACKUP_S3_MULTIPART_ENABLED;
});

async function tempDir() {
  const dir = await mkdtemp(path.join(tmpdir(), "issm-s3-stream-"));
  dirs.push(dir);
  return dir;
}

async function writeFileBytes(filePath: string, bytes: number) {
  const out = createWriteStream(filePath);
  let remaining = bytes;
  await new Promise<void>((resolve, reject) => {
    const writeMore = () => {
      while (remaining > 0) {
        const size = Math.min(64 * 1024, remaining);
        remaining -= size;
        if (!out.write(Buffer.alloc(size, 0x5a))) {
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

function installMockS3(store: Map<string, StoredObject>) {
  const uploads = new Map<string, { key: string; parts: Map<number, Buffer> }>();

  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const method = (init?.method ?? "GET").toUpperCase();
    const keyPath = decodeURIComponent(url.pathname.replace(/^\/b\//, ""));
    const uploadId = url.searchParams.get("uploadId");
    const partNumber = url.searchParams.get("partNumber");
    const hasUploads = url.searchParams.has("uploads");

    const readBody = async (): Promise<Buffer> => {
      if (!init?.body) return Buffer.alloc(0);
      if (init.body instanceof Uint8Array) return Buffer.from(init.body);
      if (typeof init.body === "string") return Buffer.from(init.body);
      if (typeof (init.body as ReadableStream).getReader === "function") {
        const reader = (init.body as ReadableStream).getReader();
        const chunks: Buffer[] = [];
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(Buffer.from(value));
        }
        return Buffer.concat(chunks);
      }
      return Buffer.alloc(0);
    };

    if (method === "POST" && hasUploads) {
      const id = `upload-${randomBytes(4).toString("hex")}`;
      uploads.set(id, { key: keyPath, parts: new Map() });
      return new Response(
        `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
        { status: 200 },
      );
    }

    if (method === "PUT" && uploadId && partNumber) {
      const session = uploads.get(uploadId);
      if (!session) return new Response("NoSuchUpload", { status: 404 });
      const body = await readBody();
      session.parts.set(Number(partNumber), body);
      const etag = createHash("md5").update(body).digest("hex");
      return new Response(null, { status: 200, headers: { etag: `"${etag}"` } });
    }

    if (method === "POST" && uploadId) {
      const session = uploads.get(uploadId);
      if (!session) return new Response("NoSuchUpload", { status: 404 });
      const parts = [...session.parts.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([, b]) => b);
      const body = Buffer.concat(parts);
      const etag = createHash("md5").update(body).digest("hex");
      store.set(session.key, { body, etag });
      uploads.delete(uploadId);
      return new Response("<CompleteMultipartUploadResult/>", { status: 200 });
    }

    if (method === "DELETE" && uploadId) {
      uploads.delete(uploadId);
      return new Response(null, { status: 204 });
    }

    if (method === "PUT") {
      const body = await readBody();
      const etag = createHash("md5").update(body).digest("hex");
      store.set(keyPath, { body, etag });
      return new Response(null, { status: 200, headers: { etag: `"${etag}"` } });
    }

    if (method === "HEAD") {
      const obj = store.get(keyPath);
      if (!obj) return new Response(null, { status: 404 });
      return new Response(null, {
        status: 200,
        headers: {
          "content-length": String(obj.body.byteLength),
          etag: `"${obj.etag}"`,
        },
      });
    }

    if (method === "GET") {
      const obj = store.get(keyPath);
      if (!obj) return new Response("missing", { status: 404 });
      return new Response(new Uint8Array(obj.body), {
        status: 200,
        headers: { "content-length": String(obj.body.byteLength) },
      });
    }

    return new Response("unexpected", { status: 500 });
  }) as typeof fetch;

  return uploads;
}

const cfg: S3CompatibleConfig = {
  endpoint: "https://s3.mock.local",
  region: "auto",
  bucket: "b",
  accessKeyId: "AKIATEST",
  secretAccessKey: "secret-test-value",
  forcePathStyle: true,
};

describe("S3 streaming/multipart encrypted artifact upload", () => {
  it("uploads encrypted file via single-PUT from disk", async () => {
    const dir = await tempDir();
    const plain = path.join(dir, "plain.bin");
    const enc = path.join(dir, "plain.bin.enc");
    await writeFileBytes(plain, 256 * 1024);
    const key = toBackupKeyMaterial(randomBytes(32));
    const encrypted = await encryptBackupFileStream({
      plaintextPath: plain,
      outputPath: enc,
      keyMaterial: key,
      aad: "aad-s3-1",
    });

    const store = new Map<string, StoredObject>();
    installMockS3(store);

    const uploaded = await uploadEncryptedArtifactFromFileSafe({
      cfg,
      remoteKey: "issm-backups/job1/database.dump.enc",
      encryptedPath: enc,
      expectedSha256: encrypted.artifactSha256,
    });
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    expect(uploaded.mode).toBe("SINGLE_PUT_FILE");
    expect(store.has("issm-backups/job1/database.dump.enc")).toBe(true);
  });

  it("multipart uploads when over single-PUT ceiling and multipart enabled", async () => {
    const dir = await tempDir();
    const enc = path.join(dir, "multi.enc");
    await writeFileBytes(enc, 180 * 1024);
    const digest = createHash("sha256").update(await readFile(enc)).digest("hex");
    const store = new Map<string, StoredObject>();
    installMockS3(store);
    process.env.ISSM_BACKUP_S3_MULTIPART_ENABLED = "1";

    const uploaded = await uploadEncryptedArtifactFromFileSafe({
      cfg,
      remoteKey: "issm-backups/job2/multi.enc",
      encryptedPath: enc,
      expectedSha256: digest,
      singlePutMaxBytes: 64 * 1024,
      partBytes: 64 * 1024,
      env: { ISSM_BACKUP_S3_MULTIPART_ENABLED: "1" },
    });
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    expect(uploaded.mode).toBe("MULTIPART");
    expect(uploaded.partCount).toBeGreaterThan(1);
    expect(store.get("issm-backups/job2/multi.enc")?.body.byteLength).toBe(180 * 1024);
  });

  it("aborts multipart upload on failure and cleans upload session", async () => {
    const store = new Map<string, StoredObject>();
    const uploads = installMockS3(store);
    const baseFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input, init) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input.href : (input as Request).url,
      );
      if ((init?.method ?? "GET").toUpperCase() === "PUT" && url.searchParams.get("partNumber")) {
        return new Response("fail", { status: 500 });
      }
      return baseFetch(input, init);
    }) as typeof fetch;

    const dir = await tempDir();
    const enc = path.join(dir, "abort.enc");
    await writeFileBytes(enc, 120 * 1024);
    const digest = createHash("sha256").update(await readFile(enc)).digest("hex");

    const result = await uploadEncryptedArtifactFromFileSafe({
      cfg,
      remoteKey: "issm-backups/job-abort/big.enc",
      encryptedPath: enc,
      expectedSha256: digest,
      singlePutMaxBytes: 32 * 1024,
      partBytes: 32 * 1024,
      env: { ISSM_BACKUP_S3_MULTIPART_ENABLED: "1" },
      maxRetries: 0,
    });
    expect(result.ok).toBe(false);
    expect(uploads.size).toBe(0);

    // Explicit abort API remains healthy for orphaned sessions.
    const created = await s3CreateMultipartUpload(cfg, "issm-backups/job-abort/orphan.enc");
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const aborted = await s3AbortMultipartUpload(
      cfg,
      "issm-backups/job-abort/orphan.enc",
      created.uploadId,
    );
    expect(aborted.ok).toBe(true);
    expect(uploads.size).toBe(0);
  });

  it("rejects local integrity mismatch and corrupt remote objects", async () => {
    const dir = await tempDir();
    const enc = path.join(dir, "a.enc");
    await writeFile(enc, Buffer.alloc(2048, 7));
    const store = new Map<string, StoredObject>();
    installMockS3(store);

    const badLocal = await uploadEncryptedArtifactFromFileSafe({
      cfg,
      remoteKey: "issm-backups/job3/a.enc",
      encryptedPath: enc,
      expectedSha256: "0".repeat(64),
    });
    expect(badLocal.ok).toBe(false);
    if (!badLocal.ok) expect(badLocal.code).toBe("LOCAL_INTEGRITY");

    const digest = createHash("sha256").update(await readFile(enc)).digest("hex");
    const ok = await uploadEncryptedArtifactFromFileSafe({
      cfg,
      remoteKey: "issm-backups/job3/a.enc",
      encryptedPath: enc,
      expectedSha256: digest,
    });
    expect(ok.ok).toBe(true);

    store.set("issm-backups/job3/a.enc", {
      body: Buffer.alloc(2048, 9),
      etag: "deadbeef",
    });
    const dest = path.join(dir, "down.enc");
    const verified = await downloadAndVerifyEncryptedArtifact({
      cfg,
      remoteKey: "issm-backups/job3/a.enc",
      destinationPath: dest,
      expectedSha256: digest,
    });
    expect(verified.ok).toBe(false);
    if (!verified.ok) expect(verified.code).toBe("MISMATCH");
  });

  it("provider FromFile upload + verify + decrypt round-trip; wrong key rejected", async () => {
    const dir = await tempDir();
    const plain = path.join(dir, "db.dump");
    const enc = path.join(dir, "db.dump.enc");
    const restored = path.join(dir, "db.out");
    await writeFile(plain, Buffer.from("SYNTHETIC-CUSTOM-DUMP-BYTES"));
    const key = toBackupKeyMaterial(randomBytes(32));
    const wrong = toBackupKeyMaterial(randomBytes(32));
    const encrypted = await encryptBackupFileStream({
      plaintextPath: plain,
      outputPath: enc,
      keyMaterial: key,
      aad: "issm-backup-artifact:job-s3:database.dump",
    });

    const store = new Map<string, StoredObject>();
    installMockS3(store);
    const provider = createS3CompatibleProvider(cfg);
    const upload = await provider.uploadEncryptedArtifactFromFile!({
      jobId: "job-s3",
      artifactName: "database.dump.enc",
      encryptedPath: enc,
      sha256: encrypted.artifactSha256,
    });
    expect(upload.code).toBe("OK");
    if (upload.code !== "OK") return;

    const verified = await provider.verifyArtifact({
      remotePath: upload.remotePath,
      expectedSha256: upload.sha256,
    });
    expect(verified.code).toBe("OK");

    const down = path.join(dir, "remote.enc");
    const downloaded = await downloadAndVerifyEncryptedArtifact({
      cfg,
      remoteKey: upload.remotePath,
      destinationPath: down,
      expectedSha256: upload.sha256,
      expectedBytes: upload.bytes,
    });
    expect(downloaded.ok).toBe(true);

    await decryptBackupFileStream({
      encryptedPath: down,
      outputPath: restored,
      keyMaterial: key,
    });
    expect(await readFile(restored, "utf8")).toBe("SYNTHETIC-CUSTOM-DUMP-BYTES");

    await expect(
      decryptBackupFileStream({
        encryptedPath: down,
        outputPath: path.join(dir, "wrong.out"),
        keyMaterial: wrong,
      }),
    ).rejects.toThrow(/BACKUP_KEY_VERSION_MISMATCH|authenticate|Unsupported state|auth/i);
  });

  it("worker streaming path uploads to S3_COMPATIBLE via FromFile", async () => {
    const streamRoot = await tempDir();
    const store = new Map<string, StoredObject>();
    installMockS3(store);
    const key = toBackupKeyMaterial(randomBytes(32));
    const provider = createS3CompatibleProvider(cfg);

    const job = await runWorkerBackupJob({
      backupType: "DATABASE",
      idempotencyKey: "s3-stream-worker-1",
      deps: {
        workerId: "w-s3-stream",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("WORKER-STREAM-DUMP")),
        storageAdapter: createRealStorageBackupAdapter(null),
        offsiteProvider: provider,
        streamingDatabase: {
          enabled: true,
          stagingRoot: streamRoot,
          preferDiskBackedDump: false,
        },
      },
    });
    expect(job.status).toBe("COMPLETED");
    expect(job.artifacts[0]?.name).toBe("database.dump.enc");
    expect(store.size).toBeGreaterThan(0);
    const stagingDump = path.join(
      streamRoot,
      job.id.replace(/[^a-zA-Z0-9._-]/g, "_"),
      "stream-db",
      "database.dump",
    );
    await expect(stat(stagingDump)).rejects.toThrow();
  });

  it("refuses oversized file upload when multipart disabled", async () => {
    const dir = await tempDir();
    const enc = path.join(dir, "claim-big.enc");
    await writeFile(enc, Buffer.alloc(8 * 1024, 1));
    const digest = createHash("sha256").update(await readFile(enc)).digest("hex");
    installMockS3(new Map());

    const result = await uploadEncryptedArtifactFromFileSafe({
      cfg,
      remoteKey: "issm-backups/job4/big.enc",
      encryptedPath: enc,
      expectedSha256: digest,
      singlePutMaxBytes: 4 * 1024,
      env: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("TOO_LARGE");
  });
});
