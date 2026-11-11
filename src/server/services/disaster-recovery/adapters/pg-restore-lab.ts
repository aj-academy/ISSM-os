/**
 * Lab-only pg_restore helpers for disposable databases.
 * Never import from Next.js request handlers. Never target production hosts.
 */

import { spawn } from "node:child_process";
import { writeFile, unlink, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { isDeniedDatabaseUrl } from "@/server/services/disaster-recovery/adapters/pg-dump-worker";

export type PgRestoreLabResult =
  | { ok: true; notes: string[] }
  | { ok: false; code: "DENIED_HOST" | "FAILED" | "CORRUPT" | "BAD_CREDENTIALS"; message: string };

function envRestorePath(): string {
  return (
    (process.env.ISSM_BACKUP_PG_RESTORE_PATH ?? "").trim() ||
    (process.env.ISSM_BACKUP_PG_DUMP_PATH ?? "").trim().replace(/pg_dump(\.exe)?$/i, "pg_restore$1")
  );
}

async function runCommand(
  bin: string,
  args: string[],
  opts?: { timeoutMs?: number },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    const timer =
      opts?.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            child.kill("SIGTERM");
            reject(new Error(`Command timed out after ${opts.timeoutMs}ms`));
          }, opts.timeoutMs)
        : null;
    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

/**
 * Restore a custom-format dump into an isolated lab database URL.
 */
export async function restoreCustomDumpToLab(input: {
  dumpBytes: Buffer;
  databaseUrl: string;
  timeoutMs?: number;
}): Promise<PgRestoreLabResult> {
  if (isDeniedDatabaseUrl(input.databaseUrl)) {
    return {
      ok: false,
      code: "DENIED_HOST",
      message: "Refusing restore to denied production host fragment.",
    };
  }
  const restoreBin = envRestorePath();
  if (!restoreBin) {
    return {
      ok: false,
      code: "FAILED",
      message: "pg_restore path not configured (ISSM_BACKUP_PG_RESTORE_PATH).",
    };
  }

  const dir = await mkdtemp(path.join(tmpdir(), "issm-pg-restore-"));
  const dumpPath = path.join(dir, "lab.dump");
  await writeFile(dumpPath, input.dumpBytes);

  try {
    return await restoreCustomDumpFileToLab({
      dumpPath,
      databaseUrl: input.databaseUrl,
      timeoutMs: input.timeoutMs,
    });
  } finally {
    await unlink(dumpPath).catch(() => undefined);
  }
}

/**
 * Restore from an on-disk custom-format dump (streaming backup decrypt output).
 * Production host deny-list remains enforced.
 */
export async function restoreCustomDumpFileToLab(input: {
  dumpPath: string;
  databaseUrl: string;
  timeoutMs?: number;
}): Promise<PgRestoreLabResult> {
  if (isDeniedDatabaseUrl(input.databaseUrl)) {
    return {
      ok: false,
      code: "DENIED_HOST",
      message: "Refusing restore to denied production host fragment.",
    };
  }
  const restoreBin = envRestorePath();
  if (!restoreBin) {
    return {
      ok: false,
      code: "FAILED",
      message: "pg_restore path not configured (ISSM_BACKUP_PG_RESTORE_PATH).",
    };
  }

  try {
    const result = await runCommand(
      restoreBin,
      [
        "--clean",
        "--if-exists",
        "--no-owner",
        "--no-acl",
        "--dbname",
        input.databaseUrl,
        input.dumpPath,
      ],
      { timeoutMs: input.timeoutMs ?? 10 * 60_000 },
    );
    const combined = `${result.stdout}\n${result.stderr}`.toLowerCase();
    if (result.code !== 0) {
      if (/password authentication failed|fe_sendauth|authentication failed/.test(combined)) {
        return { ok: false, code: "BAD_CREDENTIALS", message: result.stderr.slice(0, 400) };
      }
      if (/corrupt|not a valid|archive|unexpected|invalid/.test(combined)) {
        return { ok: false, code: "CORRUPT", message: result.stderr.slice(0, 400) };
      }
      return { ok: false, code: "FAILED", message: result.stderr.slice(0, 400) };
    }
    return {
      ok: true,
      notes: [
        "pg_restore completed into lab database from disk dump.",
        "Physical purge not authorized.",
      ],
    };
  } catch (error) {
    return {
      ok: false,
      code: "FAILED",
      message: error instanceof Error ? error.message : "pg_restore failed",
    };
  }
}
