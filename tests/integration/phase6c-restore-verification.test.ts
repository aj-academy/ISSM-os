/**
 * Opt-in Phase 6C restore-verification lab.
 * Exercises runRestoreVerification (not merely Phase 6B pg_restore helpers).
 * Skips unless ISSM_BACKUP_INTEGRATION=1 and disposable DB + client tools are configured.
 * Never targets production host fragments.
 */
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  backupArtifactAad,
  encryptBackupBytes,
  sha256Hex,
  toBackupKeyMaterial,
} from "@/lib/disaster-recovery/backup-encryption";
import { buildBackupManifest, manifestSha256 } from "@/lib/disaster-recovery/backup-manifest";
import {
  createRealPgDumpDatabaseAdapter,
  isDeniedDatabaseUrl,
} from "@/server/services/disaster-recovery/adapters/pg-dump-worker";
import {
  createDirectoryArtifactSource,
  runRestoreVerification,
} from "@/server/services/disaster-recovery/restore-verification";

const enabled = (process.env.ISSM_BACKUP_INTEGRATION ?? "").trim() === "1";
const databaseUrl = (process.env.ISSM_BACKUP_DATABASE_URL ?? "").trim();
const restoreUrl =
  (process.env.ISSM_BACKUP_RESTORE_DATABASE_URL ?? "").trim() || databaseUrl;

const describeLab = enabled ? describe : describe.skip;

