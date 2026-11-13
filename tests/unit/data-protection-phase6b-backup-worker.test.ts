import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  canAdvancePipeline,
  assertAdvancePipeline,
} from "@/lib/disaster-recovery/backup-pipeline";
import {
  backupArtifactAad,
  decryptBackupBytes,
  encryptBackupBytes,
  parseBackupEncryptionKey,
  toBackupKeyMaterial,
  sha256Hex,
} from "@/lib/disaster-recovery/backup-encryption";
import {
  decryptBackupChunks,
  encryptBackupChunks,
} from "@/lib/disaster-recovery/chunked-encryption";
import { createSyntheticDatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import {
  createRealStorageBackupAdapter,
  type StorageHttpClient,
} from "@/server/services/disaster-recovery/adapters/storage-object-worker";
import {
  isDeniedDatabaseUrl,
  preflightPgDump,
} from "@/server/services/disaster-recovery/adapters/pg-dump-worker";
import { createLocalStagingProvider } from "@/server/services/disaster-recovery/providers/local-staging";
import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";
import {
  assertWorkerMayRun,
  isBackupScheduleEnabled,
  isBackupWorkerEnabled,
  SUGGESTED_BACKUP_SCHEDULES,
} from "@/server/services/disaster-recovery/worker/scheduler";
import {
  createInMemoryHeartbeatStore,
  DEFAULT_WORKER_STALE_MS,
} from "@/server/services/disaster-recovery/worker/heartbeat";
import {
  detectStaleRunningJobs,
  runWorkerBackupJob,
  type WorkerJobRecord,
} from "@/server/services/disaster-recovery/worker/orchestrator";
import { parseDrCenterEnabledFlag } from "@/lib/disaster-recovery/dr-center-flag";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration6b = read(
  "supabase/migrations/20261022100000_data_protection_phase6b_backup_worker_metadata.sql",
);

const stagingDirs: string[] = [];

afterEach(async () => {
  for (const dir of stagingDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
  delete process.env.ISSM_BACKUP_WORKER_ENABLED;
  delete process.env.ISSM_BACKUP_SCHEDULE_ENABLED;
  delete process.env.ISSM_BACKUP_STORAGE_ENABLED;
  delete process.env.ISSM_BACKUP_PG_DUMP_PATH;
  delete process.env.ISSM_BACKUP_DATABASE_URL;
  delete process.env.ISSM_BACKUP_STREAMING_DATABASE;
  delete process.env.VERCEL;
});

async function staging() {
  const dir = await mkdtemp(path.join(tmpdir(), "issm-6b-"));
  stagingDirs.push(dir);
  return dir;
}

describe("Phase 6B backup worker & offsite", () => {
  it("migration is review-only and separates verification statuses", () => {
    expect(migration6b).toContain("Phase 6B");
    expect(migration6b).toContain("verification_status");
    expect(migration6b).toContain("BACKUP_COMPLETED");
    expect(migration6b).toContain("OFFSITE_VERIFIED");
    expect(migration6b).toContain("RESTORE_TESTED");
    expect(migration6b).toContain("data_protection_backup_worker_heartbeats");
    expect(migration6b).toContain("force row level security");
    expect(migration6b).not.toMatch(/\btruncate\b/i);
    expect(migration6b).not.toMatch(/delete from public\.admission/i);
  });

  it("pipeline advances safely and never completes from FAILED", () => {
    expect(canAdvancePipeline("START", "PREFLIGHT")).toBe(true);
    expect(canAdvancePipeline("PREFLIGHT", "DATABASE_EXPORT")).toBe(true);
    expect(canAdvancePipeline("DATABASE_EXPORT", "ENCRYPT")).toBe(true);
    expect(canAdvancePipeline("UPLOAD", "REMOTE_VERIFY")).toBe(true);
    expect(canAdvancePipeline("REMOTE_VERIFY", "COMPLETE")).toBe(true);
    expect(canAdvancePipeline("COMPLETE", "FAILED")).toBe(false);
    expect(() => assertAdvancePipeline("FAILED", "COMPLETE")).toThrow(/CONFLICT/);
  });

  it("feature flags and scheduler default OFF", () => {
    expect(parseDrCenterEnabledFlag(undefined)).toBe(false);
    expect(isBackupWorkerEnabled({})).toBe(false);
    expect(isBackupScheduleEnabled({})).toBe(false);
    expect(SUGGESTED_BACKUP_SCHEDULES.length).toBeGreaterThanOrEqual(4);
    expect(
      assertWorkerMayRun({ confirmToken: "RUN_BACKUP", env: {} }).ok,
    ).toBe(false);
    expect(
      assertWorkerMayRun({
        confirmToken: "RUN_BACKUP",
        env: {
          ISSM_BACKUP_WORKER_ENABLED: "true",
          ISSM_BACKUP_SCHEDULE_ENABLED: "true",
          VERCEL: "1",
        },
      }).ok,
    ).toBe(false);
  });

  it("denies production database host fragments", () => {
    expect(
      isDeniedDatabaseUrl("postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres"),
    ).toBe(true);
    expect(isDeniedDatabaseUrl("postgresql://x@127.0.0.1:5432/lab")).toBe(false);
  });

  it("chunked encryption round-trips and rejects wrong key / corrupt ciphertext", () => {
    const key = toBackupKeyMaterial(randomBytes(32));
    const plain = randomBytes(9 * 1024 * 1024);
    const pkg = encryptBackupChunks(plain, key, "aad-prefix", 1024 * 1024);
    expect(pkg.chunkCount).toBeGreaterThan(1);
    expect(decryptBackupChunks(pkg, key).equals(plain)).toBe(true);

    const other = toBackupKeyMaterial(randomBytes(32));
    expect(() => decryptBackupChunks(pkg, other)).toThrow(/KEY_VERSION/);

    const corrupt = structuredClone(pkg);
    corrupt.chunks[0]!.ct = Buffer.from("nope").toString("base64");
    expect(() => decryptBackupChunks(corrupt, key)).toThrow();
  });

  it("single-envelope encrypt still works for small artifacts", () => {
    const key = randomBytes(32);
    const aad = backupArtifactAad("job", "db");
    const env = encryptBackupBytes(Buffer.from("hello"), key, aad);
    expect(decryptBackupBytes(env, key).toString("utf8")).toBe("hello");
  });

  it("runs full worker pipeline with local staging (synthetic DB)", async () => {
    const dir = await staging();
    const key = toBackupKeyMaterial(randomBytes(32));
    const locks = new Set<string>();
    const job = await runWorkerBackupJob({
      backupType: "DATABASE",
      idempotencyKey: "lab-db-1-unique-key",
      deps: {
        workerId: "worker-lab-1",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(
          Buffer.from("SYNTHETIC-PG-DUMP"),
        ),
        storageAdapter: createRealStorageBackupAdapter({
          async listObjects() {
            return { items: [], nextCursor: null };
          },
          async downloadObject() {
            return null;
          },
        }),
        offsiteProvider: createLocalStagingProvider(dir),
        activeLocks: locks,
      },
    });
    expect(job.status).toBe("COMPLETED");
    expect(job.pipelinePhase).toBe("COMPLETE");
    expect(job.verificationStatus).toBe("OFFSITE_VERIFIED");
    expect(job.offsiteVerified).toBe(true);
    expect(job.restoreReadiness).toBe("UNKNOWN"); // never auto RESTORE_TESTED
    expect(job.databaseExportStatus).toBe("OK");
    expect(job.artifactCount).toBeGreaterThan(0);

    const files = await readdir(path.join(dir, job.id));
    expect(files.some((f) => f.endsWith(".enc.json"))).toBe(true);
    const cipher = await readFile(path.join(dir, job.id, files[0]!));
    expect(cipher.toString("utf8")).not.toContain("SYNTHETIC-PG-DUMP");
  });

  it("fails closed when offsite not configured (no false COMPLETE)", async () => {
    const key = toBackupKeyMaterial(randomBytes(32));
    const job = await runWorkerBackupJob({
      backupType: "DATABASE",
      idempotencyKey: "lab-offsite-missing",
      deps: {
        workerId: "w2",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("x")),
        storageAdapter: createRealStorageBackupAdapter(null),
        offsiteProvider: createNotConfiguredProvider(),
      },
    });
    expect(job.status).toBe("FAILED");
    expect(job.pipelinePhase).toBe("FAILED");
    expect(job.verificationStatus).toBe("NOT_VERIFIED");
  });

  it("prevents concurrent workers with same idempotency key", async () => {
    const dir = await staging();
    const key = toBackupKeyMaterial(randomBytes(32));
    const locks = new Set<string>(["same-key-concurrent"]);
    const job = await runWorkerBackupJob({
      backupType: "DATABASE",
      idempotencyKey: "same-key-concurrent",
      deps: {
        workerId: "w3",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("x")),
        storageAdapter: createRealStorageBackupAdapter(null),
        offsiteProvider: createLocalStagingProvider(dir),
        activeLocks: locks,
      },
    });
    expect(job.status).toBe("FAILED");
    expect(job.errorClass).toBe("CONCURRENT_JOB");
  });

  it("storage-byte adapter paginates, checksums, detects missing and changed objects", async () => {
    process.env.ISSM_BACKUP_STORAGE_ENABLED = "true";
    const objects = new Map<string, Buffer>([
      ["a.txt", Buffer.from("aaa")],
      ["nested/b.txt", Buffer.from("bbb")],
    ]);
    let listPass = 0;
    const client: StorageHttpClient = {
      async listObjects({ cursor, pageSize }) {
        listPass += 1;
        const all = [...objects.entries()].map(([objectPath, bytes]) => ({
          bucketId: "documents",
          objectPath,
          // Intentionally wrong size on second object to simulate change window
          sizeBytes: objectPath === "nested/b.txt" ? 999 : bytes.byteLength,
          etag: null,
          sha256: null,
          updatedAt: null,
        }));
        const offset = cursor ? Number(cursor) : 0;
        const slice = all.slice(offset, offset + pageSize);
        const next =
          offset + pageSize < all.length ? String(offset + pageSize) : null;
        return { items: slice, nextCursor: next };
      },
      async downloadObject({ objectPath }) {
        if (objectPath === "missing.txt") return null;
        const bytes = objects.get(objectPath);
        if (!bytes) return null;
        return { bytes, contentLength: bytes.byteLength, etag: '"e"' };
      },
    };
    // Inject a missing path by listing an extra object that download cannot find
    const origList = client.listObjects.bind(client);
    client.listObjects = async (input) => {
      const page = await origList(input);
      if (!input.cursor) {
        page.items.push({
          bucketId: "documents",
          objectPath: "missing.txt",
          sizeBytes: 1,
          etag: null,
          sha256: null,
          updatedAt: null,
        });
      }
      return page;
    };

    const adapter = createRealStorageBackupAdapter(client);
    expect(adapter.isConfigured()).toBe(true);
    const result = await adapter.backupBucket({
      jobId: "s1",
      bucketId: "documents",
      maxObjects: 100,
    });
    expect(result.code).toBe("OK");
    if (result.code !== "OK") return;
    expect(result.objectBytes.length).toBe(2);
    expect(result.missingPaths).toContain("documents/missing.txt");
    expect(result.notes.some((n) => /Changed during backup/i.test(n))).toBe(true);
    expect(listPass).toBeGreaterThanOrEqual(1);
    expect(result.objectBytes[0]!.sha256).toBe(sha256Hex(Buffer.from("aaa")));
  });

  it("storage adapter stays off when flag OFF", () => {
    process.env.ISSM_BACKUP_STORAGE_ENABLED = "";
    const adapter = createRealStorageBackupAdapter({
      async listObjects() {
        return { items: [], nextCursor: null };
      },
      async downloadObject() {
        return { bytes: Buffer.from("x"), contentLength: 1, etag: null };
      },
    });
    expect(adapter.isConfigured()).toBe(false);
  });

  it("detects stale running jobs via heartbeat", () => {
    const hb = createInMemoryHeartbeatStore();
    hb.beat({
      workerId: "stale-w",
      currentJobId: "j1",
      pipelinePhase: "UPLOAD",
      now: new Date(Date.now() - DEFAULT_WORKER_STALE_MS - 1000),
    });
    const jobs: WorkerJobRecord[] = [
      {
        id: "j1",
        backupType: "DATABASE",
        status: "RUNNING",
        pipelinePhase: "UPLOAD",
        verificationStatus: "NOT_VERIFIED",
        idempotencyKey: "k",
        keyVersion: null,
        offsiteProvider: "LOCAL_STAGING",
        offsiteVerified: null,
        restoreReadiness: "UNKNOWN",
        errorClass: null,
        errorMessage: null,
        startedAt: new Date().toISOString(),
        completedAt: null,
        durationMs: null,
        manifestSha256: null,
        artifactCount: 0,
        encryptedBytesTotal: 0,
        databaseExportStatus: "OK",
        storageExportStatus: "SKIPPED",
        storageCoverageNotes: [],
        lastVerifiedAt: null,
        workerId: "stale-w",
        artifacts: [],
      },
    ];
    expect(detectStaleRunningJobs(jobs, hb).map((j) => j.id)).toEqual(["j1"]);
  });

  it("rejects invalid encryption key material", () => {
    expect(parseBackupEncryptionKey("")).toBeNull();
    expect(parseBackupEncryptionKey(Buffer.from("short").toString("base64"))).toBeNull();
    expect(parseBackupEncryptionKey(randomBytes(32).toString("base64"))?.length).toBe(32);
  });

  it("pg_dump preflight fails closed without tools (no accidental production)", async () => {
    process.env.ISSM_BACKUP_PG_DUMP_PATH = "";
    process.env.ISSM_BACKUP_DATABASE_URL = "";
    const pre = await preflightPgDump();
    expect(pre.ok).toBe(false);
    expect(pre.errors.length).toBeGreaterThan(0);
  });

  it("manifest checksum mismatch is detectable", () => {
    const a = Buffer.from("cipher");
    const b = Buffer.from("cipher!");
    expect(sha256Hex(a)).not.toBe(sha256Hex(b));
    expect(createHash("sha256").update(a).digest("hex")).toBe(sha256Hex(a));
  });

  it("worker CLI and docs exist; workflow remains dispatch-only", () => {
    const worker = read("scripts/disaster-recovery/backup-worker.mjs");
    expect(worker).toContain("RUN_BACKUP");
    expect(worker).toContain("ISSM_BACKUP_WORKER_ENABLED");
    expect(worker).toContain("VERCEL");

    const workflow = read(".github/workflows/disaster-recovery-backup.yml");
    expect(workflow).toContain("workflow_dispatch");
    expect(workflow).not.toMatch(/^\s*schedule:/m);
    expect(workflow).toContain("ISSM_BACKUP_SCHEDULE_ENABLED");

    const docs = read("scripts/data-protection/PHASE6B_BACKUP_WORKER.md");
    expect(docs).toContain("Production schedule");
    expect(docs).toContain("OFF");
  });

  it("client DR Center UI never embeds privileged backup secret env names", () => {
    const ui = read("src/components/super-admin/data-protection-dr-center-workspace.tsx");
    expect(ui).not.toContain("ISSM_BACKUP_ENCRYPTION_KEY");
    expect(ui).not.toContain("ISSM_BACKUP_DATABASE_URL");
    expect(ui).not.toContain("ISSM_BACKUP_S3_SECRET_ACCESS_KEY");
    expect(ui).not.toContain("ISSM_BACKUP_GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON");
    expect(ui).not.toContain("Restore now");

    const publicEnv = read("src/lib/env/public.ts");
    expect(publicEnv).not.toContain("ISSM_BACKUP_ENCRYPTION_KEY");
    expect(publicEnv).not.toContain("ISSM_BACKUP_DATABASE_URL");
  });

  it("combined backup includes storage objects without plaintext leakage", async () => {
    process.env.ISSM_BACKUP_STORAGE_ENABLED = "true";
    const dir = await staging();
    const key = toBackupKeyMaterial(randomBytes(32));
    const secretPlain = "TOP-SECRET-OBJECT-BYTES";
    const client: StorageHttpClient = {
      async listObjects() {
        return {
          items: [
            {
              bucketId: "documents",
              objectPath: "inst-a/file.bin",
              sizeBytes: secretPlain.length,
              etag: null,
              sha256: null,
              updatedAt: null,
            },
          ],
          nextCursor: null,
        };
      },
      async downloadObject() {
        return {
          bytes: Buffer.from(secretPlain),
          contentLength: secretPlain.length,
          etag: null,
        };
      },
    };
    const job = await runWorkerBackupJob({
      backupType: "COMBINED",
      idempotencyKey: "lab-combined-1-unique",
      deps: {
        workerId: "w-combined",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("DUMP")),
        storageAdapter: createRealStorageBackupAdapter(client),
        offsiteProvider: createLocalStagingProvider(dir),
        chunkThresholdBytes: 1024,
      },
    });
    expect(job.status).toBe("COMPLETED");
    expect(job.storageExportStatus).toBe("OK");
    expect(job.artifactCount).toBeGreaterThanOrEqual(2);
    for (const artifact of job.artifacts) {
      expect(artifact.remotePath).toBeTruthy();
      const body = await readFile(path.join(dir, artifact.remotePath!), "utf8");
      expect(body).not.toContain(secretPlain);
      expect(body).not.toContain("DUMP");
    }
  });

  it("runs streaming database path with local staging (issm-bak-stream-v1)", async () => {
    const dir = await staging();
    const streamRoot = await staging();
    const key = toBackupKeyMaterial(randomBytes(32));
    const plain = Buffer.from("STREAMING-SYNTHETIC-PG-DUMP-PAYLOAD");
    const job = await runWorkerBackupJob({
      backupType: "DATABASE",
      idempotencyKey: "lab-stream-db-1",
      deps: {
        workerId: "worker-stream-1",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(plain),
        storageAdapter: createRealStorageBackupAdapter(null),
        offsiteProvider: createLocalStagingProvider(dir),
        streamingDatabase: {
          enabled: true,
          stagingRoot: streamRoot,
          preferDiskBackedDump: false,
        },
      },
    });
    expect(job.status).toBe("COMPLETED");
    expect(job.pipelinePhase).toBe("COMPLETE");
    expect(job.verificationStatus).toBe("OFFSITE_VERIFIED");
    expect(job.databaseExportStatus).toBe("OK");
    expect(job.artifacts.some((a) => a.name === "database.dump.enc")).toBe(true);
    expect(job.storageCoverageNotes.join(" ")).toMatch(/issm-bak-stream-v1/);

    const artifact = job.artifacts.find((a) => a.name === "database.dump.enc")!;
    const cipher = await readFile(path.join(dir, artifact.remotePath!));
    expect(cipher.subarray(0, 4).toString("utf8")).toBe("ISBM");
    expect(cipher.toString("utf8")).not.toContain("STREAMING-SYNTHETIC-PG-DUMP-PAYLOAD");
  });

  it("fails closed when streaming mode lacks file-based offsite upload", async () => {
    const streamRoot = await staging();
    const key = toBackupKeyMaterial(randomBytes(32));
    const provider = createNotConfiguredProvider("S3_COMPATIBLE");
    // Pretend configured but omit uploadEncryptedArtifactFromFile.
    const fake = {
      ...provider,
      kind: "S3_COMPATIBLE" as const,
      isConfigured: () => true,
      async uploadEncryptedArtifact() {
        return {
          code: "OK" as const,
          provider: "S3_COMPATIBLE" as const,
          remotePath: "x",
          bytes: 1,
          sha256: "a".repeat(64),
        };
      },
      async listArtifacts() {
        return { code: "OK" as const, items: [] };
      },
      async verifyArtifact() {
        return { code: "OK" as const };
      },
    };
    const job = await runWorkerBackupJob({
      backupType: "DATABASE",
      idempotencyKey: "lab-stream-no-file-upload",
      deps: {
        workerId: "worker-stream-2",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("x")),
        storageAdapter: createRealStorageBackupAdapter(null),
        offsiteProvider: fake,
        streamingDatabase: {
          enabled: true,
          stagingRoot: streamRoot,
          preferDiskBackedDump: false,
        },
      },
    });
    expect(job.status).toBe("FAILED");
    expect(job.errorClass).toBe("STREAMING_OFFSITE_UNSUPPORTED");
    expect(job.verificationStatus).toBe("NOT_VERIFIED");
  });

  it("rejects staging path escape for streaming root", async () => {
    const dir = await staging();
    const key = toBackupKeyMaterial(randomBytes(32));
    const job = await runWorkerBackupJob({
      backupType: "DATABASE",
      idempotencyKey: "lab-stream-escape",
      deps: {
        workerId: "worker-stream-3",
        keyMaterial: key,
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("x")),
        storageAdapter: createRealStorageBackupAdapter(null),
        offsiteProvider: createLocalStagingProvider(dir),
        streamingDatabase: {
          enabled: true,
          stagingRoot: "   ",
          preferDiskBackedDump: false,
        },
      },
    });
    expect(job.status).toBe("FAILED");
    expect(job.errorClass).toBe("ENGINE_EXCEPTION");
  });
});
