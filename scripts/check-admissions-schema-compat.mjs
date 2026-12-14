/**
 * Narrowly scoped read-only Admissions schema compatibility check.
 *
 * Verifies that required Admissions columns and SECURITY DEFINER RPCs exist on
 * the target Supabase database before Production promotion, preventing 42703
 * undefined-column or missing-RPC outages caused by unapplied migrations.
 *
 * Usage:
 *   node scripts/check-admissions-schema-compat.mjs --target=qa
 *   node scripts/check-admissions-schema-compat.mjs --target=prod
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const PROD_REF = "ulfpefapjpglqrqbmgxp";
const QA_REF = "wfjfqrhrvfxhtehipnwv";

export const REQUIRED_COLUMNS = {
  admission_leads: [
    "id",
    "institution_id",
    "lead_number",
    "first_name",
    "middle_name",
    "last_name",
    "email",
    "mobile",
    "alternate_mobile",
    "programme_id",
    "admission_program_offering_id",
    "college_name",
    "college_degree",
    "source",
    "primary_source_id",
    "status",
    "assigned_to_user_id",
    "scope_id",
    "next_follow_up_at",
    "deleted_at",
  ],
  admission_lead_duplicate_submissions: [
    "id",
    "institution_id",
    "status",
    "duplicate_type",
    "vendor_label",
    "existing_lead_id",
    "received_at",
  ],
};

export const REQUIRED_RPCS = [
  {
    name: "count_admission_lead_queues_scoped",
    argCount: 11,
    securityDefiner: true,
    serviceRoleOnly: true,
  },
  {
    name: "admissions_bulk_import_stamp_college_fields",
    argCount: 2,
    securityDefiner: true,
    serviceRoleOnly: true,
  },
];

function parseEnvFile(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

async function runSql(target, sql) {
  if (target === "prod") {
    const prodEnv = {
      ...parseEnvFile("D:/ISSM ADMISSION/ISSM-os/.env.local"),
      ...parseEnvFile(path.resolve(".env.local")),
    };
    const pat = process.env.SUPABASE_ACCESS_TOKEN || prodEnv.SUPABASE_ACCESS_TOKEN || "";
    if (!pat.startsWith("sbp_")) {
      throw new Error("Missing SUPABASE_ACCESS_TOKEN for prod schema check.");
    }
    const res = await fetch(`https://api.supabase.com/v1/projects/${PROD_REF}/database/query`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pat}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    });
    if (!res.ok) throw new Error(`Prod schema query failed: HTTP ${res.status}`);
    return res.json();
  }

  const qaEnv = {
    ...parseEnvFile("E:/ISSM-academics-scheduling/.env.local"),
    ...parseEnvFile("D:/ISSM ADMISSION/ISSM-antigravity-onboarding-20261117/.env.qa.local"),
    ...parseEnvFile("D:/ISSM ADMISSION/ISSM-os/.env.storage-qa.local"),
    ...parseEnvFile(path.resolve(".env.storage-qa.local")),
    ...parseEnvFile(path.resolve(".env.qa.local")),
  };
  const dbUrl =
    process.env.ISSM_QA_DATABASE_URL ||
    qaEnv.ISSM_QA_DATABASE_URL ||
    qaEnv.ISSM_R1_DEV_DATABASE_URL ||
    qaEnv.SUPABASE_DB_URL ||
    "";
  if (!dbUrl || !dbUrl.includes(QA_REF) || dbUrl.includes(PROD_REF)) {
    throw new Error("Missing QA-only database URL for qa schema check.");
  }

  let pg;
  try {
    pg = createRequire(path.join(process.cwd(), "package.json"))("pg");
  } catch {
    pg = createRequire("D:/ISSM ADMISSION/ISSM-os/package.json")("pg");
  }
  const client = new pg.Client({ connectionString: dbUrl, ssl: { rejectUnauthorized: false } });
  await client.connect();
  try {
    const result = await client.query(sql);
    return result.rows;
  } finally {
    await client.end();
  }
}

function runStaticGate() {
  const failures = [];
  const allowlistPath = path.resolve("scripts/production-migration-allowlist.txt");
  const allowlist = fs.existsSync(allowlistPath) ? fs.readFileSync(allowlistPath, "utf8") : "";

  const requiredMigrations = [
    "20261212183000_admissions_lead_college_name_degree.sql",
    "20261214130000_admissions_bulk_import_stamp_college_fields.sql",
    "20261214163000_admissions_bulk_import_stamp_college_fields_grants_lockdown.sql",
  ];
  for (const file of requiredMigrations) {
    if (!fs.existsSync(path.resolve("supabase/migrations", file))) {
      failures.push(`MISSING_MIGRATION_FILE:${file}`);
    }
    if (!allowlist.includes(file)) {
      failures.push(`UNALLOWLISTED_MIGRATION:${file}`);
    }
  }

  const emailSvc = fs.readFileSync(
    path.resolve("src/server/services/admissions/communications/student-record-email.ts"),
    "utf8",
  );
  const emailLeadIdx = emailSvc.indexOf('.from("admission_leads")');
  if (emailLeadIdx !== -1 && emailSvc.slice(emailLeadIdx, emailLeadIdx + 260).includes("full_name")) {
    failures.push("FORBIDDEN_COLUMN_SELECT:student-record-email.ts:admission_leads.full_name");
  }

  const waSvc = fs.readFileSync(
    path.resolve("src/server/services/admissions/communications/whatsapp-inbox.ts"),
    "utf8",
  );
  const waLeadIdx = waSvc.indexOf('.from("admission_leads")');
  const waLeadSlice = waLeadIdx !== -1 ? waSvc.slice(waLeadIdx, waLeadIdx + 320) : "";
  if (waLeadSlice.includes("full_name")) {
    failures.push("FORBIDDEN_COLUMN_SELECT:whatsapp-inbox.ts:admission_leads.full_name");
  }
  if (waLeadSlice.includes("programme_label")) {
    failures.push("FORBIDDEN_COLUMN_SELECT:whatsapp-inbox.ts:admission_leads.programme_label");
  }

  const dupSvc = fs.readFileSync(
    path.resolve("src/server/services/admissions/lead-duplicate-inbox.ts"),
    "utf8",
  );
  if (dupSvc.includes('query.eq("recorded_by"') || dupSvc.includes("recorded_by:")) {
    failures.push("FORBIDDEN_COLUMN_QUERY:lead-duplicate-inbox.ts:recorded_by");
  }

  const ok = failures.length === 0;
  console.log(JSON.stringify({ mode: "static", ok, failures }, null, 2));
  if (!ok) process.exit(1);
}

/**
 * Live PostgREST build-time release gate (runs inside `npm run build` on Vercel).
 * Uses NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY already present in
 * Vercel Production/Preview environments — skips only in secretless PR CI where
 * `--static` already runs. Fails the build before deployment if any required
 * Admissions column or RPC is missing in the target Supabase project.
 */
