/**
 * QA-only idempotent REAL/TEST classification tool (wfjfqrhrvfxhtehipnwv).
 *
 * Defaults strictly to --dry-run (read_only: true). Never mutates without BOTH:
 *   --execute --confirm-qa=wfjfqrhrvfxhtehipnwv
 * Refuses Production (ulfpefapjpglqrqbmgxp) and ignores .env.local completely.
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const EXECUTE = process.argv.includes("--execute");
const CONFIRMED_QA = process.argv.includes(`--confirm-qa=${QA_REF}`);

const PROVISION_MANIFEST_EMAILS = new Set([
  "gsa-ui@issm.test",
  "academics-admin-ui@issm.test",
  "academics-coordinator-ui@issm.test",
  "academics-faculty-ui@issm.test",
  "academics-student-ui@issm.test",
  "admissions-admin-ui@issm.test",
  "admissions-officer-ui@issm.test",
  "placements-admin-ui@issm.test",
  "placements-coordinator-ui@issm.test",
  "placements-student-ui@issm.test",
  "security-gsa@issm.test",
  "security-coordinator-a@issm.test",
  "security-coordinator-b@issm.test",
  "security-faculty-a@issm.test",
  "security-faculty-b@issm.test",
  "security-student-a@issm.test",
  "security-student-b@issm.test",
  "security-inactive-student@issm.test",
  "admissions-counsellor-ui@issm.test",
  "admissions-manager-ui@issm.test",
  "admissions-reviewer-ui@issm.test",
  "admissions-panel-ui@issm.test",
  "must-academics-admin-ui@issm.test",
  "must-academics-coordinator-ui@issm.test",
  "must-academics-faculty-ui@issm.test",
  "must-academics-student-ui@issm.test",
]);

const SEED_SCRIPT_EMAILS = new Set([
  "ananya.krishnan.demo@issm.example",
  "rahul.menon.demo@issm.example",
  "sneha.nair.demo@issm.example",
  "vikram.iyer.demo@issm.example",
  "meera.joseph.demo@issm.example",
  "arjun.pillai.demo@issm.example",
  "divya.thomas.demo@issm.example",
  "karthik.ramesh.demo@issm.example",
  "lakshmi.devi.demo@issm.example",
  "nikhil.george.demo@issm.example",
  "priya.sebastian.demo@issm.example",
  "sanjay.varma.demo@issm.example",
]);

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const eq = trimmed.indexOf("=");
    out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return out;
}

if (EXECUTE && !CONFIRMED_QA) {
  console.error(`REFUSED: --execute requires --confirm-qa=${QA_REF}`);
  process.exit(2);
}

const qaEnv = loadEnv(path.join(ROOT, ".env.qa.local"));
const storageEnv = loadEnv(path.join(ROOT, ".env.storage-qa.local"));
const url = storageEnv.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "";
const pat = storageEnv.SUPABASE_ACCESS_TOKEN || "";

if (!url.includes(QA_REF) || url.includes(PROD_REF) || !pat) {
  console.error("REFUSED: Missing QA credentials or non-QA target.");
  process.exit(2);
}

async function mgmtSql(sql, { readOnly = true } = {}) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_REF}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: sql, read_only: readOnly }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${text}`);
  return JSON.parse(text);
}

const users = await mgmtSql(
  `
  select
    u.id,
    lower(u.email) as email,
    u.status,
    u.data_class,
    u.data_class_evidence,
    u.institution_id
  from public.users u
  order by u.email;
  `,
  { readOnly: true },
);

const plan = [];
for (const u of users) {
  if (u.data_class !== "UNKNOWN") continue;
  if (PROVISION_MANIFEST_EMAILS.has(u.email)) {
    plan.push({
      id: u.id,
      email: u.email,
      institutionId: u.institution_id,
      target: "TEST",
      evidence: "PROVISION_MANIFEST",
    });
  } else if (SEED_SCRIPT_EMAILS.has(u.email)) {
    plan.push({
      id: u.id,
      email: u.email,
      institutionId: u.institution_id,
      target: "TEST",
      evidence: "SEED_SCRIPT",
    });
  }
}

const scopesBefore = await mgmtSql(
  `
  select
    (select count(*)::int from public.data_scopes) as scope_count,
    (select count(*)::int from public.data_scope_memberships) as membership_count;
  `,
  { readOnly: true },
);

const sqlStatements = plan.map(
  (row) =>
    `select public.classify_user_data_class('${row.id}'::uuid, '${row.target}', '${row.evidence}', 'QA owner-approved manifest classification 2026-11-19');`,
);

if (!EXECUTE) {
  console.log(
    JSON.stringify(
      {
        mode: "DRY_RUN_ONLY",
        qaRef: QA_REF,
        totalUsers: users.length,
        proposedTestMutations: plan.length,
        remainingUnknown: users.length - plan.length,
        scopesBefore: scopesBefore[0],
        plan,
        sqlPreview: sqlStatements,
      },
      null,
      2,
    ),
  );
} else {
  for (const stmt of sqlStatements) {
    await mgmtSql(stmt, { readOnly: false });
  }
  const scopesAfter = await mgmtSql(
    `
    select
      (select count(*)::int from public.users where data_class = 'TEST') as test_users,
      (select count(*)::int from public.users where data_class = 'REAL') as real_users,
      (select count(*)::int from public.users where data_class = 'UNKNOWN') as unknown_users,
      (select count(*)::int from public.data_scopes where kind = 'TEST') as test_scopes,
      (select count(*)::int from public.data_scope_memberships) as membership_count;
    `,
    { readOnly: true },
  );
  console.log(
    JSON.stringify(
      {
        mode: "EXECUTED_QA_CLASSIFICATION",
        qaRef: QA_REF,
        mutatedCount: plan.length,
        scopesBefore: scopesBefore[0],
        scopesAfter: scopesAfter[0],
      },
      null,
      2,
    ),
  );
}
