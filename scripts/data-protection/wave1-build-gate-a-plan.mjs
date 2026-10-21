/**
 * Wave 1 — BUILD ONLY Gate A Session Pooler plan artifacts.
 * Does NOT connect to production. Does NOT apply SQL.
 *
 * Reads:
 *   - origin/main Gate A SQL
 *   - .tmp-wave1-reconcile.json (history_fp + applied_count) OR env overrides
 *
 * Writes plan under scripts/data-protection/wave1-gate-a-plan/
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";

const ROOT = process.cwd();
const OUT = path.join(ROOT, "scripts", "data-protection", "wave1-gate-a-plan");
const VERSION = "20261016190000";
const NAME = "20261016190000_data_protection_document_recovery";
const EXPECTED_SHA =
  "81ec5377ebe4550c63b98a3031c6d1b0c53708cca672ab48f662c94bebb28c14";
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const crlf = "E'\\r\\n', E'\\n'";

function lfSha(text) {
  return createHash("sha256").update(String(text).replace(/\r\n/g, "\n")).digest("hex");
}

function historyFp(whereSql) {
  return `
select encode(extensions.digest(convert_to(coalesce(string_agg(
  version || chr(1) || coalesce(name, '') || chr(1) || coalesce(created_by, '') || chr(1) ||
  coalesce(idempotency_key, '') || chr(1) ||
  coalesce(encode(extensions.digest(convert_to(replace(coalesce(statements[1], ''), ${crlf}), 'UTF8'), 'sha256'), 'hex'), '') || chr(1) ||
  coalesce(cardinality(statements)::text, '') || chr(1) ||
  coalesce(cardinality(rollback)::text, '')
, chr(10) order by version), ''), 'UTF8'), 'sha256'), 'hex')
from supabase_migrations.schema_migrations
${whereSql}`.trim();
}

const body = execSync(
  `git show origin/main:supabase/migrations/${NAME}.sql`,
  { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
);
const sha = lfSha(body);
if (sha !== EXPECTED_SHA) {
  console.log(JSON.stringify({ status: "BLOCKED", reason: "CHECKSUM_MISMATCH", sha, expected: EXPECTED_SHA }));
  process.exit(2);
}
if (/^\s*(begin|commit|rollback)\s*;/im.test(body)) {
  console.log(JSON.stringify({ status: "BLOCKED", reason: "TRANSACTION_CONTROL_IN_BODY" }));
  process.exit(2);
}
if (/CONCURRENTLY/i.test(body)) {
  console.log(JSON.stringify({ status: "BLOCKED", reason: "CONCURRENTLY" }));
  process.exit(2);
}
if (/^\\/m.test(body)) {
  console.log(JSON.stringify({ status: "BLOCKED", reason: "PSQL_META" }));
  process.exit(2);
}

const snapPath = path.join(ROOT, "scripts", "data-protection", ".tmp-wave1-fingerprint-now.json");
if (!existsSync(snapPath)) {
  console.log(JSON.stringify({ status: "BLOCKED", reason: "MISSING_FINGERPRINT_SNAPSHOT" }));
  process.exit(2);
}
const snap = JSON.parse(readFileSync(snapPath, "utf8"));
const priorCount = snap.current?.applied_count;
const historyFpValue = snap.current?.history_fp;
if (!priorCount || !historyFpValue || !/^[0-9a-f]{64}$/.test(historyFpValue)) {
  console.log(JSON.stringify({ status: "BLOCKED", reason: "INVALID_SNAPSHOT_FP_OR_COUNT" }));
  process.exit(2);
}
if (snap.current?.gate_a_applied) {
  console.log(JSON.stringify({ status: "BLOCKED", reason: "GATE_A_ALREADY_APPLIED_IN_SNAPSHOT" }));
  process.exit(2);
}

const nextCount = priorCount + 1;

/** Exact CREATE FUNCTION identities in 20261016190000. One overload each. */
const MUTATING_RPCS = [
  { name: "data_protection_begin_document_quarantine", args: "uuid, text, text, text" },
  {
    name: "data_protection_finalize_document_quarantine",
    args: "uuid, text, text, bigint, text, text, text",
  },
  { name: "data_protection_finalize_document_restore", args: "uuid, uuid, text" },
  {
    name: "data_protection_mark_document_recovery_failed",
    args: "uuid, text, text, boolean",
  },
  {
    name: "data_protection_write_document_audit",
    args: "uuid, uuid, text, text, uuid, jsonb, text, text",
  },
];
const PRIVILEGE_ROLES = ["public", "anon", "authenticated"];