async function runBuildGate() {
  const url = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const serviceKey = String(
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "",
  ).trim();
  const isVercel = String(process.env.VERCEL ?? "").trim() === "1";
  const vercelEnv = String(process.env.VERCEL_ENV ?? "").trim().toLowerCase();

  if (!url || !serviceKey) {
    if (isVercel && vercelEnv === "production") {
      console.error(
        "BUILD_GATE_FAIL: Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY/SUPABASE_SERVICE_ROLE_KEY in Production build.",
      );
      process.exit(1);
    }
    console.log(JSON.stringify({ mode: "build-gate", skipped: true, reason: "no_supabase_service_env" }));
    return;
  }

  const headers = {
    apikey: serviceKey,
    ...(serviceKey.startsWith("sb_secret_") ? {} : { Authorization: `Bearer ${serviceKey}` }),
    "Content-Type": "application/json",
  };

  const failures = [];

  // 1. Verify required columns on admission_leads and admission_lead_duplicate_submissions
  for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
    const res = await fetch(
      `${url}/rest/v1/${table}?select=${encodeURIComponent(cols.join(","))}&limit=1`,
      { headers },
    );
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      failures.push(`TABLE_SCHEMA_FAIL:${table}:HTTP_${res.status}:${body}`);
    }
  }

  // 2. Verify required RPCs exist in PostgREST schema cache (non-404 / non-PGRST202)
  const rpcProbes = [
    {
      name: "admissions_bulk_import_stamp_college_fields",
      body: {
        p_batch_id: "00000000-0000-0000-0000-000000000000",
        p_institution_id: "00000000-0000-0000-0000-000000000000",
      },
    },
    {
      name: "count_admission_lead_queues_scoped",
      body: {
        p_institution_id: "00000000-0000-0000-0000-000000000000",
        p_actor_user_id: "00000000-0000-0000-0000-000000000000",
        p_assigned_to_user_id: null,
        p_scope_ids: [],
        p_include_unscoped: false,
        p_today_start: "2026-01-01T00:00:00Z",
        p_today_end: "2026-01-01T23:59:59Z",
        p_lead_ids: null,
        p_counsellor_scoped: true,
        p_exclude_unassigned: true,
        p_profile: "full",
      },
    },
  ];

  for (const probe of rpcProbes) {
    const res = await fetch(`${url}/rest/v1/rpc/${probe.name}`, {
      method: "POST",
      headers,
      body: JSON.stringify(probe.body),
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      failures.push(`RPC_SCHEMA_FAIL:${probe.name}:HTTP_${res.status}:${body}`);
    }
  }

  const ok = failures.length === 0;
  console.log(JSON.stringify({ mode: "build-gate", vercelEnv: vercelEnv || "local", ok, failures }, null, 2));
  if (!ok) process.exit(1);
}

