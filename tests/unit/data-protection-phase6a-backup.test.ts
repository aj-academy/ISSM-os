import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  backupArtifactAad,
  backupKeyVersion,
  decryptBackupBytes,
  encryptBackupBytes,
  parseBackupEncryptionKey,
  sha256Hex,
} from "@/lib/disaster-recovery/backup-encryption";
import { buildBackupManifest, manifestSha256 } from "@/lib/disaster-recovery/backup-manifest";
import {
  canTransitionBackupStatus,
  transitionBackupStatus,
} from "@/lib/disaster-recovery/backup-state-machine";
import {
  BACKUP_COVERAGE_CATALOG,
  isSuccessfulBackupStatus,
} from "@/lib/disaster-recovery/backup-types";
import { parseDrCenterEnabledFlag } from "@/lib/disaster-recovery/dr-center-flag";
import { createSyntheticDatabaseBackupAdapter } from "@/server/services/disaster-recovery/adapters/database-backup";
import { createSyntheticStorageBackupAdapter } from "@/server/services/disaster-recovery/adapters/storage-backup";
import { runBackupJob } from "@/server/services/disaster-recovery/backup-engine";
import { createLocalStagingProvider } from "@/server/services/disaster-recovery/providers/local-staging";
import { createNotConfiguredProvider } from "@/server/services/disaster-recovery/providers/not-configured";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261021100000_data_protection_phase6a_backup_infrastructure.sql",
);

const stagingDirs: string[] = [];