function privilegeChecksSql() {
  return MUTATING_RPCS.map((fn) => {
    const ident = `public.${fn.name}(${fn.args})`;
    const tag = fn.name.replace(/^data_protection_/, "");
    const roleChecks = PRIVILEGE_ROLES.map(
      (role) => `
  select has_function_privilege('${role}', '${ident}', 'execute') into v_exec;
  if v_exec is distinct from false then
    raise exception '${role}_can_execute_${tag}';
  end if;`,
    ).join("");
    return `
  if to_regprocedure('${ident}') is null then
    raise exception '${tag}_signature_missing';
  end if;
  if (
    select count(*)::int from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = '${fn.name}'
  ) is distinct from 1 then
    raise exception '${tag}_unexpected_overload';
  end if;${roleChecks}`;
  }).join("\n");
}
const tag = `$issm_body_${VERSION}$`;
const guard = `$issm_guard_${VERSION}$`;
const check = `$issm_check_${VERSION}$`;

mkdirSync(OUT, { recursive: true });
writeFileSync(path.join(OUT, "source-sha256.txt"), `${sha}\n`, "utf8");
writeFileSync(path.join(OUT, "source-file-copy.sql"), body, "utf8");
writeFileSync(
  path.join(OUT, "snapshot-binding.json"),
  JSON.stringify(
    {
      project_ref: PROJECT_REF,
      version: VERSION,
      name: NAME,
      source_sha256_lf: sha,
      expected_sha256_lf: EXPECTED_SHA,
      snapshot_applied_count: priorCount,
      snapshot_history_fp: historyFpValue,
      snapshot_generated_at_utc: snap.observed_at_utc,
      next_count_after_apply: nextCount,
      feature_flags_required: {
        ISSM_DOCUMENT_RECOVERY_ENABLED: "OFF",
        note: "Do not enable app flag or Gate B latch in this wave",
      },
      execute: false,
      gate_a_execution: "NOT_AUTHORIZED",
      migration_freeze: "PENDING_OWNER",
      migration_freeze_scope:
        "DEV/test provisioning, demo seeders, remote migration apply scripts, and manual migration writers. Application login and account management stay operational.",
      production_flags: "OWNER_CONFIRMED_ABSENT",
      account_changes: "NONE",
      stale_runner_forbidden: "issm-run-dp.ps1 / issm-build-dp.mjs (targets 20261015133000)",
    },
    null,
    2,
  ),
  "utf8",
);