async function main() {
  if (process.argv.includes("--static")) {
    runStaticGate();
    return;
  }
  if (process.argv.includes("--build-gate")) {
    await runBuildGate();
    return;
  }
  const arg = process.argv.find((a) => a.startsWith("--target="));
  const target = (arg ? arg.split("=")[1] : process.env.ISSM_SCHEMA_CHECK_TARGET || "qa").toLowerCase();
  if (target !== "qa" && target !== "prod") {
    console.error("Invalid --target. Use --target=qa or --target=prod.");
    process.exit(2);
  }

  const tables = Object.keys(REQUIRED_COLUMNS);
  const colRows = await runSql(
    target,
    `SELECT table_name, column_name
     FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name IN (${tables.map((t) => `'${t}'`).join(", ")});`,
  );

  const existingByTable = new Map();
  for (const row of colRows) {
    if (!existingByTable.has(row.table_name)) existingByTable.set(row.table_name, new Set());
    existingByTable.get(row.table_name).add(row.column_name);
  }

  const missingColumns = [];
  for (const [table, cols] of Object.entries(REQUIRED_COLUMNS)) {
    const present = existingByTable.get(table) ?? new Set();
    for (const col of cols) {
      if (!present.has(col)) missingColumns.push(`${table}.${col}`);
    }
  }

  const rpcNames = REQUIRED_RPCS.map((r) => `'${r.name}'`).join(", ");
  const rpcRows = await runSql(
    target,
    `SELECT p.proname, p.pronargs, p.prosecdef AS security_definer,
            has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec,
            has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec
     FROM pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND p.proname IN (${rpcNames});`,
  );

  const missingOrInvalidRpcs = [];
  for (const spec of REQUIRED_RPCS) {
    const match = rpcRows.find(
      (r) => r.proname === spec.name && Number(r.pronargs) === spec.argCount,
    );
    if (!match) {
      missingOrInvalidRpcs.push(`${spec.name}(args=${spec.argCount}):MISSING`);
      continue;
    }
    if (spec.securityDefiner && !match.security_definer) {
      missingOrInvalidRpcs.push(`${spec.name}:NOT_SECURITY_DEFINER`);
    }
    if (spec.serviceRoleOnly && (match.anon_exec || match.auth_exec || !match.service_exec)) {
      missingOrInvalidRpcs.push(`${spec.name}:INVALID_GRANTS`);
    }
  }

  const ok = missingColumns.length === 0 && missingOrInvalidRpcs.length === 0;
  console.log(
    JSON.stringify(
      {
        target,
        projectRef: target === "prod" ? PROD_REF : QA_REF,
        ok,
        missingColumns,
        missingOrInvalidRpcs,
      },
      null,
      2,
    ),
  );
  if (!ok) process.exit(1);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));

if (isDirectRun) {
  main().catch((err) => {
    console.error("SCHEMA_CHECK_ERROR:", err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
