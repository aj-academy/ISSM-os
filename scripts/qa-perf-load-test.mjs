#!/usr/bin/env node
/**
 * Isolated QA performance load harness for ISSM OS.
 * Refuses Production project refs and the live application host.
 *
 * Usage:
 *   node scripts/qa-perf-load-test.mjs --dry-run
 *   node scripts/qa-perf-load-test.mjs --users=100 --duration-sec=30
 *
 * Full 10-minute 100/300/600/1000 stages require QA credentials, synthetic
 * users, and live communications disabled. This script will not start those
 * stages against Production.
 */

const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const PRODUCTION_HOST = "one.issm.in";
const QA_REF = "wfjfqrhrvfxhtehipnwv";

function arg(name, fallback = null) {
  const prefix = `--${name}=`;
  const hit = process.argv.find((value) => value.startsWith(prefix));
  if (hit) return hit.slice(prefix.length);
  if (process.argv.includes(`--${name}`)) return true;
  return fallback;
}

function refuseProduction(target) {
  const value = String(target ?? "").toLowerCase();
  if (value.includes(PRODUCTION_REF) || value.includes(PRODUCTION_HOST)) {
    throw new Error("Refusing Production load testing.");
  }
}

async function main() {
  const dryRun = Boolean(arg("dry-run", false));
  const users = Number(arg("users", "0"));
  const durationSec = Number(arg("duration-sec", "0"));
  const baseUrl = String(process.env.QA_LOAD_BASE_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "");
  const supabaseUrl = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");

  refuseProduction(baseUrl);
  refuseProduction(supabaseUrl);

  if (supabaseUrl && !supabaseUrl.includes(QA_REF) && !dryRun) {
    throw new Error("QA load testing requires the QA Supabase project.");
  }

  const plan = {
    qaProject: QA_REF,
    forbidden: [PRODUCTION_REF, PRODUCTION_HOST],
    stages: [100, 300, 600, 1000],
    communications: "must be disabled",
    identities: ["REAL counsellor", "TEST counsellor", "admissions admin", "single-campus admin", "dual-campus admin"],
  };

  if (dryRun || !users) {
    console.log(JSON.stringify({ ok: true, dryRun: true, plan }, null, 2));
    return;
  }

  if (![100, 300, 600, 1000].includes(users)) {
    throw new Error("users must be 100, 300, 600, or 1000.");
  }
  if (!baseUrl) {
    throw new Error("Set QA_LOAD_BASE_URL to the QA application origin.");
  }
  if (process.env.ISSM_QA_LOAD_COMMUNICATIONS_DISABLED !== "true") {
    throw new Error("Set ISSM_QA_LOAD_COMMUNICATIONS_DISABLED=true before QA load testing.");
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        started: false,
        reason:
          "Harness guards passed. Provide QA session cookies in QA_LOAD_COOKIE and re-run with an approved QA deployment to execute the mix.",
        users,
        durationSec: durationSec || 600,
        baseUrl,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
