import { randomBytes } from "node:crypto";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  backupArtifactAad,
  encryptBackupBytes,
  sha256Hex,
  toBackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";
import { buildBackupManifest, manifestSha256 } from "@/lib/disaster-recovery/backup-manifest";
import {
  buildAlertDedupeKey,
  createInMemoryAlertStore,
  evaluateBackupAlerts,
  severityForAlertKind,
} from "@/lib/disaster-recovery/backup-alerts";
import {
  advanceRecoveryWorkflow,
  assertProductionRestoreAuthorized,
  canTransitionRecoveryStatus,
  createRecoveryRequest,
} from "@/lib/disaster-recovery/recovery-workflow";
import {
  DEFAULT_RPO_RTO_TARGETS,
  formatDurationMs,
  measureRpoRto,
} from "@/lib/disaster-recovery/rpo-rto";
import { parseDrCenterEnabledFlag } from "@/lib/disaster-recovery/dr-center-flag";
import { S3_SINGLE_PUT_MAX_BYTES } from "@/server/services/disaster-recovery/providers/s3-sigv4";
import {
  isS3MultipartEnabled,
  uploadEncryptedArtifactSafe,
} from "@/server/services/disaster-recovery/providers/s3-segmented-upload";
import {
  createDirectoryArtifactSource,
  runRestoreVerification,
} from "@/server/services/disaster-recovery/restore-verification";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration6c = read(
  "supabase/migrations/20261023100000_data_protection_phase6c_dr_center_restore.sql",
);

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("Phase 6C DR Center & restore verification", () => {
  it("migration is review-only and least-privilege", () => {
    expect(migration6c).toContain("Phase 6C");
    expect(migration6c).toContain("data_protection_restore_drills");
    expect(migration6c).toContain("data_protection_backup_alerts");
    expect(migration6c).toContain("data_protection_recovery_requests");
    expect(migration6c).toContain("force row level security");
    expect(migration6c).toContain("SUPPRESSED_DEV");
    expect(migration6c).toContain("PRODUCTION_FORBIDDEN_UNTIL_AUTHORIZED");
    expect(migration6c).not.toMatch(/\btruncate\b/i);
  });

  it("DR Center flag defaults OFF", () => {
    expect(parseDrCenterEnabledFlag(undefined)).toBe(false);
    expect(parseDrCenterEnabledFlag("")).toBe(false);
    expect(parseDrCenterEnabledFlag("true")).toBe(true);
  });

  it("RPO/RTO separates targets from lab measurements", () => {
    const measured = measureRpoRto({
      lastSuccessfulBackupAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
      measuredRestoreDurationMs: 90_000,
      targets: DEFAULT_RPO_RTO_TARGETS,
    });
    expect(measured.rpoWithinTarget).toBe(true);
    expect(measured.rtoWithinTarget).toBe(true);
    expect(measured.notes.some((n) => /not a production SLA/i.test(n))).toBe(true);
    expect(formatDurationMs(null)).toBe("NOT MEASURED");

    const overdue = measureRpoRto({
      lastSuccessfulBackupAt: new Date(Date.now() - 48 * 60 * 60_000).toISOString(),
      measuredRestoreDurationMs: null,
      targets: { targetRpoMs: 24 * 60 * 60_000, targetRtoMs: 4 * 60 * 60_000 },
    });
    expect(overdue.rpoWithinTarget).toBe(false);
    expect(overdue.rtoWithinTarget).toBeNull();
  });

  it("recovery workflow advances safely and blocks production without auth", () => {
    expect(canTransitionRecoveryStatus("REQUESTED", "REVIEWED")).toBe(true);
    expect(canTransitionRecoveryStatus("REQUESTED", "COMPLETED")).toBe(false);
    let rec = createRecoveryRequest({
      id: "r1",
      scope: "lab-database",
      requestedByUserId: "u1",
    });
    rec = advanceRecoveryWorkflow(rec, "REVIEWED", {
      actorUserId: "u2",
      reason: "Reviewed",
    });
    expect(rec.status).toBe("REVIEWED");
    expect(
      assertProductionRestoreAuthorized({
        confirmToken: "nope",
        targetEnvironment: "PRODUCTION_FORBIDDEN_UNTIL_AUTHORIZED",
        separateAuthorizationId: null,
      }).ok,
    ).toBe(false);
    expect(
      assertProductionRestoreAuthorized({
        confirmToken: "AUTHORIZE_PRODUCTION_RESTORE",
        targetEnvironment: "PRODUCTION_FORBIDDEN_UNTIL_AUTHORIZED",
        separateAuthorizationId: "authz-12345",
      }).ok,
    ).toBe(true);
  });

  it("alerts dedupe, severity, acknowledge, and suppress delivery", () => {
    const store = createInMemoryAlertStore();
    expect(severityForAlertKind("BACKUP_FAILED")).toBe("CRITICAL");
    const first = store.upsert({
      kind: "BACKUP_FAILED",
      severity: "CRITICAL",
      dedupeKey: buildAlertDedupeKey("BACKUP_FAILED", "job-1"),
      title: "Backup failed",
      message: "boom",
      relatedJobId: "job-1",
    });
    const second = store.upsert({
      kind: "BACKUP_FAILED",
      severity: "CRITICAL",
      dedupeKey: buildAlertDedupeKey("BACKUP_FAILED", "job-1"),
      title: "Backup failed",
      message: "boom again",
      relatedJobId: "job-1",
    });
    expect(second.id).toBe(first.id);
    expect(store.listOpen()).toHaveLength(1);
    expect(first.deliveryStatus).toBe("SUPPRESSED_DEV");
    const ack = store.acknowledge(first.id, "gsa-1");
    expect(ack?.acknowledged).toBe(true);
    expect(store.listOpen()).toHaveLength(0);

    const raised = evaluateBackupAlerts({
      store: createInMemoryAlertStore(),
      encryptionConfigured: false,
      lastSuccessfulBackupAt: null,
      targetRpoMs: 1000,
      workerHeartbeatAt: null,
      workerStaleAfterMs: 1000,
      failedJobs: [{ id: "j2", errorClass: "X" }],
      storageIncompleteJobIds: [],
      offsiteVerifyFailedJobIds: [],
      restoreDrillFailedJobIds: [],
      capacityRatio: 0.9,
    });
    expect(raised.some((a) => a.kind === "ENCRYPTION_KEY_UNAVAILABLE")).toBe(true);
    expect(raised.some((a) => a.kind === "CAPACITY_APPROACHING_LIMIT")).toBe(true);
    expect(raised.every((a) => a.deliveryStatus === "SUPPRESSED_DEV")).toBe(true);
  });

  it("S3 single-PUT refuses oversized artifacts (fail closed)", async () => {
    expect(S3_SINGLE_PUT_MAX_BYTES).toBe(64 * 1024 * 1024);
    expect(isS3MultipartEnabled({})).toBe(false);
    const huge = Buffer.alloc(S3_SINGLE_PUT_MAX_BYTES + 1, 1);
    const result = await uploadEncryptedArtifactSafe({
      cfg: {
        endpoint: "https://example.invalid",
        region: "auto",
        bucket: "b",
        accessKeyId: "x",
        secretAccessKey: "y",
      },
      remoteKey: "k",
      encryptedBytes: huge,
      expectedSha256: sha256Hex(huge),
      env: {},
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.code).toBe("TOO_LARGE");
    }
  });

  it("restore verification decrypts artifacts and requires real DB restore for RESTORE_TESTED", async () => {
    const key = toBackupKeyMaterial(randomBytes(32));
    const plainDb = Buffer.from("SYNTHETIC-CUSTOM-DUMP");
    const plainObj = Buffer.from("file-bytes-abc");
    const jobId = "restore-job-1";

    const encDb = encryptBackupBytes(
      plainDb,
      key.key,
      backupArtifactAad(jobId, "database.dump"),
    );
    const encObj = encryptBackupBytes(
      plainObj,
      key.key,
      backupArtifactAad(jobId, "objects/docs/a.txt"),
    );
    const encDbBuf = Buffer.from(JSON.stringify(encDb), "utf8");
    const encObjBuf = Buffer.from(JSON.stringify(encObj), "utf8");

    const manifest = buildBackupManifest({
      jobId,
      backupType: "COMBINED",
      keyVersion: key.keyVersion,
      databaseIncluded: true,
      storageObjectCount: 1,
      artifacts: [
        {
          name: "database.dump.enc.json",
          sha256: sha256Hex(encDbBuf),
          bytes: encDbBuf.byteLength,
          coverage: "FULL",
          contentType: "application/json",
        },
        {
          name: "objects/docs/a.txt.enc.json",
          sha256: sha256Hex(encObjBuf),
          bytes: encObjBuf.byteLength,
          coverage: "FULL",
          contentType: "application/json",
        },
      ],
    });
    const mSha = manifestSha256(manifest);

    const dir = await mkdtemp(path.join(tmpdir(), "issm-6c-art-"));
    tempDirs.push(dir);
    await writeFile(path.join(dir, "database.dump.enc.json"), encDbBuf);
    await mkdir(path.join(dir, "objects", "docs"), { recursive: true });
    await writeFile(path.join(dir, "objects", "docs", "a.txt.enc.json"), encObjBuf);

    // Without lab DB URL → must NOT claim RESTORE_TESTED
    const blocked = await runRestoreVerification({
      jobId,
      keyMaterial: key,
      manifest,
      expectedManifestSha256: mSha,
      artifactSource: createDirectoryArtifactSource(dir),
      labDatabaseUrl: null,
      expectedStorageObjects: [
        { path: "docs/a.txt", sha256: sha256Hex(plainObj), bytes: plainObj },
      ],
      databaseRestoreRequired: true,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.verificationStatus).toBe("NOT_VERIFIED");
    expect(blocked.errorClass).toBe("LAB_DATABASE_NOT_CONFIGURED");
    expect(blocked.cleaned).toBe(true);

    // Wrong key → fail
    const wrongKey = toBackupKeyMaterial(randomBytes(32));
    const badKey = await runRestoreVerification({
      jobId,
      keyMaterial: wrongKey,
      manifest: { ...manifest, keyVersion: wrongKey.keyVersion },
      expectedManifestSha256: manifestSha256({
        ...manifest,
        keyVersion: wrongKey.keyVersion,
      }),
      artifactSource: createDirectoryArtifactSource(dir),
      labDatabaseUrl: null,
      databaseRestoreRequired: false,
      expectedStorageObjects: [],
    });
    // Manifest key mismatch vs artifact kid will fail during decrypt or manifest check
    expect(badKey.ok).toBe(false);

    // Corrupt ciphertext digest
    const corruptDir = await mkdtemp(path.join(tmpdir(), "issm-6c-corrupt-"));
    tempDirs.push(corruptDir);
    await writeFile(path.join(corruptDir, "database.dump.enc.json"), Buffer.from("nope"));
    const corrupt = await runRestoreVerification({
      jobId,
      keyMaterial: key,
      manifest: {
        ...manifest,
        databaseIncluded: true,
        artifacts: [manifest.artifacts[0]!],
      },
      expectedManifestSha256: manifestSha256({
        ...manifest,
        databaseIncluded: true,
        artifacts: [manifest.artifacts[0]!],
      }),
      artifactSource: createDirectoryArtifactSource(corruptDir),
      labDatabaseUrl: "postgresql://lab@127.0.0.1:5432/lab",
      databaseRestoreRequired: true,
    });
    expect(corrupt.ok).toBe(false);
    expect(corrupt.errorClass).toBe("ARTIFACT_CORRUPTION");

    // Denied production host
    const denied = await runRestoreVerification({
      jobId,
      keyMaterial: key,
      manifest,
      expectedManifestSha256: mSha,
      artifactSource: createDirectoryArtifactSource(dir),
      labDatabaseUrl:
        "postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres",
      expectedStorageObjects: [
        { path: "docs/a.txt", sha256: sha256Hex(plainObj) },
      ],
      databaseRestoreRequired: true,
    });
    expect(denied.ok).toBe(false);
    expect(denied.errorClass).toBe("DENIED_HOST");
  });

  it("storage-only decrypt path can verify object checksums without claiming DB restore", async () => {
    const key = toBackupKeyMaterial(randomBytes(32));
    const plainObj = Buffer.from("only-storage");
    const jobId = "storage-only-1";
    const encObj = encryptBackupBytes(
      plainObj,
      key.key,
      backupArtifactAad(jobId, "objects/b.bin"),
    );
    const encBuf = Buffer.from(JSON.stringify(encObj), "utf8");
    const manifest = buildBackupManifest({
      jobId,
      backupType: "STORAGE_OBJECTS",
      keyVersion: key.keyVersion,
      databaseIncluded: false,
      storageObjectCount: 1,
      artifacts: [
        {
          name: "objects/b.bin.enc.json",
          sha256: sha256Hex(encBuf),
          bytes: encBuf.byteLength,
          coverage: "FULL",
          contentType: "application/json",
        },
      ],
    });
    const dir = await mkdtemp(path.join(tmpdir(), "issm-6c-st-"));
    tempDirs.push(dir);
    await mkdir(path.join(dir, "objects"), { recursive: true });
    await writeFile(path.join(dir, "objects", "b.bin.enc.json"), encBuf);

    const result = await runRestoreVerification({
      jobId,
      keyMaterial: key,
      manifest,
      expectedManifestSha256: manifestSha256(manifest),
      artifactSource: createDirectoryArtifactSource(dir),
      databaseRestoreRequired: false,
      expectedStorageObjects: [{ path: "b.bin", sha256: sha256Hex(plainObj), bytes: plainObj }],
    });
    expect(result.ok).toBe(true);
    expect(result.verificationStatus).toBe("RESTORE_TESTED");
    expect(result.databaseRestored).toBe(false);
    expect(result.storageObjectsVerified).toBe(1);
    expect(result.cleaned).toBe(true);
  });

  it("UI and docs keep flags OFF and forbid live restore", () => {
    const ui = read("src/components/super-admin/data-protection-dr-center-workspace.tsx");
    expect(ui).toContain("RESTORE_TESTED");
    expect(ui).toContain("Physical purge is not available");
    expect(ui).not.toContain("Restore now");
    expect(ui).not.toContain("Run restore");

    const page = read(
      "src/app/(protected)/super-admin/data-protection/disaster-recovery/page.tsx",
    );
    expect(page).toContain("isDrCenterEnabled");
    expect(page).toContain("Phase 6C");

    const docs = read("scripts/data-protection/PHASE6C_DISASTER_RECOVERY_CENTER.md");
    expect(docs).toContain("ISSM_DR_CENTER_ENABLED");
    expect(docs).toContain("OFF");
    expect(docs).toContain("RESTORE_TESTED");
  });
});
