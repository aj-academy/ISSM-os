/**
 * Opt-in real PostgreSQL dump/restore lab.
 * Skips unless ISSM_BACKUP_INTEGRATION=1 and disposable DB + client tools are configured.
 * Never targets production host fragments.
 */
import { createHash, randomBytes } from "node:crypto";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createRealPgDumpDatabaseAdapter,
  isDeniedDatabaseUrl,
  preflightPgDump,
} from "@/server/services/disaster-recovery/adapters/pg-dump-worker";
import { restoreCustomDumpToLab } from "@/server/services/disaster-recovery/adapters/pg-restore-lab";
import {
  backupArtifactAad,
  decryptBackupBytes,
  encryptBackupBytes,
  toBackupKeyMaterial,
  sha256Hex,
} from "@/lib/disaster-recovery/backup-encryption";

const enabled = (process.env.ISSM_BACKUP_INTEGRATION ?? "").trim() === "1";
const databaseUrl = (process.env.ISSM_BACKUP_DATABASE_URL ?? "").trim();
const restoreUrl =
  (process.env.ISSM_BACKUP_RESTORE_DATABASE_URL ?? "").trim() || databaseUrl;

const describeLab = enabled ? describe : describe.skip;

describeLab("Phase 6B real PostgreSQL dump/restore lab", () => {
  const marker = `issm_lab_${randomBytes(4).toString("hex")}`;
  let sourceClient: Client | null = null;

  beforeAll(async () => {
    expect(databaseUrl.length).toBeGreaterThan(0);
    expect(isDeniedDatabaseUrl(databaseUrl)).toBe(false);
    process.env.ISSM_BACKUP_DATABASE_URL = databaseUrl;
    if (!(process.env.ISSM_BACKUP_PG_DUMP_PATH ?? "").trim()) {
      process.env.ISSM_BACKUP_PG_DUMP_PATH = "pg_dump";
    }
    if (!(process.env.ISSM_BACKUP_PG_RESTORE_PATH ?? "").trim()) {
      process.env.ISSM_BACKUP_PG_RESTORE_PATH = "pg_restore";
    }

    sourceClient = new Client({ connectionString: databaseUrl });
    await sourceClient.connect();
    // node-pg prepared statements reject multi-command strings — run one statement at a time.
    await sourceClient.query(`
      create table if not exists public.issm_backup_lab_rows (
        id serial primary key,
        marker text not null,
        payload text not null
      )
    `);
    await sourceClient.query(`delete from public.issm_backup_lab_rows`);
    await sourceClient.query(
      `insert into public.issm_backup_lab_rows (marker, payload)
       values ($1, 'synthetic-a'), ($1, 'synthetic-b'), ($1, 'synthetic-c')`,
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
       values ('20261022100000', 'phase6b_lab')
       on conflict (version) do nothing`,
    );
  }, 60_000);

  afterAll(async () => {
    if (sourceClient) {
      await sourceClient.query(`delete from public.issm_backup_lab_rows where marker = $1`, [
        marker,
      ]).catch(() => undefined);
      await sourceClient.end().catch(() => undefined);
    }
  });

  it("preflight and real pg_dump succeed", async () => {
    const pre = await preflightPgDump();
    expect(pre.errors, pre.errors.join(" | ")).toEqual([]);
    expect(pre.ok).toBe(true);
    expect(pre.pgDumpVersion).toBeTruthy();

    const adapter = createRealPgDumpDatabaseAdapter({ maxBytes: 32 * 1024 * 1024 });
    const dump = await adapter.createLogicalDump({
      jobId: "lab-job-1",
      databaseUrl,
    });
    expect(dump.code).toBe("OK");
    if (dump.code !== "OK") return;
    expect(dump.bytes.byteLength).toBeGreaterThan(0);
    expect(dump.format).toBe("custom");
  }, 120_000);

  it("encrypts dump, decrypts, and verifies integrity", async () => {
    const adapter = createRealPgDumpDatabaseAdapter();
    const dump = await adapter.createLogicalDump({ jobId: "lab-job-2", databaseUrl });
    expect(dump.code).toBe("OK");
    if (dump.code !== "OK") return;

    const key = toBackupKeyMaterial(randomBytes(32));
    const aad = backupArtifactAad("lab-job-2", "database.dump");
    const envelope = encryptBackupBytes(dump.bytes, key.key, aad);
    const plain = decryptBackupBytes(envelope, key.key);
    expect(plain.equals(dump.bytes)).toBe(true);
    expect(sha256Hex(plain)).toBe(createHash("sha256").update(dump.bytes).digest("hex"));
  }, 120_000);

  it("restores into isolated DB and verifies row counts + migration history", async () => {
    expect(isDeniedDatabaseUrl(restoreUrl)).toBe(false);
    const adapter = createRealPgDumpDatabaseAdapter();
    const dump = await adapter.createLogicalDump({ jobId: "lab-job-3", databaseUrl });
    expect(dump.code).toBe("OK");
    if (dump.code !== "OK") return;

    // When restore URL equals source URL, restore --clean will wipe lab tables then recreate.
    const restored = await restoreCustomDumpToLab({
      dumpBytes: dump.bytes,
      databaseUrl: restoreUrl,
    });
    expect(restored.ok).toBe(true);

    const verify = new Client({ connectionString: restoreUrl });
    await verify.connect();
    try {
      const rows = await verify.query(
        `select count(*)::int as n from public.issm_backup_lab_rows where marker = $1`,
        [marker],
      );
      expect(rows.rows[0]?.n).toBe(3);
      const migrations = await verify.query(
        `select count(*)::int as n from public.schema_migrations where version = '20261022100000'`,
      );
      expect(migrations.rows[0]?.n).toBeGreaterThanOrEqual(1);
    } finally {
      await verify.end();
    }
  }, 180_000);

  it("classifies corrupted dump and bad credentials", async () => {
    const corrupt = await restoreCustomDumpToLab({
      dumpBytes: Buffer.from("not-a-pg-dump"),
      databaseUrl: restoreUrl,
    });
    expect(corrupt.ok).toBe(false);
    if (!corrupt.ok) {
      expect(["CORRUPT", "FAILED"]).toContain(corrupt.code);
    }

    const badUrl = restoreUrl.replace(/\/\/([^:]+):([^@]+)@/, "//baduser:badpass@");
    if (badUrl !== restoreUrl && !isDeniedDatabaseUrl(badUrl)) {
      const adapter = createRealPgDumpDatabaseAdapter();
      const dump = await adapter.createLogicalDump({ jobId: "lab-job-4", databaseUrl });
      if (dump.code === "OK") {
        const bad = await restoreCustomDumpToLab({
          dumpBytes: dump.bytes,
          databaseUrl: badUrl,
        });
        expect(bad.ok).toBe(false);
        if (!bad.ok) {
          expect(["BAD_CREDENTIALS", "FAILED"]).toContain(bad.code);
        }
      }
    }
  }, 180_000);

  it("refuses production host fragments", async () => {
    expect(
      isDeniedDatabaseUrl("postgresql://u:p@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres"),
    ).toBe(true);
    const denied = await restoreCustomDumpToLab({
      dumpBytes: Buffer.from("x"),
      databaseUrl: "postgresql://u:p@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres",
    });
    expect(denied.ok).toBe(false);
    if (!denied.ok) expect(denied.code).toBe("DENIED_HOST");
  });
});
