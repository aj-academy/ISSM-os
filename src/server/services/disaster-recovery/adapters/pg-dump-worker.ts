/**
 * Phase 6B real pg_dump worker adapter (Node CLI / dedicated host only).
 * Never import from Next.js request handlers.
 */

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { access } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import path from "node:path";
import type { DatabaseBackupAdapter, DatabaseBackupAdapterResult } from "@/server/services/disaster-recovery/adapters/database-backup";

const DEFAULT_DENY_HOST_FRAGMENTS = [
  "ulfpefapjpglqrqbmgxp", // production project ref — never auto-target
];

export type PgDumpPreflight = {
  ok: boolean;
  pgDumpPath: string;
  pgDumpVersion: string | null;
  databaseUrlConfigured: boolean;
  sslMode: string | null;
  deniedHost: boolean;
  notes: string[];
  errors: string[];
};

function envDumpPath(): string {
  return (process.env.ISSM_BACKUP_PG_DUMP_PATH ?? "").trim();
}

function envDatabaseUrl(): string {
  return (process.env.ISSM_BACKUP_DATABASE_URL ?? "").trim();
}

function denyFragments(): string[] {
  const extra = (process.env.ISSM_BACKUP_DENY_DATABASE_HOST_SUBSTRINGS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return [...DEFAULT_DENY_HOST_FRAGMENTS, ...extra];
}

export function isDeniedDatabaseUrl(databaseUrl: string): boolean {
  const lower = databaseUrl.toLowerCase();
  return denyFragments().some((frag) => lower.includes(frag.toLowerCase()));
}

function parseSslMode(databaseUrl: string): string | null {
  try {
    const u = new URL(databaseUrl);
    return u.searchParams.get("sslmode");
  } catch {
    return null;
  }
}

async function runCommand(
  bin: string,
  args: string[],
  opts?: { env?: NodeJS.ProcessEnv; timeoutMs?: number },
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      env: { ...process.env, ...opts?.env },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    let stderr = "";
    const timer =
      opts?.timeoutMs && opts.timeoutMs > 0
        ? setTimeout(() => {
            child.kill("SIGTERM");
            reject(new Error(`Command timed out after ${opts.timeoutMs}ms`));
          }, opts.timeoutMs)
        : null;
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString("utf8");
    });
    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? 1, stdout: Buffer.concat(chunks), stderr });
    });
  });
}

export async function preflightPgDump(): Promise<PgDumpPreflight> {
  const pgDumpPath = envDumpPath();
  const databaseUrl = envDatabaseUrl();
  const notes: string[] = [];
  const errors: string[] = [];
  let pgDumpVersion: string | null = null;
  let deniedHost = false;

  if (!pgDumpPath) errors.push("ISSM_BACKUP_PG_DUMP_PATH is not set.");
  if (!databaseUrl) errors.push("ISSM_BACKUP_DATABASE_URL is not set.");

  if (databaseUrl) {
    deniedHost = isDeniedDatabaseUrl(databaseUrl);
    if (deniedHost) {
      errors.push("Database URL matches a denied production host fragment — refusing.");
    }
    const ssl = parseSslMode(databaseUrl);
    if (!ssl || (ssl !== "require" && ssl !== "verify-full" && ssl !== "verify-ca")) {
      notes.push(
        `sslmode=${ssl ?? "unset"} — prefer sslmode=require (or verify-full) for remote backups.`,
      );
    }
  }

  if (pgDumpPath) {
    const looksLikeAbsoluteOrRelativeFile =
      pgDumpPath.includes("/") || pgDumpPath.includes("\\") || /^[A-Za-z]:/.test(pgDumpPath);
    if (looksLikeAbsoluteOrRelativeFile) {
      try {
        await access(pgDumpPath, fsConstants.X_OK);
      } catch {
        try {
          await access(pgDumpPath, fsConstants.F_OK);
          notes.push("pg_dump path exists but may not be marked executable on this OS.");
        } catch {
          errors.push(`pg_dump path not found: ${pgDumpPath}`);
        }
      }
    } else {
      notes.push("pg_dump basename will be resolved via PATH at execution time.");
    }
    if (errors.length === 0) {
      try {
        const ver = await runCommand(pgDumpPath, ["--version"], { timeoutMs: 15_000 });
        if (ver.code === 0) {
          pgDumpVersion = ver.stdout.toString("utf8").trim() || ver.stderr.trim();
        } else {
          errors.push(`pg_dump --version failed: ${ver.stderr.slice(0, 200)}`);
        }
      } catch (error) {
        errors.push(
          `Unable to execute pg_dump: ${error instanceof Error ? error.message : "unknown"}`,
        );
      }
    }
  }

  notes.push(
    "pg_dump alone is not a complete Supabase platform backup (Storage bytes / Edge / secrets excluded).",
  );

  return {
    ok: errors.length === 0,
    pgDumpPath,
    pgDumpVersion,
    databaseUrlConfigured: Boolean(databaseUrl),
    sslMode: databaseUrl ? parseSslMode(databaseUrl) : null,
    deniedHost,
    notes,
    errors,
  };
}

