#!/usr/bin/env node
/**
 * Phase 6B backup worker entrypoint (dedicated host / Actions only).
 *
 * Fail closed by default. Does NOT run on Vercel.
 * Does NOT connect to production unless explicitly configured AND confirmed.
 *
 * Usage:
 *   npm run backup:worker -- --confirm RUN_BACKUP --type DATABASE
 *
 * Lab execution of the TypeScript orchestrator is covered by:
 *   npx vitest run tests/unit/data-protection-phase6b-backup-worker.test.ts
 *
 * Real pg_dump requires ISSM_BACKUP_PG_DUMP_PATH + disposable ISSM_BACKUP_DATABASE_URL
 * on a dedicated host (not this guard alone).
 */

function arg(name, fallback = null) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const confirm = arg("--confirm", "");
const backupType = (arg("--type", "DATABASE") || "DATABASE").toUpperCase();

if (process.env.VERCEL === "1" || process.env.VERCEL_ENV) {
  console.error("Refusing: backup worker cannot run inside Vercel.");
  process.exit(2);
}

if (confirm !== "RUN_BACKUP") {
  console.error("Refusing: pass --confirm RUN_BACKUP (explicit acknowledgment).");
  console.error("Production schedule remains OFF unless ISSM_BACKUP_SCHEDULE_ENABLED=true.");
  console.error("Run unit tests for the orchestrator: vitest run tests/unit/data-protection-phase6b-backup-worker.test.ts");
  process.exit(1);
}

const workerEnabled = String(process.env.ISSM_BACKUP_WORKER_ENABLED || "")
  .trim()
  .toLowerCase();
if (workerEnabled !== "true" && workerEnabled !== "1" && workerEnabled !== "yes") {
  console.error("Refusing: ISSM_BACKUP_WORKER_ENABLED is OFF (default).");
  process.exit(1);
}

const scheduleEnabled = String(process.env.ISSM_BACKUP_SCHEDULE_ENABLED || "")
  .trim()
  .toLowerCase();
if (scheduleEnabled !== "true" && scheduleEnabled !== "1" && scheduleEnabled !== "yes") {
  console.error(
    "Refusing: ISSM_BACKUP_SCHEDULE_ENABLED is OFF — no production cron activation.",
  );
  process.exit(1);
}

if (!["DATABASE", "STORAGE_OBJECTS", "COMBINED"].includes(backupType)) {
  console.error("Invalid --type. Use DATABASE | STORAGE_OBJECTS | COMBINED.");
  process.exit(1);
}

const encryptionKey = String(process.env.ISSM_BACKUP_ENCRYPTION_KEY || "").trim();
if (!encryptionKey) {
  console.error("Refusing: ISSM_BACKUP_ENCRYPTION_KEY is NOT CONFIGURED.");
  process.exit(1);
}

console.log(
  JSON.stringify({
    event: "backup_worker_guard_passed",
    backupType,
    note:
      "Guard passed. Live pg_dump/Storage execution requires the dedicated host modules under src/server/services/disaster-recovery/worker. CI/Vercel cannot activate the worker automatically.",
    vercel: false,
    scheduleEnabled: true,
    workerEnabled: true,
  }),
);

// Fail closed in shared CI: do not execute live dumps from this repository workflow path.
if (process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true") {
  console.error(
    "Refusing live execution inside CI/Actions. Use an authorized dedicated host after owner approval.",
  );
  process.exit(1);
}

console.error(
  "Live host runner: invoke the TypeScript orchestrator (runWorkerBackupJob) with real adapters on this machine. See scripts/data-protection/PHASE6B_BACKUP_WORKER.md.",
);
process.exit(1);
