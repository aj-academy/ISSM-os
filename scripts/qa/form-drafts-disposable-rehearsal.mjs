#!/usr/bin/env node
/**
 * Disposable-only rehearsal for platform_form_drafts migration.
 *
 * SAFETY:
 * - Refuses known Production and shared QA project refs / URLs.
 * - Requires ISSM_DISPOSABLE_DATABASE_URL (or DATABASE_URL_DISPOSABLE).
 * - Does NOT enable ISSM_FORM_DRAFTS_ENABLED.
 * - Does NOT apply to shared QA or Production.
 *
 * Usage:
 *   ISSM_DISPOSABLE_DATABASE_URL=postgres://... node scripts/qa/form-drafts-disposable-rehearsal.mjs
 *   node scripts/qa/form-drafts-disposable-rehearsal.mjs --static-only
 */

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const migrationPath = path.join(
  root,
  "supabase/migrations/20261114140000_platform_form_drafts.sql",
);

const FORBIDDEN_REFS = new Set(["ulfpefapjpglqrqbmgxp", "wfjfqrhrvfxhtehipnwv"]);
const staticOnly = process.argv.includes("--static-only");

function assertSafeConnectionString(url) {
  const lower = String(url).toLowerCase();
  for (const ref of FORBIDDEN_REFS) {
    if (lower.includes(ref)) {
      throw new Error(
        `Refusing disposable rehearsal against forbidden project ref ${ref} (shared QA/Production).`,
      );
    }
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    throw new Error("Disposable URL must be a postgres connection string.");
  }
}

function staticValidate() {
  if (!existsSync(migrationPath)) {
    throw new Error(`Missing migration: ${migrationPath}`);
  }
  const sql = readFileSync(migrationPath, "utf8");
  const required = [
    "create table if not exists public.platform_form_drafts",
    "enable row level security",
    "platform_form_drafts_select_own",
    "platform_form_drafts_insert_own",
    "platform_form_drafts_update_own",
    "platform_form_drafts_delete_own",
    "current_app_user_id()",
    "current_app_user_institution_id()",
    "platform_form_drafts_unique_owner",
  ];
  const missing = required.filter((needle) => !sql.includes(needle));
  if (missing.length) {
    throw new Error(`Migration static checks failed. Missing: ${missing.join(", ")}`);
  }
  return {
    ok: true,
    bytes: sql.length,
    rlsPolicies: 4,
    uniqueOwner: true,
    additiveOnly: !/drop table|alter table public\.(users|institutions)/i.test(sql),
  };
}

async function liveRehearsal(databaseUrl) {
  assertSafeConnectionString(databaseUrl);
  const pg = await import("pg");
  const client = new pg.default.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("begin");
    const sql = readFileSync(migrationPath, "utf8");
    await client.query(sql);

    const table = await client.query(`
      select to_regclass('public.platform_form_drafts') as reg
    `);
    if (!table.rows[0]?.reg) throw new Error("Table not created");

    const policies = await client.query(`
      select polname from pg_policy
      where polrelid = 'public.platform_form_drafts'::regclass
      order by polname
    `);

    // Rollback keeps the disposable DB clean for repeat runs unless --commit is passed.
    if (process.argv.includes("--commit")) {
      await client.query("commit");
    } else {
      await client.query("rollback");
    }

    return {
      ok: true,
      policyCount: policies.rowCount,
      policies: policies.rows.map((r) => r.polname),
      committed: process.argv.includes("--commit"),
    };
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // ignore
    }
    throw error;
  } finally {
    await client.end();
  }
}

const staticResult = staticValidate();
console.log(JSON.stringify({ phase: "static", ...staticResult }, null, 2));

if (staticOnly) {
  console.log(
    JSON.stringify(
      {
        phase: "live",
        status: "SKIPPED",
        reason: "--static-only",
        sharedQaMigration: "NOT_AUTHORISED",
        productionChanges: "NONE",
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const disposable =
  process.env.ISSM_DISPOSABLE_DATABASE_URL || process.env.DATABASE_URL_DISPOSABLE || "";

if (!disposable) {
  console.log(
    JSON.stringify(
      {
        phase: "live",
        status: "BLOCKED",
        reason: "ISSM_DISPOSABLE_DATABASE_URL unset; Docker/psql disposable host unavailable",
        sharedQaMigration: "NOT_AUTHORISED",
        productionChanges: "NONE",
        next: "Provision a disposable Postgres and re-run without --static-only",
      },
      null,
      2,
    ),
  );
  process.exit(2);
}

const live = await liveRehearsal(disposable);
console.log(JSON.stringify({ phase: "live", status: "PASS", ...live }, null, 2));