export type DiskBackedPgDumpResult =
  | {
      code: "OK";
      dumpPath: string;
      format: "custom";
      dumpSha256: string;
      dumpBytes: number;
      includedSchemas: string[];
      notes: string[];
    }
  | { code: "NOT_CONFIGURED"; message: string }
  | { code: "FAILED"; message: string }
  | { code: "DENIED_HOST"; message: string };

/**
 * Disk-backed pg_dump for large databases.
 * Writes `--file=<dumpPath>` so the dump is never buffered entirely in Node RAM.
 * Production host deny-list remains enforced.
 */
export async function createDiskBackedPgDump(input: {
  dumpPath: string;
  databaseUrl?: string | null;
  timeoutMs?: number;
}): Promise<DiskBackedPgDumpResult> {
  // Deny-list before client preflight so Production refusal does not depend on pg_dump install.
  const allowUrl = envDatabaseUrl();
  const requested = (input.databaseUrl ?? allowUrl).trim();
  if (isDeniedDatabaseUrl(requested) || isDeniedDatabaseUrl(allowUrl)) {
    return {
      code: "DENIED_HOST",
      message: "Denied database host — refusing dump.",
    };
  }
  if (!requested || requested !== allowUrl) {
    return {
      code: "FAILED",
      message: "Database URL mismatch — refusing dump (fail closed).",
    };
  }

  const preflight = await preflightPgDump();
  if (!preflight.ok) {
    return {
      code: "NOT_CONFIGURED",
      message: preflight.errors.join(" ") || "pg_dump preflight failed.",
    };
  }

  const partialPath = `${input.dumpPath}.partial`;
  try {
    await access(path.dirname(input.dumpPath), fsConstants.W_OK).catch(async () => {
      // dirname may not exist yet — caller should create staging dirs
    });
  } catch {
    // ignore; dump will fail clearly
  }

  const { unlink, rename, stat } = await import("node:fs/promises");
  const { createHash } = await import("node:crypto");
  const { createReadStream } = await import("node:fs");

  await unlink(partialPath).catch(() => undefined);
  await unlink(input.dumpPath).catch(() => undefined);

  const args = [
    "--format=custom",
    "--no-owner",
    "--no-acl",
    `--file=${partialPath}`,
    "--dbname",
    allowUrl,
  ];

  try {
    const result = await runCommand(preflight.pgDumpPath, args, {
      timeoutMs: input.timeoutMs ?? 30 * 60_000,
    });
    if (result.code !== 0) {
      await unlink(partialPath).catch(() => undefined);
      return {
        code: "FAILED",
        message: `pg_dump exited ${result.code}: ${result.stderr.slice(0, 400)}`,
      };
    }
    const st = await stat(partialPath);
    if (!st.isFile() || st.size <= 0) {
      await unlink(partialPath).catch(() => undefined);
      return { code: "FAILED", message: "pg_dump produced empty output file." };
    }

    const hash = createHash("sha256");
    let bytes = 0;
    await new Promise<void>((resolve, reject) => {
      const stream = createReadStream(partialPath, { highWaterMark: 1024 * 1024 });
      stream.on("data", (chunk: Buffer) => {
        bytes += chunk.byteLength;
        hash.update(chunk);
      });
      stream.on("error", reject);
      stream.on("end", () => resolve());
    });
    await rename(partialPath, input.dumpPath);

    return {
      code: "OK",
      dumpPath: input.dumpPath,
      format: "custom",
      dumpSha256: hash.digest("hex"),
      dumpBytes: bytes,
      includedSchemas: ["public"],
      notes: [
        ...preflight.notes,
        `pg_dump version: ${preflight.pgDumpVersion ?? "unknown"}`,
        "disk-backed dump (not buffered in Node heap)",
        "Auth schema inclusion depends on role privileges (PARTIAL).",
        "supabase_migrations included when present and role-permitted.",
      ],
    };
  } catch (error) {
    await unlink(partialPath).catch(() => undefined);
    return {
      code: "FAILED",
      message: error instanceof Error ? error.message : "pg_dump failed.",
    };
  }
}