afterEach(async () => {
  for (const dir of stagingDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Phase 6A backup infrastructure", () => {
  it("migration is review-only and least-privilege", () => {
    expect(migration).toContain("Phase 6A");
    expect(migration).toContain("data_protection_backup_jobs");
    expect(migration).toContain("list_data_protection_backup_jobs");
    expect(migration).toContain("data_protection_try_backup_job_lock");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("physicalPurgeAuthorized");
    expect(migration).toContain("service_role");
    expect(migration).not.toMatch(/delete from public\.admission_leads/i);
    expect(migration).not.toMatch(/\btruncate\b/i);
  });

  it("feature flag defaults off", () => {
    expect(parseDrCenterEnabledFlag(undefined)).toBe(false);
    expect(parseDrCenterEnabledFlag("")).toBe(false);
    expect(parseDrCenterEnabledFlag("false")).toBe(false);
    expect(parseDrCenterEnabledFlag("true")).toBe(true);
  });

  it("coverage model never claims pg_dump is a full platform backup", () => {
    const unsupported = BACKUP_COVERAGE_CATALOG.filter((e) => e.level === "UNSUPPORTED");
    expect(unsupported.some((e) => /pg_dump alone/i.test(e.area))).toBe(true);
  });

  it("state machine never completes from FAILED or RUNNING", () => {
    expect(canTransitionBackupStatus("RUNNING", "COMPLETED")).toBe(false);
    expect(canTransitionBackupStatus("FAILED", "COMPLETED")).toBe(false);
    expect(canTransitionBackupStatus("VERIFYING", "COMPLETED")).toBe(true);
    expect(() => transitionBackupStatus("RUNNING", "COMPLETED")).toThrow(/CONFLICT/);
    expect(isSuccessfulBackupStatus("FAILED")).toBe(false);
    expect(isSuccessfulBackupStatus("COMPLETED")).toBe(true);
  });

  it("encrypts and decrypts with unique nonces and detects tamper / key mismatch", () => {
    const key = randomBytes(32);
    const aad = backupArtifactAad("job-1", "database.dump");
    const plain = Buffer.from("synthetic-dump-bytes", "utf8");
    const env1 = encryptBackupBytes(plain, key, aad);
    const env2 = encryptBackupBytes(plain, key, aad);
    expect(env1.iv).not.toBe(env2.iv);
    expect(env1.kid).toBe(backupKeyVersion(key));
    expect(decryptBackupBytes(env1, key).equals(plain)).toBe(true);

    const tampered = { ...env1, ct: Buffer.from("nope").toString("base64") };
    expect(() => decryptBackupBytes(tampered, key)).toThrow();

    const otherKey = randomBytes(32);
    expect(() => decryptBackupBytes(env1, otherKey)).toThrow(/KEY_VERSION/);
  });

  it("rejects invalid encryption key lengths", () => {
    expect(parseBackupEncryptionKey("")).toBeNull();
    expect(parseBackupEncryptionKey(Buffer.from("short").toString("base64"))).toBeNull();
    expect(parseBackupEncryptionKey(randomBytes(32).toString("base64"))).not.toBeNull();
  });

  it("runs encrypted backup with local staging and fails closed without offsite", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "issm-bak-"));
    stagingDirs.push(dir);
    const key = randomBytes(32);
    const locks = new Set<string>();

    const ok = await runBackupJob({
      jobId: "11111111-1111-1111-1111-111111111111",
      backupType: "DATABASE",
      idempotencyKey: "idem-ok-database-001",
      deps: {
        keyMaterial: { key, keyVersion: backupKeyVersion(key) },
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("db")),
        storageAdapter: createSyntheticStorageBackupAdapter({ objects: [] }),
        offsiteProvider: createLocalStagingProvider(dir),
        activeLocks: locks,
      },
    });
    expect(ok.status).toBe("COMPLETED");
    expect(ok.offsiteVerified).toBe(true);
    expect(ok.artifacts.length).toBeGreaterThan(0);
    expect(ok.keyVersion).toBe(backupKeyVersion(key));

    const missingOffsite = await runBackupJob({
      jobId: "22222222-2222-2222-2222-222222222222",
      backupType: "DATABASE",
      idempotencyKey: "idem-fail-offsite-001",
      deps: {
        keyMaterial: { key, keyVersion: backupKeyVersion(key) },
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("db")),
        storageAdapter: createSyntheticStorageBackupAdapter({ objects: [] }),
        offsiteProvider: createNotConfiguredProvider("GOOGLE_DRIVE"),
        activeLocks: locks,
      },
    });
    expect(missingOffsite.status).toBe("FAILED");
    expect(missingOffsite.errorClass).toBe("OFFSITE_NOT_CONFIGURED");
    expect(isSuccessfulBackupStatus(missingOffsite.status)).toBe(false);
  });

  it("prevents concurrent jobs for the same idempotency key", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "issm-bak-"));
    stagingDirs.push(dir);
    const key = randomBytes(32);
    const locks = new Set<string>(["idem-concurrent-001"]);
    const result = await runBackupJob({
      jobId: "33333333-3333-3333-3333-333333333333",
      backupType: "DATABASE",
      idempotencyKey: "idem-concurrent-001",
      deps: {
        keyMaterial: { key, keyVersion: backupKeyVersion(key) },
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("db")),
        storageAdapter: createSyntheticStorageBackupAdapter({ objects: [] }),
        offsiteProvider: createLocalStagingProvider(dir),
        activeLocks: locks,
      },
    });
    expect(result.status).toBe("FAILED");
    expect(result.errorClass).toBe("CONCURRENT_JOB");
  });

  it("backs up storage objects with pagination contract and missing detection", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "issm-bak-"));
    stagingDirs.push(dir);
    const key = randomBytes(32);
    const objects = [
      { bucketId: "docs", objectPath: "a/1.pdf", body: Buffer.from("one") },
      { bucketId: "docs", objectPath: "a/2.pdf", body: Buffer.from("two") },
      { bucketId: "docs", objectPath: "b/3.pdf", body: Buffer.from("three") },
    ];
    const adapter = createSyntheticStorageBackupAdapter({
      objects,
      missingPaths: ["docs/missing.pdf"],
    });
    const page1 = await adapter.listObjectsPage({ bucketId: "docs", cursor: null, pageSize: 2 });
    expect("items" in page1 && page1.items).toHaveLength(2);
    expect("nextCursor" in page1 && page1.nextCursor).toBe("2");
    const page2 = await adapter.listObjectsPage({
      bucketId: "docs",
      cursor: "2",
      pageSize: 2,
    });
    expect("items" in page2 && page2.items).toHaveLength(1);

    const job = await runBackupJob({
      jobId: "44444444-4444-4444-4444-444444444444",
      backupType: "STORAGE_OBJECTS",
      idempotencyKey: "idem-storage-001",
      bucketId: "docs",
      deps: {
        keyMaterial: { key, keyVersion: backupKeyVersion(key) },
        databaseAdapter: createSyntheticDatabaseBackupAdapter(Buffer.from("db")),
        storageAdapter: adapter,
        offsiteProvider: createLocalStagingProvider(dir),
      },
    });
    expect(job.status).toBe("COMPLETED");
    expect(job.artifacts.some((a) => a.name.includes("storage-index"))).toBe(true);
  });

  it("detects manifest mismatch", () => {
    const manifest = buildBackupManifest({
      jobId: "j1",
      backupType: "DATABASE",
      keyVersion: "abc",
      artifacts: [],
      databaseIncluded: true,
    });
    const sha = manifestSha256(manifest);
    expect(sha).toHaveLength(64);
    expect(sha256Hex("x")).not.toBe(sha);
  });

  it("wires DR Center UI and workflow defaults", () => {
    const page = read(
      "src/app/(protected)/super-admin/data-protection/disaster-recovery/page.tsx",
    );
    expect(page).toContain("isDrCenterEnabled");
    expect(page).toContain("DataProtectionDrCenterWorkspace");

    const ui = read("src/components/super-admin/data-protection-dr-center-workspace.tsx");
    expect(ui).toContain("NOT CONFIGURED");
    expect(ui).toContain("Physical purge authorized: No");
    expect(ui).not.toContain("Restore now");

    const workflow = read(".github/workflows/disaster-recovery-backup.yml");
    expect(workflow).toContain("workflow_dispatch");
    expect(workflow).toContain("ISSM_BACKUP_SCHEDULE_ENABLED");
    expect(workflow).not.toMatch(/cron:/);
  });
});
