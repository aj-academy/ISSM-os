/**
 * Coordinated, fail-closed QA execution script for:
 *   1. Pre-M8 isolation fixes + attendance lock trigger fix (`20261119100000`)
 *   2. Migration 8 (`20261116220000_operational_scope_guard.sql`)
 *   3. Deterministic owner-first scope_id backfill (preserving ambiguous NULL rows)
 *   4. Post-M8 SECURITY DEFINER RPC + 12 Storage policy fixes (`20261119110000`)
 *
 * Requires Phase A (`classify-qa-38.mjs --execute`) to be completed first
 * (`38 TEST`, `0 REAL`, `0 UNKNOWN`, `38` TEST scopes).
 *
 * Usage:
 *   node scripts/qa/apply-migration8-and-backfill.mjs --preflight
 *   node scripts/qa/apply-migration8-and-backfill.mjs --execute --confirm-qa=wfjfqrhrvfxhtehipnwv --snapshot=.qa-snapshots/<file>.json
 *   node scripts/qa/apply-migration8-and-backfill.mjs --verify
 *
 * Never touches Production (ulfpefapjpglqrqbmgxp), ignores .env.local, never prints secrets.
 */
import fs from "node:fs";
import path from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  parseEnvContent,
} from "../lib/qa-runtime-guard.mjs";
import { loadState, extractReport, MATRIX_FUNCTIONS_38 } from "./classify-qa-38.mjs";
import {
  DETERMINISTIC_BACKFILL_SQL,
  LEDGER_STAMP_SQL,
  M8_SQL,
  M8_TABLES,
  MIGRATION_SEQUENCE,
  POST_M8_SQL,
  PRE_M8_SQL,
  SECURITY_CHECKS_FUNCTIONS_SQL,
} from "./m8-bundle.mjs";

const ROOT = process.cwd();
const SNAPSHOT_DIR = path.join(ROOT, ".qa-snapshots");
const SNAPSHOT_MAX_AGE_MS = 60 * 60 * 1000;

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const flagValue = (prefix) => argv.find((a) => a.startsWith(`${prefix}=`))?.slice(prefix.length + 1) ?? null;

const modes = ["--preflight", "--execute", "--verify"].filter(flag);
if (modes.length > 1) {
  console.error("REFUSED: choose exactly one mode (--preflight, --execute, --verify).");
  process.exit(2);
}
const MODE = modes[0] ?? "--preflight";

const readEnv = (file) =>
  fs.existsSync(path.join(ROOT, file))
    ? parseEnvContent(fs.readFileSync(path.join(ROOT, file), "utf8"))
    : {};
const qaEnv = readEnv(".env.qa.local");
const storageEnv = readEnv(".env.storage-qa.local");
const url = String(storageEnv.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const pat = String(storageEnv.SUPABASE_ACCESS_TOKEN || "").trim();

if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF) || !pat) {
  console.error("REFUSED: Missing QA credentials or non-QA target.");
  process.exit(2);
}

if (MODE === "--execute") {
  if (flagValue("--confirm-qa") !== QA_PROJECT_REF) {
    console.error(`REFUSED: --execute requires --confirm-qa=${QA_PROJECT_REF}.`);
    process.exit(2);
  }
  if (!flagValue("--snapshot")) {
    console.error("REFUSED: --execute requires --snapshot=<file from --preflight>.");
    process.exit(2);
  }
}

async function mgmt(query, { readOnly }) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pat}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, read_only: readOnly }),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
}

async function readQuery(sql) {
  const res = await mgmt(sql, { readOnly: true });
  if (!res.ok) throw new Error(`QA read-only SQL failed HTTP ${res.status}: ${res.text.slice(0, 600)}`);
  return JSON.parse(res.text);
}

function phaseACompletedProblems(state) {
  const problems = [];
  const testUsers = state.users.filter((u) => u.data_class === "TEST").length;
  const unknownUsers = state.users.filter((u) => u.data_class === "UNKNOWN").length;
  const realUsers = state.users.filter((u) => u.data_class === "REAL").length;
  const testScopes = state.scopes.filter((s) => s.kind === "TEST").length;
  if (testUsers !== 38 || unknownUsers !== 0 || realUsers !== 0) {
    problems.push(`Phase A incomplete: TEST=${testUsers}, UNKNOWN=${unknownUsers}, REAL=${realUsers} (expected 38/0/0)`);
  }
  if (testScopes !== 38) {
    problems.push(`Expected 38 TEST scopes from Phase A, found ${testScopes}`);
  }
  if (state.scopeIdColumns !== 0) {
    problems.push(`Migration 8 scope_id columns already present (${state.scopeIdColumns})`);
  }
  return problems;
}

const EXECUTE_ATOMIC_SQL = `BEGIN;
${PRE_M8_SQL}
${M8_SQL}
${DETERMINISTIC_BACKFILL_SQL}
${POST_M8_SQL}
${LEDGER_STAMP_SQL}
COMMIT;`;

const VERIFY_RO_SQL = `
select
  (select count(*)::int from information_schema.columns where table_schema = 'public' and column_name = 'scope_id' and table_name <> 'data_scope_memberships') as scope_id_columns,
  (select count(*)::int from supabase_migrations.schema_migrations where version in ('20261119100000', '20261116220000', '20261119110000')) as ledger_entries,
  (select count(*)::int from supabase_migrations.schema_migrations where version in ('20261119100000', '20261116220000', '20261119110000') and cardinality(statements) = 1 and length(statements[1]) > 0 and coalesce(created_by, '') <> '') as ledger_valid_entries,
  (select count(*)::int from supabase_migrations.schema_migrations) as ledger_total,
  (select to_regprocedure('public.operational_scope_visible(uuid)') is not null) as has_op_scope_fn,
  (select to_regprocedure('public.audit_log_row_visible(uuid,uuid,uuid)') is not null) as has_audit_fn,
  (select to_regprocedure('public.admission_documents_storage_can_access(text,boolean)') is not null) as has_adm_storage_fn,
  (select to_regprocedure('public.institution_email_attachments_storage_can_access(text,boolean)') is not null) as has_email_storage_fn;`;