/**
 * Real pg_dump adapter for the dedicated worker.
 * Lab/small DBs may use stdout buffering; prefer createDiskBackedPgDump for large DBs.
 */
export function createRealPgDumpDatabaseAdapter(options?: {
  /** Soft cap to avoid OOM in CI/lab. Default 256 MiB. */
  maxBytes?: number;
  timeoutMs?: number;
}): DatabaseBackupAdapter {
  const maxBytes = options?.maxBytes ?? 256 * 1024 * 1024;
  const timeoutMs = options?.timeoutMs ?? 10 * 60_000;

  return {
    isConfigured: () => Boolean(envDumpPath() && envDatabaseUrl()),
    async createLogicalDump(input): Promise<DatabaseBackupAdapterResult> {
      const preflight = await preflightPgDump();
      if (!preflight.ok) {
        return {
          code: "NOT_CONFIGURED",
          message: preflight.errors.join(" ") || "pg_dump preflight failed.",
        };
      }
      const allowUrl = envDatabaseUrl();
      if (!input.databaseUrl || input.databaseUrl !== allowUrl) {
        return {
          code: "FAILED",
          message: "Database URL mismatch — refusing dump (fail closed).",
        };
      }
      if (isDeniedDatabaseUrl(allowUrl)) {
        return {
          code: "FAILED",
          message: "Denied database host — refusing dump.",
        };
      }

      const args = [
        "--format=custom",
        "--no-owner",
        "--no-acl",
        "--dbname",
        allowUrl,
      ];
      try {
        const result = await runCommand(preflight.pgDumpPath, args, { timeoutMs });
        if (result.code !== 0) {
          return {
            code: "FAILED",
            message: `pg_dump exited ${result.code}: ${result.stderr.slice(0, 400)}`,
          };
        }
        if (result.stdout.byteLength === 0) {
          return { code: "FAILED", message: "pg_dump produced empty output." };
        }
        if (result.stdout.byteLength > maxBytes) {
          return {
            code: "FAILED",
            message: `Dump exceeded maxBytes=${maxBytes}; use streaming stage path.`,
          };
        }
        const digest = createHash("sha256").update(result.stdout).digest("hex");
        return {
          code: "OK",
          bytes: result.stdout,
          format: "custom",
          includedSchemas: ["public"],
          notes: [
            ...preflight.notes,
            `pg_dump version: ${preflight.pgDumpVersion ?? "unknown"}`,
            `dump_sha256=${digest}`,
            "Auth schema inclusion depends on role privileges (PARTIAL).",
            "supabase_migrations included when present and role-permitted.",
          ],
        };
      } catch (error) {
        return {
          code: "FAILED",
          message: error instanceof Error ? error.message : "pg_dump failed.",
        };
      }
    },
  };
}