describeLab("Phase 6C restore-verification engine lab", () => {
  const marker = `issm_6c_${randomBytes(4).toString("hex")}`;
  let sourceClient: Client | null = null;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    expect(databaseUrl.length).toBeGreaterThan(0);
    expect(isDeniedDatabaseUrl(databaseUrl)).toBe(false);
    expect(isDeniedDatabaseUrl(restoreUrl)).toBe(false);
    process.env.ISSM_BACKUP_DATABASE_URL = databaseUrl;
    if (!(process.env.ISSM_BACKUP_PG_DUMP_PATH ?? "").trim()) {
      process.env.ISSM_BACKUP_PG_DUMP_PATH = "pg_dump";
    }
    if (!(process.env.ISSM_BACKUP_PG_RESTORE_PATH ?? "").trim()) {
      process.env.ISSM_BACKUP_PG_RESTORE_PATH = "pg_restore";
    }

    sourceClient = new Client({ connectionString: databaseUrl });
    await sourceClient.connect();
    await sourceClient.query(`
      create table if not exists public.issm_backup_lab_rows (
        id serial primary key,
        marker text not null,
        payload text not null
      )
    `);
    await sourceClient.query(`delete from public.issm_backup_lab_rows where marker like 'issm_6c_%'`);
    await sourceClient.query(
      `insert into public.issm_backup_lab_rows (marker, payload)
       values ($1, '6c-a'), ($1, '6c-b')`,
      [marker],
    );
    await sourceClient.query(`
      create table if not exists public.schema_migrations (
        version text primary key,
        name text
      )
    `);
    await sourceClient.query(
      `insert into public.schema_migrations (version, name)
       values ('20261023100000', 'phase6c_lab')
       on conflict (version) do nothing`,
    );
  }, 60_000);

  afterAll(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
    if (sourceClient) {
      await sourceClient
        .query(`delete from public.issm_backup_lab_rows where marker = $1`, [marker])
        .catch(() => undefined);
      await sourceClient.end().catch(() => undefined);
    }
  });

  it("sets RESTORE_TESTED after encrypted artifact decrypt + real pg_restore + row/migration checks", async () => {
    const adapter = createRealPgDumpDatabaseAdapter({ maxBytes: 32 * 1024 * 1024 });
    const dump = await adapter.createLogicalDump({
      jobId: "phase6c-restore-1",
      databaseUrl,
    });
    expect(dump.code).toBe("OK");
    if (dump.code !== "OK") return;

    const key = toBackupKeyMaterial(randomBytes(32));
    const jobId = "phase6c-restore-1";
    const aad = backupArtifactAad(jobId, "database.dump");
    const envelope = encryptBackupBytes(dump.bytes, key.key, aad);
    const encBuf = Buffer.from(JSON.stringify(envelope), "utf8");

    const manifest = buildBackupManifest({
      jobId,
      backupType: "DATABASE",
      keyVersion: key.keyVersion,
      databaseIncluded: true,
      artifacts: [
        {
          name: "database.dump.enc.json",
          sha256: sha256Hex(encBuf),
          bytes: encBuf.byteLength,
          coverage: "FULL",
          contentType: "application/json",
        },
      ],
    });
    const mSha = manifestSha256(manifest);

    const dir = await mkdtemp(path.join(tmpdir(), "issm-6c-restore-"));
    tempDirs.push(dir);
    await writeFile(path.join(dir, "database.dump.enc.json"), encBuf);

    const result = await runRestoreVerification(
      {
        jobId,
        keyMaterial: key,
        manifest,
        expectedManifestSha256: mSha,
        artifactSource: createDirectoryArtifactSource(dir),
        labDatabaseUrl: restoreUrl,
        databaseRestoreRequired: true,
      },
      {
        verifyLabDatabase: async (url) => {
          const client = new Client({ connectionString: url });
          await client.connect();
          try {
            const rows = await client.query(
              `select count(*)::int as n from public.issm_backup_lab_rows where marker = $1`,
              [marker],
            );
            const migrations = await client.query(
              `select count(*)::int as n from public.schema_migrations where version = '20261023100000'`,
            );
            const recordCountsOk = rows.rows[0]?.n === 2;
            const migrationHistoryOk = (migrations.rows[0]?.n ?? 0) >= 1;
            const schemaOk = true;
            return {
              schemaOk,
              recordCountsOk,
              migrationHistoryOk,
              notes: [
                `row_count=${rows.rows[0]?.n ?? 0}`,
                `migration_count=${migrations.rows[0]?.n ?? 0}`,
              ],
            };
          } finally {
            await client.end();
          }
        },
      },
    );

    expect(result.ok, result.errorMessage ?? result.errorClass ?? "ok").toBe(true);
    expect(result.verificationStatus).toBe("RESTORE_TESTED");
    expect(result.databaseRestored).toBe(true);
    expect(result.recordCountsOk).toBe(true);
    expect(result.migrationHistoryOk).toBe(true);
    expect(result.cleaned).toBe(true);
  }, 180_000);

  it("keeps NOT_VERIFIED on invalid/corrupt encrypted restore path", async () => {
    const key = toBackupKeyMaterial(randomBytes(32));
    const jobId = "phase6c-restore-fail";
    const bogus = Buffer.from("not-valid-ciphertext");
    const manifest = buildBackupManifest({
      jobId,
      backupType: "DATABASE",
      keyVersion: key.keyVersion,
      databaseIncluded: true,
      artifacts: [
        {
          name: "database.dump.enc.json",
          sha256: sha256Hex(bogus),
          bytes: bogus.byteLength,
          coverage: "FULL",
          contentType: "application/json",
        },
      ],
    });
    const dir = await mkdtemp(path.join(tmpdir(), "issm-6c-fail-"));
    tempDirs.push(dir);
    await writeFile(path.join(dir, "database.dump.enc.json"), bogus);

    const result = await runRestoreVerification({
      jobId,
      keyMaterial: key,
      manifest,
      expectedManifestSha256: manifestSha256(manifest),
      artifactSource: createDirectoryArtifactSource(dir),
      labDatabaseUrl: restoreUrl,
      databaseRestoreRequired: true,
    });

    expect(result.ok).toBe(false);
    expect(result.verificationStatus).toBe("NOT_VERIFIED");
    expect(result.cleaned).toBe(true);
    // Decrypt/parse failure or engine exception — never RESTORE_TESTED.
    expect(result.errorClass).toBeTruthy();
  }, 120_000);

  it("refuses production restore destinations from the Phase 6C engine", async () => {
    const key = toBackupKeyMaterial(randomBytes(32));
    const jobId = "phase6c-denied";
    const plain = Buffer.from("tiny");
    const envelope = encryptBackupBytes(
      plain,
      key.key,
      backupArtifactAad(jobId, "database.dump"),
    );
    const encBuf = Buffer.from(JSON.stringify(envelope), "utf8");
    const manifest = buildBackupManifest({
      jobId,
      backupType: "DATABASE",
      keyVersion: key.keyVersion,
      databaseIncluded: true,
      artifacts: [
        {
          name: "database.dump.enc.json",
          sha256: sha256Hex(encBuf),
          bytes: encBuf.byteLength,
          coverage: "FULL",
          contentType: "application/json",
        },
      ],
    });
    const dir = await mkdtemp(path.join(tmpdir(), "issm-6c-denied-"));
    tempDirs.push(dir);
    await writeFile(path.join(dir, "database.dump.enc.json"), encBuf);

    const result = await runRestoreVerification({
      jobId,
      keyMaterial: key,
      manifest,
      expectedManifestSha256: manifestSha256(manifest),
      artifactSource: createDirectoryArtifactSource(dir),
      labDatabaseUrl:
        "postgresql://u:p@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres",
      databaseRestoreRequired: true,
    });
    expect(result.ok).toBe(false);
    expect(result.verificationStatus).toBe("NOT_VERIFIED");
    expect(result.errorClass).toBe("DENIED_HOST");
    expect(result.cleaned).toBe(true);
  });
});