const applySql = `
\\set ON_ERROR_STOP on
-- WAVE 1 GATE A APPLY ARTIFACT — DO NOT RUN until owner authorizes.
-- If history_fp or applied_count drifts from snapshot-binding.json, STOP.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '180s';
set local idle_in_transaction_session_timeout = '180s';
lock table supabase_migrations.schema_migrations in share row exclusive mode;
create temp table issm_expect(history_fp text) on commit drop;
insert into issm_expect(history_fp) values ('${historyFpValue}');
do ${guard}
declare
  v_count integer;
  v_fp text;
  v_dup integer;
begin
  select history_fp into v_fp from issm_expect;
  if v_fp is distinct from (${historyFp("")}) then
    raise exception 'fingerprint_drift';
  end if;
  select count(*) into v_count from supabase_migrations.schema_migrations;
  if v_count <> ${priorCount} then
    raise exception 'history_count_mismatch expected=${priorCount} actual=%', v_count;
  end if;
  select count(*) into v_dup
  from (
    select version from supabase_migrations.schema_migrations group by version having count(*) > 1
  ) d;
  if v_dup <> 0 then raise exception 'duplicate_versions'; end if;
  if exists (select 1 from supabase_migrations.schema_migrations where version = '${VERSION}') then
    raise exception 'version_exists';
  end if;
  if to_regclass('public.admission_application_documents') is null then
    raise exception 'missing_admission_application_documents';
  end if;
  if to_regclass('public.institutions') is null or to_regclass('public.users') is null then
    raise exception 'missing_core_refs';
  end if;
  if not exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'is_canonical_global_super_admin'
  ) then
    raise exception 'missing_is_canonical_global_super_admin';
  end if;
  if to_regclass('public.data_protection_document_recovery') is not null then
    raise exception 'document_recovery_already_present';
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'admission_application_documents'
      and column_name = 'quarantined_at'
  ) then
    raise exception 'quarantined_at_already_present';
  end if;
end
${guard};
${body.endsWith("\n") ? body : body + "\n"}
insert into supabase_migrations.schema_migrations(version, name, statements, created_by)
values ('${VERSION}', '${NAME}', array[${tag}${body}${tag}]::text[], current_user);
do ${check}
declare
  v_count integer;
  v_prior text;
  v_exec boolean;
begin
  select history_fp into v_prior from issm_expect;
  select count(*) into v_count from supabase_migrations.schema_migrations where version = '${VERSION}';
  if v_count <> 1 then raise exception 'updated_row_count'; end if;
  select count(*) into v_count from supabase_migrations.schema_migrations;
  if v_count <> ${nextCount} then raise exception 'history_count_after'; end if;
  if (select name from supabase_migrations.schema_migrations where version = '${VERSION}') is distinct from '${NAME}' then
    raise exception 'name_mismatch';
  end if;
  if (select cardinality(statements) from supabase_migrations.schema_migrations where version = '${VERSION}') is distinct from 1 then
    raise exception 'statement_cardinality';
  end if;
  if (select encode(extensions.digest(convert_to(replace(statements[1], ${crlf}), 'UTF8'), 'sha256'), 'hex') from supabase_migrations.schema_migrations where version = '${VERSION}') is distinct from '${sha}' then
    raise exception 'statement_sha';
  end if;
  if (${historyFp(`where version <> '${VERSION}'`)}) is distinct from v_prior then
    raise exception 'other_rows_changed';
  end if;
  if to_regclass('public.data_protection_document_recovery') is null then
    raise exception 'document_recovery_missing_after';
  end if;
  -- Gate A lockdown: exact function identities. NULL or true both fail closed.
  -- Last observed history is a snapshot. This locked transaction rechecks it and aborts on drift.
${privilegeChecksSql()}
end
${check};
-- On any exception above, transaction rolls back (psql ON_ERROR_STOP).
commit;
select 'status=APPLIED_${VERSION}';
`;

writeFileSync(path.join(OUT, `issm-apply-${VERSION}.sql`), applySql, "utf8");

const preflight = `
\\set ON_ERROR_STOP on
select 'database=' || current_database();
select 'db_user=' || current_user;
select 'user_is_postgres=' || (current_user = 'postgres.${PROJECT_REF}' or current_user = 'postgres');
select 'applied_count=' || count(*)::text from supabase_migrations.schema_migrations;
select 'history_fp=' || (${historyFp("")});
select 'gate_a_present=' || exists(select 1 from supabase_migrations.schema_migrations where version = '${VERSION}');
select 'expect_count=${priorCount}';
select 'expect_fp=${historyFpValue}';
select 'fp_match=' || ((${historyFp("")}) = '${historyFpValue}');
select 'count_match=' || (count(*) = ${priorCount}) from supabase_migrations.schema_migrations;
select 'status=PREFLIGHT_OK';
`;
writeFileSync(path.join(OUT, "issm-preflight-gate-a.sql"), preflight, "utf8");

const verify = `
\\set ON_ERROR_STOP on
select 'version_${VERSION}=' || (select count(*)::text from supabase_migrations.schema_migrations where version = '${VERSION}');
select 'history_count=' || count(*)::text from supabase_migrations.schema_migrations;
select 'version_${VERSION}_sha_ok=' || (
  select encode(extensions.digest(convert_to(replace(statements[1], ${crlf}), 'UTF8'), 'sha256'), 'hex') = '${sha}'
  from supabase_migrations.schema_migrations where version = '${VERSION}'
);
select 'document_recovery_exists=' || (to_regclass('public.data_protection_document_recovery') is not null);
select 'quarantined_at_exists=' || exists(
  select 1 from information_schema.columns
  where table_schema='public' and table_name='admission_application_documents' and column_name='quarantined_at'
);
select 'status=VERIFY_${VERSION}_OK';
`;
writeFileSync(path.join(OUT, `issm-verify-${VERSION}.sql`), verify, "utf8");