const VERIFY_TX_SQL = `BEGIN;
${MATRIX_FUNCTIONS_38}
${SECURITY_CHECKS_FUNCTIONS_SQL}
DO $v$
declare
  v_m jsonb := pg_temp.qa_matrix();
  v_s jsonb := pg_temp.qa_security_checks();
begin
  raise exception 'M8_VERIFY:%', jsonb_build_object('matrix', v_m, 'security', v_s)::text using errcode = 'P0001';
end $v$;
ROLLBACK;`;

if (MODE === "--preflight") {
  const [state, applied] = await Promise.all([
    loadState(),
    readQuery(`select version, name from supabase_migrations.schema_migrations where version in ('20261119100000', '20261116220000', '20261119110000') or name in (${MIGRATION_SEQUENCE.map((m) => `'${m.name}'`).join(", ")}) order by version`),
  ]);
  const problems = phaseACompletedProblems(state);
  if (applied.length > 0) {
    problems.push(`Target migrations already in ledger: ${applied.map((r) => r.version).join(", ")}`);
  }

  let snapshotFile = null;
  if (problems.length === 0) {
    fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    snapshotFile = path.join(SNAPSHOT_DIR, `qa-m8-pre-${ts}.json`);
    fs.writeFileSync(
      snapshotFile,
      JSON.stringify(
        {
          kind: "QA_M8_PREFLIGHT_SNAPSHOT",
          qaRef: QA_PROJECT_REF,
          takenAt: new Date().toISOString(),
          stateDigest: state.digest,
          ledgerCount: state.ledger.n,
          migrations: MIGRATION_SEQUENCE.map((m) => m.file),
          m8TablesCount: M8_TABLES.length,
        },
        null,
        2,
      ),
    );
  }

  console.log(
    JSON.stringify(
      {
        mode: "M8_PREFLIGHT",
        qaRef: QA_PROJECT_REF,
        readyForExecution: problems.length === 0,
        problems,
        stateSummary: {
          users: state.users.length,
          testUsers: state.users.filter((u) => u.data_class === "TEST").length,
          scopes: state.scopes.length,
          memberships: state.memberships.length,
          ledger: state.ledger,
          scopeIdColumns: state.scopeIdColumns,
          digest: state.digest,
        },
        plannedMigrationsInOrder: MIGRATION_SEQUENCE.map((m) => m.file),
        snapshotFile,
        executeCommand: snapshotFile
          ? `node scripts/qa/apply-migration8-and-backfill.mjs --execute --confirm-qa=${QA_PROJECT_REF} --snapshot="${snapshotFile}"`
          : null,
      },
      null,
      2,
    ),
  );
  if (problems.length > 0) process.exitCode = 1;
} else if (MODE === "--verify") {
  const [ro, txRes] = await Promise.all([
    readQuery(VERIFY_RO_SQL),
    mgmt(VERIFY_TX_SQL, { readOnly: false }),
  ]);
  const rep = extractReport(txRes.text, "M8_VERIFY:");
  console.log(
    JSON.stringify(
      {
        mode: "M8_VERIFY",
        qaRef: QA_PROJECT_REF,
        schemaState: ro[0],
        securityChecks: rep?.security ?? null,
        actorsTested: rep?.matrix ? Object.keys(rep.matrix).length : 0,
      },
      null,
      2,
    ),
  );
  if (!ro[0]?.has_op_scope_fn || ro[0]?.ledger_valid_entries !== 3 || !rep) {
    process.exitCode = 1;
  }
} else if (MODE === "--execute") {
  const snapshotPath = path.resolve(flagValue("--snapshot"));
  if (!snapshotPath.startsWith(SNAPSHOT_DIR) || !fs.existsSync(snapshotPath)) {
    console.error("REFUSED: --snapshot file must exist inside .qa-snapshots/.");
    process.exit(2);
  }
  const snap = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
  if (snap.kind !== "QA_M8_PREFLIGHT_SNAPSHOT" || snap.qaRef !== QA_PROJECT_REF) {
    console.error("REFUSED: invalid snapshot kind or project ref.");
    process.exit(2);
  }
  if (Date.now() - new Date(snap.takenAt).getTime() > SNAPSHOT_MAX_AGE_MS) {
    console.error("REFUSED: snapshot is older than 60 minutes. Re-run --preflight.");
    process.exit(2);
  }
  const state = await loadState();
  const problems = phaseACompletedProblems(state);
  if (state.digest !== snap.stateDigest || problems.length > 0) {
    console.log(
      JSON.stringify(
        {
          mode: "EXECUTE_REFUSED",
          digestMatchesSnapshot: state.digest === snap.stateDigest,
          problems,
        },
        null,
        2,
      ),
    );
    process.exitCode = 2;
  } else {
    const execRes = await mgmt(EXECUTE_ATOMIC_SQL, { readOnly: false });
    if (!execRes.ok) {
      console.error("M8+Backfill execution failed (rolled back atomically):", execRes.status, execRes.text.slice(0, 1200));
      process.exit(1);
    }
    const postCheck = await readQuery(VERIFY_RO_SQL);
    console.log(
      JSON.stringify(
        {
          mode: "EXECUTED_M8_AND_BACKFILL_QA",
          qaRef: QA_PROJECT_REF,
          snapshotUsed: snapshotPath,
          schemaState: postCheck[0],
        },
        null,
        2,
      ),
    );
  }
}
