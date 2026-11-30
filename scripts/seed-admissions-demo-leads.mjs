/**
 * Seed DEMO_PERF admissions leads on QA only (never Production).
 *
 * Preferred (direct Postgres):
 *   Set ISSM_QA_DATABASE_URL in .env.qa.local to:
 *   postgresql://postgres:<PASSWORD>@db.wfjfqrhrvfxhtehipnwv.supabase.co:5432/postgres
 *
 *   CONFIRM_ADMISSIONS_DEMO_SEED=wfjfqrhrvfxhtehipnwv npm run admissions:demo-seed-5k
 *
 * Fallback: SUPABASE_SECRET_KEY + NEXT_PUBLIC_SUPABASE_URL in .env.qa.local (PostgREST).
 *
 * Safety:
 *   - Host must be db.wfjfqrhrvfxhtehipnwv.supabase.co or *.wfjfqrhrvfxhtehipnwv.supabase.co
 *   - Refuses Production ulfpefapjpglqrqbmgxp (no override)
 *   - Requires CONFIRM_ADMISSIONS_DEMO_SEED=wfjfqrhrvfxhtehipnwv
 *   - Tags enquiry_summary with DEMO_PERF_5K
 *   - Never prints secrets / connection strings
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  refuseProductionIdentityWrite,
} from "./lib/production-identity-guard.mjs";

const ROOT = process.cwd();
const TAG = "DEMO_PERF_5K";
const INSERT_BATCH = 100;
const DEFAULT_ROWS = 5000;
const QA_DB_HOST = `db.${QA_PROJECT_REF}.supabase.co`;

function loadEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function parseRowsArg() {
  const arg = process.argv.find((a) => a.startsWith("--rows="));
  if (!arg) return DEFAULT_ROWS;
  const n = Number(arg.slice("--rows=".length));
  if (!Number.isFinite(n) || n < 1 || n > 20_000) {
    throw new Error("--rows must be between 1 and 20000");
  }
  return Math.floor(n);
}

function assertConfirm() {
  if (process.env.CONFIRM_ADMISSIONS_DEMO_SEED !== QA_PROJECT_REF) {
    throw new Error(
      `refused: set CONFIRM_ADMISSIONS_DEMO_SEED=${QA_PROJECT_REF} to acknowledge QA-only demo seed.`,
    );
  }
}

function assertQaDatabaseUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!value) throw new Error("ISSM_QA_DATABASE_URL is empty");
  if (/YOUR-DATABASE-PASSWORD|YOUR_|CHANGE_ME|<.*>/i.test(value)) {
    throw new Error(
      "ISSM_QA_DATABASE_URL still has a password placeholder — paste the real QA DB password in .env.qa.local",
    );
  }
  let parsed;
  try {
    parsed = new URL(value.replace(/^postgresql:/i, "http:").replace(/^postgres:/i, "http:"));
  } catch {
    throw new Error("ISSM_QA_DATABASE_URL is not a valid URL");
  }
  const host = parsed.hostname.toLowerCase();
  refuseProductionIdentityWrite({ projectRef: host, targets: [value] });
  if (host.includes(PRODUCTION_PROJECT_REF)) {
    throw new Error("refused: Production database host");
  }
  if (host !== QA_DB_HOST && !host.endsWith(`.${QA_PROJECT_REF}.supabase.co`)) {
    throw new Error(`refused: database host must be ${QA_DB_HOST} (QA only)`);
  }
  return value;
}

function assertQaApiUrl(url) {
  refuseProductionIdentityWrite({ projectRef: url, targets: [url] });
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL invalid");
  }
  if (!host.startsWith(`${QA_PROJECT_REF}.`)) {
    throw new Error(`refused: API URL must target QA ${QA_PROJECT_REF}`);
  }
}

async function seedViaPostgres(databaseUrl, rowsWanted) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false },
  });
  await client.connect();
  try {
    const inst = await client.query(`select id from public.institutions order by created_at nulls last limit 1`);
    if (!inst.rows[0]?.id) throw new Error("no institution on QA");
    const institutionId = inst.rows[0].id;

    const existing = await client.query(
      `select count(*)::int as n
       from public.admission_leads
       where institution_id = $1
         and deleted_at is null
         and enquiry_summary like $2`,
      [institutionId, `${TAG}%`],
    );
    const already = existing.rows[0]?.n ?? 0;
    const toCreate = Math.max(0, rowsWanted - already);
    console.log(
      JSON.stringify({
        mode: "postgres",
        project: QA_PROJECT_REF,
        taggedExisting: already,
        target: rowsWanted,
        willCreate: toCreate,
      }),
    );
    if (toCreate === 0) {
      console.log("ok: demo dataset already at target");
      return;
    }

    const stamp = Date.now().toString(36);
    let created = 0;
    for (let offset = 0; offset < toCreate; offset += INSERT_BATCH) {
      const size = Math.min(INSERT_BATCH, toCreate - offset);
      await client.query("begin");
      try {
        for (let i = 0; i < size; i += 1) {
          const n = already + offset + i + 1;
          const mobile = `9${String(7000000000 + n).slice(0, 10)}`;
          const email = `demo.perf.seed.${stamp}.${n}@issm.test`;
          // source must satisfy admission_leads_source_check (no MANUAL_IMPORT).
          const source = n % 5 === 0 ? "WEBSITE" : "OTHER";
          await client.query(
            `insert into public.admission_leads (
               institution_id, lead_number, first_name, last_name, mobile, email, source, status, enquiry_summary
             ) values (
               $1,
               public.admissions_next_lead_number($1),
               'DEMO',
               $2,
               $3,
               $4,
               $5,
               'NEW',
               $6
             )`,
            [
              institutionId,
              `PERF${String(n).padStart(5, "0")}`,
              mobile,
              email,
              source,
              `${TAG} local/QA performance seed row ${n}`,
            ],
          );
        }
        await client.query("commit");
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
      created += size;
      if (created % 500 === 0 || created === toCreate) {
        console.log(JSON.stringify({ progressCreated: created, targetNew: toCreate }));
      }
    }
    console.log(
      JSON.stringify({
        ok: true,
        created,
        tag: TAG,
        note: "QA only. Cleanup: delete from admission_leads where enquiry_summary like 'DEMO_PERF_5K%'",
      }),
    );
  } finally {
    await client.end();
  }
}

function jwtRoleClaim(secret) {
  try {
    const parts = String(secret).split(".");
    if (parts.length < 2) return null;
    const json = Buffer.from(parts[1], "base64url").toString("utf8");
    const payload = JSON.parse(json);
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

async function mapPool(items, concurrency, worker) {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length) {
      const current = index;
      index += 1;
      await worker(items[current], current);
    }
  });
  await Promise.all(runners);
}

async function seedViaServiceRole(url, secret, rowsWanted) {
  assertQaApiUrl(url);
  const role = jwtRoleClaim(secret);
  if (role && role !== "service_role") {
    throw new Error(
      `refused: SUPABASE_SECRET_KEY role is "${role}" (need service_role). Direct table insert is blocked; intake RPC needs service_role.`,
    );
  }
  const { createClient } = await import("@supabase/supabase-js");
  const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: institution, error: instError } = await admin
    .from("institutions")
    .select("id")
    .limit(1)
    .maybeSingle();
  if (instError) throw new Error(`institution lookup failed: ${instError.code ?? "unknown"}`);
  if (!institution?.id) throw new Error("no institution on QA project");

  const { count: existingCount, error: countError } = await admin
    .from("admission_leads")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institution.id)
    .is("deleted_at", null)
    .ilike("enquiry_summary", `${TAG}%`);
  if (countError) throw new Error(`count failed: ${countError.code ?? "unknown"}`);

  const already = existingCount ?? 0;
  const toCreate = Math.max(0, rowsWanted - already);

  // TEST admissions users cannot see null scope_id rows (operational_scope_visible).
  // Service-role intake bypasses the scope-assign trigger, so we stamp TEST scope after.
  const { data: testScope, error: scopeLookupErr } = await admin
    .from("data_scopes")
    .select("id")
    .eq("institution_id", institution.id)
    .eq("kind", "TEST")
    .limit(1)
    .maybeSingle();
  if (scopeLookupErr) throw new Error(`TEST scope lookup failed: ${scopeLookupErr.code ?? "unknown"}`);
  if (!testScope?.id) {
    throw new Error("no TEST data_scopes row for institution — cannot make demo leads visible to QA TEST users");
  }

  console.log(
    JSON.stringify({
      mode: "service_role_intake_rpc",
      project: QA_PROJECT_REF,
      taggedExisting: already,
      target: rowsWanted,
      willCreate: toCreate,
      testScopeId: testScope.id,
    }),
  );
  if (toCreate === 0) {
    await backfillDemoLeadScopes(admin, testScope.id);
    console.log("ok: demo dataset already at target");
    return;
  }

  // Direct .from('admission_leads').insert is blocked (trigger calls
  // is_admissions_lead_ops_manager without service_role EXECUTE). Use the
  // SECURITY DEFINER intake RPC that production import already uses.
  const stamp = Date.now().toString(36);
  const CONCURRENCY = 20;
  let created = 0;
  let duplicates = 0;
  let lastLog = 0;
  const jobs = Array.from({ length: toCreate }, (_, i) => already + i + 1);

  await mapPool(jobs, CONCURRENCY, async (n) => {
    const mobile = `9${String(7000000000 + n).padStart(10, "0").slice(0, 10)}`;
    const { data, error } = await admin.rpc("admissions_intake_resolve_and_create_lead", {
      p_institution_id: institution.id,
      p_first_name: "DEMO",
      p_middle_name: null,
      p_last_name: `PERF${String(n).padStart(5, "0")}`,
      p_email: `demo.perf.seed.${stamp}.${n}@issm.test`,
      p_mobile: mobile,
      p_programme_id: null,
      p_admission_program_offering_id: null,
      p_source: n % 5 === 0 ? "WEBSITE" : "OTHER",
      p_enquiry_summary: `${TAG} local/QA performance seed row ${n}`,
      p_external_provider: "DEMO_PERF",
      p_external_lead_id: `${stamp}-${n}`,
      p_external_form_or_campaign: TAG,
      p_intake_received_at: new Date().toISOString(),
    });
    if (error) {
      throw new Error(
        `intake RPC failed (${error.code ?? "unknown"}): ${String(error.message ?? "").slice(0, 180)}`,
      );
    }
    const outcome = data && typeof data === "object" ? data.outcome : null;
    if (outcome === "CREATED") {
      created += 1;
    } else if (outcome === "DUPLICATE" || outcome === "AMBIGUOUS_DUPLICATE") {
      duplicates += 1;
    } else {
      throw new Error(`unexpected intake outcome: ${String(outcome ?? "null")}`);
    }
    const done = created + duplicates;
    if (done - lastLog >= 500 || done === toCreate) {
      lastLog = done;
      console.log(JSON.stringify({ progressCreated: created, duplicates, targetNew: toCreate }));
    }
  });

  const scoped = await backfillDemoLeadScopes(admin, testScope.id);
  console.log(
    JSON.stringify({
      ok: true,
      created,
      duplicates,
      scoped,
      tag: TAG,
      note: "QA only via admissions_intake_resolve_and_create_lead + TEST scope_id",
    }),
  );
}

async function backfillDemoLeadScopes(admin, scopeId) {
  let updated = 0;
  for (;;) {
    const { data: batch, error: listErr } = await admin
      .from("admission_leads")
      .select("id")
      .ilike("enquiry_summary", `${TAG}%`)
      .is("deleted_at", null)
      .is("scope_id", null)
      .limit(500);
    if (listErr) throw new Error(`scope backfill list failed: ${listErr.code ?? "unknown"}`);
    if (!batch?.length) break;
    const ids = batch.map((r) => r.id);
    const { error: updErr } = await admin
      .from("admission_leads")
      .update({ scope_id: scopeId })
      .in("id", ids);
    if (updErr) throw new Error(`scope backfill update failed: ${updErr.code ?? "unknown"}`);
    updated += ids.length;
  }
  if (updated > 0) {
    console.log(JSON.stringify({ scopeBackfillUpdated: updated, scopeId }));
  }
  return updated;
}

async function main() {
  assertConfirm();
  const rowsWanted = parseRowsArg();
  const qaEnv = {
    ...loadEnvFile(path.join(ROOT, ".env.storage-qa.local")),
    ...loadEnvFile(path.join(ROOT, ".env.qa.local")),
  };

  const databaseUrl = String(
    process.env.ISSM_QA_DATABASE_URL || qaEnv.ISSM_QA_DATABASE_URL || "",
  ).trim();
  if (databaseUrl) {
    const safeUrl = assertQaDatabaseUrl(databaseUrl);
    await seedViaPostgres(safeUrl, rowsWanted);
    return;
  }

  const url = String(
    process.env.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "",
  ).trim();
  const secret = String(
    process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      qaEnv.SUPABASE_SECRET_KEY ||
      qaEnv.SUPABASE_SERVICE_ROLE_KEY ||
      "",
  ).trim();

  if (!url || !secret) {
    throw new Error(
      "Set ISSM_QA_DATABASE_URL (recommended) or SUPABASE_SECRET_KEY in .env.qa.local — QA only, never .env.local / Production",
    );
  }
  await seedViaServiceRole(url, secret, rowsWanted);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "seed failed");
  process.exit(1);
});