const planMd = `# Wave 1 Gate A — Session Pooler Execution Plan (NOT EXECUTED)

**Status:** REBOUND to the latest SELECT snapshot — do not execute until migration freeze is owner-confirmed and Session Pooler read-only auth passes.  
**Project:** \`${PROJECT_REF}\`  
**Version:** \`${VERSION}\`  
**Name:** \`${NAME}\`  
**LF SHA256:** \`${sha}\` (matches approved digest)  

## Binding snapshot (must still match at execution)

| Field | Value |
|---|---|
| applied_count | ${priorCount} |
| history_fp | \`${historyFpValue}\` |
| snapshot_at | ${snap.observed_at_utc} |

The count and fingerprint above are the last observed snapshot, not a permanent binding. Preflight and the locked transaction both recheck them. Any drift raises \`fingerprint_drift\` or \`history_count_mismatch\` and the transaction rolls back before COMMIT. Do not apply.

## Forbidden

- Do **not** run stale \`issm-run-dp.ps1\` / \`issm-build-dp.mjs\` (targets \`20261015133000\`, count 121)
- Do **not** \`supabase db push\` / migration repair
- Do **not** apply any other pending migration in this wave
- Do **not** enable \`ISSM_DOCUMENT_RECOVERY_ENABLED\`
- Do **not** apply Gate B / Phase 5 / Phase 6 SQL
- Do **not** GRANT EXECUTE on mutating Gate A RPCs to \`authenticated\`/\`anon\`

## Required freeze

**Status: PENDING OWNER.** This plan does not confirm the freeze.

A migration-only freeze is required during Gate A deployment. It covers:

1. DEV and test provisioning scripts (\`identities:provision\`, \`identities:reset\`, must-campus QA, admissions UAT provision/repair)
2. Demo seeders (placement, academics, admissions UAT)
3. Remote migration apply scripts (\`scripts/apply-migration-file.mjs\`, \`scripts/apply-remote-migrations.mjs\`)
4. Manual migration writers (Supabase dashboard SQL and Management API \`POST /database/migrations\`)

Normal ISSM application operations, login, and application-driven account management stay operational. This freeze does not suspend, edit, or delete any user account.

Re-run preflight immediately before apply. Abort on fingerprint or count drift.

## Procedure (future authorized run only)

1. Interactive Session Pooler password (WinForms; not saved)
2. Host \`aws-0-ap-northeast-1.pooler.supabase.com:5432\`, user \`postgres.${PROJECT_REF}\`
3. Run \`issm-preflight-gate-a.sql\` — require \`fp_match=true\` and \`count_match=true\`
4. Run \`issm-apply-${VERSION}.sql\` in a single transaction (artifact embeds BEGIN/COMMIT)
5. On any exception → transaction rolls back before COMMIT
6. Run \`issm-verify-${VERSION}.sql\`
7. Confirm feature flags remain absent

## Release authorization checklist

| Item | Status |
|---|---|
| Migration-only freeze | PENDING OWNER |
| Production feature flags | OWNER-CONFIRMED ABSENT |
| Gate A execution | NOT AUTHORIZED |
| Account changes | NONE |
| Last observed history | ${priorCount} / \`${historyFpValue}\` — recheck inside the locked transaction; abort on drift |

## Artifacts in this folder

- \`source-file-copy.sql\` — exact origin/main bytes used
- \`source-sha256.txt\`
- \`snapshot-binding.json\`
- \`issm-preflight-gate-a.sql\`
- \`issm-apply-${VERSION}.sql\`
- \`issm-verify-${VERSION}.sql\`
- \`PLAN.md\` (this file)

## Safeguards preserved from Phase 1 runner

- SHARE ROW EXCLUSIVE lock on \`schema_migrations\`
- History fingerprint guard inside transaction
- Count recheck inside transaction
- Statement SHA recorded in history row
- Other-rows-unchanged check
- Post-apply object + privilege checks
- \`ON_ERROR_STOP\` + rollback-before-commit semantics
`;

writeFileSync(path.join(OUT, "PLAN.md"), planMd, "utf8");

console.log(
  JSON.stringify(
    {
      status: "PREPARED",
      plan_dir: OUT,
      version: VERSION,
      sha,
      priorCount,
      history_fp: historyFpValue,
      execute: false,
    },
    null,
    2,
  ),
);
