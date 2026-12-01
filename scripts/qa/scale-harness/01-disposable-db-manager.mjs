/**
 * ISSM-OS CRM Scalability & Benchmark Harness: Disposable Database Manager
 *
 * Manages an isolated disposable PostgreSQL 17 cluster on D: drive (24.3+ GB free)
 * without touching shared QA or production.
 */

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

const PG_BIN_DIR = "D:/ISSM-private-pg17/pgsql/bin";
const DISPOSABLE_DATA_DIR = "D:/disposable-pg-bench/data";
const DISPOSABLE_PORT = 55444;
const SUPERUSER = "postgres";

export function checkPgBinaries() {
  const initdb = path.join(PG_BIN_DIR, "initdb.exe");
  const postgres = path.join(PG_BIN_DIR, "postgres.exe");
  const pg_ctl = path.join(PG_BIN_DIR, "pg_ctl.exe");
  return fs.existsSync(initdb) && fs.existsSync(postgres) && fs.existsSync(pg_ctl);
}

export function initDisposableCluster() {
  if (!checkPgBinaries()) {
    throw new Error(`PostgreSQL 17 binaries not found in ${PG_BIN_DIR}`);
  }
  if (!fs.existsSync(DISPOSABLE_DATA_DIR)) {
    fs.mkdirSync(DISPOSABLE_DATA_DIR, { recursive: true });
    console.log(`[DISPOSABLE-DB] Initializing new database cluster at ${DISPOSABLE_DATA_DIR}...`);
    const res = spawnSync(path.join(PG_BIN_DIR, "initdb.exe"), [
      "-D", DISPOSABLE_DATA_DIR,
      "-U", SUPERUSER,
      "-A", "trust",
      "-E", "UTF8",
      "--no-locale"
    ], { stdio: "inherit" });
    if (res.status !== 0) throw new Error(`initdb failed with exit code ${res.status}`);
  } else {
    console.log(`[DISPOSABLE-DB] Reusing existing cluster directory at ${DISPOSABLE_DATA_DIR}`);
  }
}

export async function startDisposableServer() {
  console.log(`[DISPOSABLE-DB] Starting PostgreSQL on port ${DISPOSABLE_PORT}...`);
  const logFile = path.join(path.dirname(DISPOSABLE_DATA_DIR), "server.log");
  const out = fs.openSync(logFile, "a");
  const child = spawn(path.join(PG_BIN_DIR, "postgres.exe"), [
    "-D", DISPOSABLE_DATA_DIR,
    "-p", String(DISPOSABLE_PORT),
    "-c", "listen_addresses=127.0.0.1",
    "-c", "max_connections=120",
    "-c", "shared_buffers=128MB"
  ], { detached: true, stdio: ["ignore", out, out] });
  child.unref();

  // Wait for server ready
  let attempts = 0;
  while (attempts < 30) {
    attempts++;
    await new Promise((r) => setTimeout(r, 500));
    try {
      const client = new Client({
        host: "127.0.0.1",
        port: DISPOSABLE_PORT,
        user: SUPERUSER,
        database: "postgres",
      });
      await client.connect();
      await client.query("SELECT 1;");
      await client.end();
      console.log(`[DISPOSABLE-DB] PostgreSQL is ready on 127.0.0.1:${DISPOSABLE_PORT} (PID ${child.pid})`);
      return { pid: child.pid, port: DISPOSABLE_PORT };
    } catch {}
  }
  throw new Error("[DISPOSABLE-DB] Server failed to start within 15 seconds.");
}

export async function stopDisposableServer() {
  console.log(`[DISPOSABLE-DB] Stopping PostgreSQL at ${DISPOSABLE_DATA_DIR}...`);
  spawnSync(path.join(PG_BIN_DIR, "pg_ctl.exe"), ["stop", "-D", DISPOSABLE_DATA_DIR, "-m", "fast"], {
    stdio: "inherit",
  });
}

export function getDisposableDbUrl() {
  return `postgresql://${SUPERUSER}@127.0.0.1:${DISPOSABLE_PORT}/postgres`;
}
