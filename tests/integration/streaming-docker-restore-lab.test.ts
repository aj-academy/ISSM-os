/**
 * Owner-approved disposable Docker PG15 streaming backup/restore lab.
 * Synthetic data only. Never targets Production/QA hosts.
 */
import { createHash, randomBytes } from "node:crypto";
import { copyFile, mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { toBackupKeyMaterial } from "@/lib/disaster-recovery/backup-encryption";
import {
  BACKUP_STREAM_FORMAT,
  bestEffortUnlinkPlaintext,
  decryptBackupFileStream,
  readStreamingArtifactManifest,
  verifyEncryptedArtifactSha256,
} from "@/lib/disaster-recovery/streaming-file-encryption";
import {
  createDiskBackedPgDump,
  isDeniedDatabaseUrl,
} from "@/server/services/disaster-recovery/adapters/pg-dump-worker";
import { restoreCustomDumpFileToLab } from "@/server/services/disaster-recovery/adapters/pg-restore-lab";
import { runStreamingDatabaseBackupStage } from "@/server/services/disaster-recovery/streaming-database-backup";
import { spawn } from "node:child_process";

const enabled = (process.env.ISSM_STREAMING_DOCKER_LAB ?? "").trim() === "1";
const describeLab = enabled ? describe : describe.skip;

const SOURCE_URL =
  process.env.ISSM_BACKUP_DATABASE_URL ??
  "postgresql://issm_lab:issm_lab_only_synth@127.0.0.1:55432/issm_backup_source";
const TARGET_URL =
  process.env.ISSM_BACKUP_RESTORE_DATABASE_URL ??
  "postgresql://issm_lab:issm_lab_only_synth@127.0.0.1:55433/issm_restore_target";
const ARTIFACT_DIR =
  process.env.ISSM_STREAMING_LAB_DIR ?? "E:\\ISSM-backup-staging\\lab\\artifacts";

function run(bin: string, args: string[], timeoutMs = 120_000): Promise<{
  code: number;
  stdout: string;
  stderr: string;
}> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${bin} timed out`));
    }, timeoutMs);
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function dockerExecSql(container: string, db: string, sql: string): Promise<string> {
  const result = await run("docker", [
    "exec",
    "-u",
    "postgres",
    container,
    "psql",
    "-U",
    "issm_lab",
    "-d",
    db,
    "-At",
    "-c",
    sql,
  ]);
  if (result.code !== 0) {
    throw new Error(`psql failed: ${result.stderr || result.stdout}`);
  }
  return result.stdout.trim();
}

describeLab("streaming Docker PG15 backup/restore lab", () => {
  const key = toBackupKeyMaterial(randomBytes(32));
  const wrongKey = toBackupKeyMaterial(randomBytes(32));
  let heapDeltaBytes = 0;

  afterAll(async () => {
    // Preserve report JSON; remove plaintext dumps only.
    for (const name of ["database.dump", "database.dump.partial", "restored.dump", "restored.dump.partial"]) {
      await rm(path.join(ARTIFACT_DIR, name), { force: true }).catch(() => undefined);
    }
  });

  it("rejects Production deny-list before any dump/restore", async () => {
    expect(isDeniedDatabaseUrl(SOURCE_URL)).toBe(false);
    expect(isDeniedDatabaseUrl(TARGET_URL)).toBe(false);
    expect(
      isDeniedDatabaseUrl("postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres"),
    ).toBe(true);

    const prevUrl = process.env.ISSM_BACKUP_DATABASE_URL;
    const prevDump = process.env.ISSM_BACKUP_PG_DUMP_PATH;
    process.env.ISSM_BACKUP_DATABASE_URL =
      "postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres?sslmode=require";
    process.env.ISSM_BACKUP_PG_DUMP_PATH =
      process.env.ISSM_BACKUP_PG_DUMP_PATH ||
      "C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe";
    try {
      const denied = await createDiskBackedPgDump({
        dumpPath: path.join(ARTIFACT_DIR, "should-not-exist.dump"),
      });
      expect(denied.code).toBe("DENIED_HOST");
      const restore = await restoreCustomDumpFileToLab({
        dumpPath: path.join(ARTIFACT_DIR, "missing.dump"),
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

  it("runs disk-backed dump, streaming encrypt/decrypt, restore, and verifies data", async () => {
    await mkdir(ARTIFACT_DIR, { recursive: true });
    await rm(path.join(ARTIFACT_DIR, "database.dump"), { force: true }).catch(() => undefined);

    // Version-matched PG15 dump via official postgres:15 container tooling.
    const dumpInContainer = "/tmp/issm_streaming_lab.dump";
    const dumpHost = path.join(ARTIFACT_DIR, "database.dump");
    const dumpCmd = await run("docker", [
      "exec",
      "issm_backup_source",
      "pg_dump",
      "-U",
      "issm_lab",
      "-d",
      "issm_backup_source",
      "--format=custom",
      "--no-owner",
      "--no-acl",
      `--file=${dumpInContainer}`,
    ]);
    expect(dumpCmd.code, dumpCmd.stderr).toBe(0);
    const cp = await run("docker", ["cp", `issm_backup_source:${dumpInContainer}`, dumpHost]);
    expect(cp.code, cp.stderr).toBe(0);
    const dumpStat = await stat(dumpHost);
    expect(dumpStat.size).toBeGreaterThan(1000);

    const dumpSha = createHash("sha256").update(await readFile(dumpHost)).digest("hex");

    // Exercise host createDiskBackedPgDump deny-safe path against disposable source.
    // Note: Windows host may only have newer pg_dump; that dump is NOT restored into PG15
    // because newer clients can emit settings (e.g. transaction_timeout) PG15 rejects.
    process.env.ISSM_BACKUP_DATABASE_URL = SOURCE_URL;
    process.env.ISSM_BACKUP_PG_DUMP_PATH =
      process.env.ISSM_BACKUP_PG_DUMP_PATH ||
      "C:\\Program Files\\PostgreSQL\\17\\bin\\pg_dump.exe";
    process.env.ISSM_BACKUP_PG_RESTORE_PATH =
      process.env.ISSM_BACKUP_PG_RESTORE_PATH ||
      "C:\\Program Files\\PostgreSQL\\17\\bin\\pg_restore.exe";
    const adapterDumpPath = path.join(ARTIFACT_DIR, "adapter-disk.dump");
    const adapterDump = await createDiskBackedPgDump({ dumpPath: adapterDumpPath });
    expect(adapterDump.code, adapterDump.code !== "OK" ? adapterDump.message : "").toBe("OK");
    if (adapterDump.code === "OK") {
      expect(adapterDump.dumpBytes).toBeGreaterThan(1000);
      await bestEffortUnlinkPlaintext(adapterDumpPath);
    }

    if (typeof globalThis.gc === "function") globalThis.gc();
    const heapBefore = process.memoryUsage().heapUsed;

    const stageDir = path.join(ARTIFACT_DIR, "stage");
    await rm(stageDir, { recursive: true, force: true }).catch(() => undefined);
    // Re-copy PG15 dump if a prior stage cleaned a shared path.
    const ensureDump = await run("docker", [
      "cp",
      `issm_backup_source:${dumpInContainer}`,
      dumpHost,
    ]);
    expect(ensureDump.code, ensureDump.stderr).toBe(0);

    const stage = await runStreamingDatabaseBackupStage({
      stagingDir: stageDir,
      jobId: "streaming-docker-lab-1",
      keyMaterial: key,
      plaintextDumpPath: dumpHost,
    });
    expect(stage.code).toBe("OK");
    if (stage.code !== "OK") return;

    expect(stage.format).toBe(BACKUP_STREAM_FORMAT);
    expect(stage.plaintextCleanup.removed).toBe(true);
    expect(stage.encrypt.header.plainSha256).toBe(dumpSha);

    const manifest = await readStreamingArtifactManifest(stage.manifestPath);
    expect(manifest.artifactSha256).toBe(stage.encrypt.artifactSha256);
    expect(await verifyEncryptedArtifactSha256(stage.encryptedPath, manifest.artifactSha256)).toBe(
      true,
    );

    const restoredDump = path.join(ARTIFACT_DIR, "restored.dump");
    const decrypted = await decryptBackupFileStream({
      encryptedPath: stage.encryptedPath,
      outputPath: restoredDump,
      keyMaterial: key,
    });
    expect(decrypted.plainSha256).toBe(dumpSha);

    if (typeof globalThis.gc === "function") globalThis.gc();
    heapDeltaBytes = process.memoryUsage().heapUsed - heapBefore;

    // Restore with version-matched PG15 tooling into isolated target only.
    const restoreInContainer = "/tmp/issm_streaming_lab_restore.dump";
    const cpIn = await run("docker", [
      "cp",
      restoredDump,
      `issm_restore_target:${restoreInContainer}`,
    ]);
    expect(cpIn.code, cpIn.stderr).toBe(0);
    const restoreCmd = await run("docker", [
      "exec",
      "issm_restore_target",
      "pg_restore",
      "-U",
      "issm_lab",
      "-d",
      "issm_restore_target",
      "--clean",
      "--if-exists",
      "--no-owner",
      "--no-acl",
      restoreInContainer,
    ]);
    // pg_restore may return 1 for harmless notices; require no fatal error.
    expect(restoreCmd.stderr.toLowerCase()).not.toMatch(/fatal|password authentication failed/);
    expect(
      restoreCmd.code === 0 || restoreCmd.code === 1,
      restoreCmd.stderr || restoreCmd.stdout,
    ).toBe(true);

    // Host restore adapter must still refuse Production; disposable PG15 restore is done above
    // with matching major clients to avoid cross-major session GUCs.
    const deniedHostRestore = await restoreCustomDumpFileToLab({
      dumpPath: restoredDump,
      databaseUrl: "postgresql://x@db.ulfpefapjpglqrqbmgxp.supabase.co:5432/postgres",
    });
    expect(deniedHostRestore.ok).toBe(false);
    if (!deniedHostRestore.ok) expect(deniedHostRestore.code).toBe("DENIED_HOST");

    const sourceChecksum = await dockerExecSql(
      "issm_backup_source",
      "issm_backup_source",
      "SELECT student_count || ',' || attendance_count || ',' || ledger_count || ',' || row_checksum FROM public.synthetic_lab_checksum;",
    );
    const targetChecksum = await dockerExecSql(
      "issm_restore_target",
      "issm_restore_target",
      "SELECT student_count || ',' || attendance_count || ',' || ledger_count || ',' || row_checksum FROM public.synthetic_lab_checksum;",
    );
    expect(targetChecksum).toBe(sourceChecksum);
    expect(sourceChecksum.startsWith("3,6,1,")).toBe(true);

    const sourceFk = await dockerExecSql(
      "issm_backup_source",
      "issm_backup_source",
      "SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.synthetic_attendance'::regclass AND contype = 'f';",
    );
    const targetFk = await dockerExecSql(
      "issm_restore_target",
      "issm_restore_target",
      "SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.synthetic_attendance'::regclass AND contype = 'f';",
    );
    expect(targetFk).toBe(sourceFk);
    expect(Number(sourceFk)).toBeGreaterThanOrEqual(1);

    const sourceCols = await dockerExecSql(
      "issm_backup_source",
      "issm_backup_source",
      "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='synthetic_attendance';",
    );
    const targetCols = await dockerExecSql(
      "issm_restore_target",
      "issm_restore_target",
      "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='synthetic_attendance';",
    );
    expect(targetCols).toBe(sourceCols);

    const ledger = await dockerExecSql(
      "issm_restore_target",
      "issm_restore_target",
      "SELECT version || ':' || name FROM public.schema_migrations WHERE version='20261112000100';",
    );
    expect(ledger).toBe("20261112000100:synthetic_streaming_lab_seed");

    const report = {
      dumpSha256: dumpSha,
      artifactSha256: stage.encrypt.artifactSha256,
      sourceChecksum,
      targetChecksum,
      heapDeltaBytes,
      format: stage.format,
    };
    await writeFile(
      path.join(ARTIFACT_DIR, "streaming-lab-report.json"),
      `${JSON.stringify(report, null, 2)}\n`,
      "utf8",
    );
  }, 300_000);

  it("rejects wrong key and corrupt ciphertext; cleans partials", async () => {
    const enc = path.join(ARTIFACT_DIR, "stage", "database.dump.enc");
    await expect(
      decryptBackupFileStream({
        encryptedPath: enc,
        outputPath: path.join(ARTIFACT_DIR, "wrong-key.out"),
        keyMaterial: wrongKey,
      }),
    ).rejects.toThrow(/BACKUP_KEY_VERSION_MISMATCH|authenticate|Unsupported state|auth/i);

    const corruptCopy = path.join(ARTIFACT_DIR, "corrupt.dump.enc");
    await copyFile(enc, corruptCopy);
    const fh = await open(corruptCopy, "r+");
    try {
      const st = await fh.stat();
      await fh.write(Buffer.from([0xa5]), 0, 1, Math.max(32, Math.floor(st.size / 2)));
    } finally {
      await fh.close();
    }
    await expect(
      decryptBackupFileStream({
        encryptedPath: corruptCopy,
        outputPath: path.join(ARTIFACT_DIR, "corrupt.out"),
        keyMaterial: key,
      }),
    ).rejects.toThrow();

    const partial = path.join(ARTIFACT_DIR, "interrupt.enc.partial");
    await writeFile(partial, "partial-artifact");
    const cleanup = await bestEffortUnlinkPlaintext(partial);
    expect(cleanup.removed).toBe(true);

    // Memory remained bounded during prior streaming stage (allow GC noise).
    expect(heapDeltaBytes).toBeLessThan(96 * 1024 * 1024);
  }, 120_000);
});
