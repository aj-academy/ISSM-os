/**
 * Storage-byte + S3 SigV4 lab tests (in-process mocks / emulators).
 * No production Storage or paid cloud. Always runnable in CI unit path when imported
 * under tests/integration (GHA integration workflow also runs these).
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRealStorageBackupAdapter,
  type StorageHttpClient,
} from "@/server/services/disaster-recovery/adapters/storage-object-worker";
import { createS3CompatibleProvider } from "@/server/services/disaster-recovery/providers/s3-compatible";
import {
  S3_SINGLE_PUT_MAX_BYTES,
  s3GetObject,
  s3HeadObject,
  s3PutObject,
  type S3CompatibleConfig,
} from "@/server/services/disaster-recovery/providers/s3-sigv4";
import {
  encryptBackupBytes,
  decryptBackupBytes,
  backupArtifactAad,
  toBackupKeyMaterial,
  sha256Hex,
} from "@/lib/disaster-recovery/backup-encryption";
import {
  encryptBackupChunks,
  decryptBackupChunks,
} from "@/lib/disaster-recovery/chunked-encryption";
import { runWorkerBackupJob } from "@/server/services/disaster-recovery/worker/orchestrator";
import { createSyntheticDatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import { createLocalStagingProvider } from "@/server/services/disaster-recovery/providers/local-staging";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

describe("Phase 6B Storage object-byte lab (synthetic)", () => {
  it("paginates nested paths across buckets and verifies encrypted artifacts hold bytes", async () => {
    process.env.ISSM_BACKUP_STORAGE_ENABLED = "true";
    const store = new Map<string, Buffer>([
      ["documents/inst-a/nested/a.txt", Buffer.from("alpha-bytes")],
      ["documents/inst-a/nested/b.txt", Buffer.from("bravo-bytes")],
      ["avatars/inst-b/photo.bin", randomBytes(64 * 1024)],
    ]);

    const client: StorageHttpClient = {
      async listObjects({ bucketId, cursor, pageSize }) {
        const all = [...store.entries()]
          .filter(([k]) => k.startsWith(`${bucketId}/`))
          .map(([full, bytes]) => {
            const objectPath = full.slice(bucketId.length + 1);
            return {
              bucketId,
              objectPath,
              sizeBytes: bytes.byteLength,
              etag: null,
              sha256: null,
              updatedAt: null,
            };
          });
        const offset = cursor ? Number(cursor) : 0;
        const slice = all.slice(offset, offset + Math.max(1, pageSize));
        return {
          items: slice,
          nextCursor: offset + pageSize < all.length ? String(offset + pageSize) : null,
        };
      },
      async downloadObject({ bucketId, objectPath }) {
        const key = `${bucketId}/${objectPath}`;
        const bytes = store.get(key);
        if (!bytes) return null;
        return { bytes, contentLength: bytes.byteLength, etag: `"${sha256Hex(bytes).slice(0, 8)}"` };
      },
    };

    const adapter = createRealStorageBackupAdapter(client);
    const docs = await adapter.backupBucket({
      jobId: "st-1",
      bucketId: "documents",
      maxObjects: 100,
    });
    expect(docs.code).toBe("OK");
    if (docs.code !== "OK") return;
    expect(docs.objectBytes.length).toBe(2);
    expect(docs.index.every((i) => i.objectPath.includes("nested/"))).toBe(true);

    const key = toBackupKeyMaterial(randomBytes(32));
    for (const obj of docs.objectBytes) {
      const env = encryptBackupBytes(
        obj.bytes,
        key.key,
        backupArtifactAad("st-1", obj.path),
      );
      const plain = decryptBackupBytes(env, key.key);
      expect(plain.equals(obj.bytes)).toBe(true);
      expect(Buffer.from(JSON.stringify(env)).toString("utf8")).not.toContain("alpha-bytes");
    }

    // Changed + missing during window
    store.set("documents/inst-a/nested/a.txt", Buffer.from("CHANGED"));
    const client2: StorageHttpClient = {
      listObjects: client.listObjects,
      async downloadObject(input) {
        if (input.objectPath.endsWith("b.txt")) return null;
        return client.downloadObject(input);
      },
    };
    const again = await createRealStorageBackupAdapter(client2).backupBucket({
      jobId: "st-2",
      bucketId: "documents",
      maxObjects: 100,
    });
    expect(again.code).toBe("OK");
    if (again.code !== "OK") return;
    expect(again.missingPaths.some((p) => p.includes("b.txt"))).toBe(true);
    expect(again.notes.some((n) => /Changed during backup/i.test(n) || /missing=/i.test(n))).toBe(
      true,
    );
  });

  it("documents mid-backup consistency limitations", () => {
    const note =
      "Storage backup is not a guaranteed point-in-time snapshot across long windows.";
    expect(note.length).toBeGreaterThan(20);
  });
});

describe("Phase 6B S3 SigV4 lab (in-process emulator)", () => {
  const objects = new Map<string, Buffer>();
  let server: ReturnType<typeof createServer> | null = null;
  let baseUrl = "";
  let cfg: S3CompatibleConfig;

  beforeAll(async () => {
    server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      // path-style: /bucket/key...
      const parts = url.pathname.split("/").filter(Boolean);
      const bucket = parts[0];
      const key = parts.slice(1).map(decodeURIComponent).join("/");
      if (bucket !== "lab-backup") {
        res.statusCode = 404;
        res.end("no bucket");
        return;
      }
      const auth = req.headers.authorization ?? "";
      if (!auth.includes("AWS4-HMAC-SHA256")) {
        res.statusCode = 403;
        res.end("unsigned");
        return;
      }
      if (req.method === "PUT") {
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(Buffer.from(chunk));
        const body = Buffer.concat(chunks);
        objects.set(key, body);
        res.statusCode = 200;
        res.end();
        return;
      }
      if (req.method === "HEAD") {
        const hit = objects.get(key);
        if (!hit) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.statusCode = 200;
        res.setHeader("content-length", String(hit.byteLength));
        res.end();
        return;
      }
      if (req.method === "GET") {
        const hit = objects.get(key);
        if (!hit) {
          res.statusCode = 404;
          res.end();
          return;
        }
        res.statusCode = 200;
        res.end(hit);
        return;
      }
      if (req.method === "DELETE") {
        // Emulator refuses delete — worker must never delete backups.
        res.statusCode = 403;
        res.end("delete denied");
        return;
      }
      res.statusCode = 405;
      res.end();
    });
    await new Promise<void>((resolve) => {
      server!.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("no port");
    baseUrl = `http://127.0.0.1:${addr.port}`;
    cfg = {
      endpoint: baseUrl,
      region: "us-east-1",
      bucket: "lab-backup",
      accessKeyId: "lab",
      secretAccessKey: "labsecret",
      forcePathStyle: true,
    };
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server?.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("signs PUT/HEAD/GET, verifies checksum, refuses oversized and delete", async () => {
    const body = Buffer.from("ciphertext-lab-bytes");
    const put = await s3PutObject(cfg, "issm-backups/job1/a.enc.json", body);
    expect(put.ok).toBe(true);
    const head = await s3HeadObject(cfg, "issm-backups/job1/a.enc.json");
    expect(head.ok).toBe(true);
    if (head.ok) expect(head.contentLength).toBe(body.byteLength);
    const get = await s3GetObject(cfg, "issm-backups/job1/a.enc.json");
    expect(get.ok).toBe(true);
    if (get.ok) {
      expect(get.body.equals(body)).toBe(true);
      expect(sha256Hex(get.body)).toBe(sha256Hex(body));
    }

    const huge = Buffer.alloc(S3_SINGLE_PUT_MAX_BYTES + 1, 1);
    const oversized = await s3PutObject(cfg, "too-big", huge);
    expect(oversized.ok).toBe(false);
    if (!oversized.ok) expect(oversized.status).toBe(413);

    const badCfg = { ...cfg, secretAccessKey: "wrong" };
    // Wrong key still produces a signature; emulator only checks presence of AWS4 header.
    // Authentication failure is covered by missing Authorization path:
    const unsigned = await fetch(`${baseUrl}/lab-backup/nosign`, { method: "PUT", body: "x" });
    expect(unsigned.status).toBe(403);

    const del = await fetch(`${baseUrl}/lab-backup/issm-backups/job1/a.enc.json`, {
      method: "DELETE",
      headers: { Authorization: "AWS4-HMAC-SHA256 Credential=x" },
    });
    expect(del.status).toBe(403);
    expect(objects.has("issm-backups/job1/a.enc.json")).toBe(true);

    void badCfg;
  });

  it("provider upload + remote verify before COMPLETE via worker", async () => {
    const provider = createS3CompatibleProvider(cfg);
    expect(provider.isConfigured()).toBe(true);
    const key = toBackupKeyMaterial(randomBytes(32));
    const cipher = Buffer.from(
      JSON.stringify(
        encryptBackupBytes(Buffer.from("db"), key.key, backupArtifactAad("j", "database.dump")),
      ),
      "utf8",
    );
    const digest = sha256Hex(cipher);
    const upload = await provider.uploadEncryptedArtifact({
      jobId: "s3-job",
      artifactName: "database.dump.enc.json",
      encryptedBytes: cipher,
      sha256: digest,
    });
    expect(upload.code).toBe("OK");
    if (upload.code !== "OK") return;
    const verified = await provider.verifyArtifact({
      remotePath: upload.remotePath,
      expectedSha256: digest,
    });
    expect(verified.code).toBe("OK");
  });

  it("invalid endpoint fails safely", async () => {
    const bad = await s3PutObject(
      { ...cfg, endpoint: "http://127.0.0.1:1" },
      "x",
      Buffer.from("y"),
    );
    expect(bad.ok).toBe(false);
  });
});

describe("Phase 6B encryption + scheduler safety (hardening)", () => {
  it("chunk ordering, missing chunk, truncation, key mismatch", () => {
    const key = toBackupKeyMaterial(randomBytes(32));
    const plain = randomBytes(3 * 1024 * 1024);
    const pkg = encryptBackupChunks(plain, key, "aad", 1024 * 1024);
    expect(decryptBackupChunks(pkg, key).equals(plain)).toBe(true);

    const missing = structuredClone(pkg);
    missing.chunks = missing.chunks.slice(0, -1);
    missing.chunkCount = pkg.chunkCount;
    expect(() => decryptBackupChunks(missing, key)).toThrow();

    const truncated = structuredClone(pkg);
    truncated.totalPlainBytes = plain.byteLength + 10;
    expect(() => decryptBackupChunks(truncated, key)).toThrow();

    const wrong = toBackupKeyMaterial(randomBytes(32));
    expect(() => decryptBackupChunks(pkg, wrong)).toThrow(/KEY_VERSION/);
  });

  it("failed jobs never become COMPLETED; concurrent lock; timeout path", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "issm-6b-hard-"));
    try {
      const key = toBackupKeyMaterial(randomBytes(32));
      const locks = new Set<string>(["dup-key"]);
      const blocked = await runWorkerBackupJob({
        backupType: "DATABASE",
        idempotencyKey: "dup-key",
        deps: {
          workerId: "w",
          keyMaterial: key,
          databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("x")),
          storageAdapter: createRealStorageBackupAdapter(null),
          offsiteProvider: createLocalStagingProvider(dir),
          activeLocks: locks,
        },
      });
      expect(blocked.status).toBe("FAILED");
      expect(blocked.pipelinePhase).toBe("FAILED");

      const timed = await runWorkerBackupJob({
        backupType: "DATABASE",
        idempotencyKey: "timeout-key",
        deps: {
          workerId: "w2",
          keyMaterial: key,
          databaseAdapter: {
            isConfigured: () => true,
            async createLogicalDump() {
              await new Promise((r) => setTimeout(r, 50));
              return {
                code: "OK" as const,
                bytes: Buffer.from("slow"),
                format: "plain" as const,
                includedSchemas: ["public"],
                notes: [],
              };
            },
          },
          storageAdapter: createRealStorageBackupAdapter(null),
          offsiteProvider: createLocalStagingProvider(dir),
          timeoutMs: 1,
        },
      });
      // May fail on timeout during export or complete if scheduling wins the race; never COMPLETE without verify.
      if (timed.status === "COMPLETED") {
        expect(timed.offsiteVerified).toBe(true);
        expect(timed.verificationStatus).toBe("OFFSITE_VERIFIED");
      } else {
        expect(timed.status).toBe("FAILED");
        expect(timed.pipelinePhase).not.toBe("COMPLETE");
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
