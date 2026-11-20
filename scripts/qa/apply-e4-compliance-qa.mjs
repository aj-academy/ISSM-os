/**
 * QA-only, fail-closed installer for E4 Student Document Compliance
 * (`20261023090000`, `20261023091500`, `20261023093000`) on QA (`wfjfqrhrvfxhtehipnwv`),
 * preserving post-M8 storage isolation (`academic_documents_storage_can_access`) and
 * attaching Migration 8 `scope_id` + `operational_scope_guard` + trigger to
 * `public.academic_document_submissions`.
 *
 * Never touches Production (ulfpefapjpglqrqbmgxp), ignores .env.local, never prints secrets.
 * Requires explicit owner approval before `--execute`.
 *
 * Usage:
 *   node --use-system-ca scripts/qa/apply-e4-compliance-qa.mjs --preflight
 *   node --use-system-ca scripts/qa/apply-e4-compliance-qa.mjs --execute --confirm-qa=wfjfqrhrvfxhtehipnwv
 *   node --use-system-ca scripts/qa/apply-e4-compliance-qa.mjs --verify
 */
import fs from "node:fs";
import path from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  parseEnvContent,
} from "../lib/qa-runtime-guard.mjs";

const ROOT = process.cwd();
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

if (MODE === "--execute" && flagValue("--confirm-qa") !== QA_PROJECT_REF) {
  console.error(`REFUSED: --execute requires --confirm-qa=${QA_PROJECT_REF} after owner approval.`);
  process.exit(2);
}

const E4_MIGRATIONS = [
  {
    version: "20261023090000",
    name: "20261023090000_academic_student_document_compliance",
    file: "20261023090000_academic_student_document_compliance.sql",
  },
  {
    version: "20261023091500",
    name: "20261023091500_academic_compliance_match_row_security",
    file: "20261023091500_academic_compliance_match_row_security.sql",
  },
  {
    version: "20261023093000",
    name: "20261023093000_academic_compliance_helper_execute_grants",
    file: "20261023093000_academic_compliance_helper_execute_grants.sql",
  },
];

function readMigration(file) {
  const sql = fs.readFileSync(path.join(ROOT, "supabase/migrations", file), "utf8");
  if (/\b(commit|rollback)\b/i.test(sql)) {
    throw new Error(`Migration ${file} contains unexpected transaction keyword`);
  }
  return sql;
}

function extractHardenedStorageFn() {
  const postM8 = readMigration("20261119110000_isolation_post_m8_rpc_and_storage_scope.sql");
  const startMarker = "create or replace function public.academic_documents_storage_can_access(object_name text)";
  const endMarker = "grant execute on function public.academic_documents_storage_can_access(text) to authenticated;";
  const start = postM8.indexOf(startMarker);
  const end = postM8.indexOf(endMarker, start);
  if (start === -1 || end === -1) {
    throw new Error("Could not extract hardened academic_documents_storage_can_access from 20261119110000");
  }
  return postM8.slice(start, end + endMarker.length);
}

const M8_SUBMISSIONS_SCOPE_SQL = `
do $m8_sub$
begin
  if to_regclass('public.academic_document_submissions') is null then
    raise exception 'academic_document_submissions missing after E4 DDL';
  end if;
  if to_regprocedure('public.operational_scope_visible(uuid)') is null
     or to_regprocedure('public.operational_row_assign_and_guard_scope()') is null then
    raise exception 'Migration 8 scope helpers required before attaching submissions scope guard';
  end if;

  alter table public.academic_document_submissions
    add column if not exists scope_id uuid references public.data_scopes(id) on delete restrict;

  create index if not exists academic_document_submissions_scope_id_idx
    on public.academic_document_submissions (scope_id)
    where scope_id is not null;

  drop policy if exists academic_document_submissions_scope_guard on public.academic_document_submissions;
  create policy academic_document_submissions_scope_guard
    on public.academic_document_submissions
    as restrictive
    for all
    to authenticated
    using (public.operational_scope_visible(scope_id))
    with check (public.operational_scope_visible(scope_id));

  drop trigger if exists academic_document_submissions_scope_guard_trigger on public.academic_document_submissions;
  create trigger academic_document_submissions_scope_guard_trigger
    before insert or update or delete on public.academic_document_submissions
    for each row execute function public.operational_row_assign_and_guard_scope();
end $m8_sub$;`;

function makeStatementArrayLiteral(version, body) {
  const tag = `$issm_e4_${version}$`;
  if (body.includes(tag)) throw new Error(`Delimiter collision for ${version}`);
  const normalized = body.endsWith("\n") ? body : `${body}\n`;
  return `array[${tag}${normalized}${tag}]::text[]`;
}

const e4Bodies = new Map(E4_MIGRATIONS.map((m) => [m.version, readMigration(m.file)]));
const HARDENED_STORAGE_SQL = extractHardenedStorageFn();

const LEDGER_STAMP_SQL = `
do $e4_ledger_guard$
begin
  if exists (
    select 1 from supabase_migrations.schema_migrations sm
    where sm.version in (${E4_MIGRATIONS.map((m) => `'${m.version}'`).join(", ")})
  ) then
    raise exception 'E4_LEDGER_ALREADY_STAMPED';
  end if;
end $e4_ledger_guard$;

insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
values
${E4_MIGRATIONS.map((m) => `  ('${m.version}', '${m.name}', ${makeStatementArrayLiteral(m.version, e4Bodies.get(m.version))}, current_user)`).join(",\n")};
`;

const EXECUTE_SQL = `BEGIN;
${E4_MIGRATIONS.map((m) => e4Bodies.get(m.version)).join("\n\n")}

-- Preserve post-M8 hardened storage access from 20261119110000
${HARDENED_STORAGE_SQL}

-- Attach Migration 8 scope_id + restrictive policy + trigger to academic_document_submissions
${M8_SUBMISSIONS_SCOPE_SQL}

${LEDGER_STAMP_SQL}
notify pgrst, 'reload schema';
COMMIT;`;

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

const INSPECT_SQL = `
select
  to_regclass('public.academic_document_requirements') is not null as has_requirements_table,
  to_regclass('public.academic_document_submissions') is not null as has_submissions_table,
  to_regclass('public.academic_document_review_events') is not null as has_review_events_table,
  exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'academic_document_submissions' and column_name = 'scope_id'
  ) as submissions_has_scope_id,
  exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'academic_document_submissions' and policyname = 'academic_document_submissions_scope_guard'
  ) as submissions_has_scope_policy,
  (
    select pg_get_functiondef('public.academic_documents_storage_can_access(text)'::regprocedure) like '%operational_scope_visible%'
  ) as storage_fn_has_scope_isolation,
  (
    select count(*)::int from supabase_migrations.schema_migrations
    where version in ('20261023090000', '20261023091500', '20261023093000')
  ) as e4_ledger_entries;
`;

if (MODE === "--preflight" || MODE === "--verify") {
  const [row] = await readQuery(INSPECT_SQL);
  console.log(JSON.stringify({ mode: MODE, qaRef: QA_PROJECT_REF, state: row }, null, 2));
  if (MODE === "--verify") {
    const ok =
      row?.has_requirements_table &&
      row?.has_submissions_table &&
      row?.has_review_events_table &&
      row?.submissions_has_scope_id &&
      row?.submissions_has_scope_policy &&
      row?.storage_fn_has_scope_isolation &&
      row?.e4_ledger_entries === 3;
    if (!ok) process.exitCode = 1;
  }
} else if (MODE === "--execute") {
  const [pre] = await readQuery(INSPECT_SQL);
  if (pre.has_requirements_table || pre.e4_ledger_entries > 0) {
    console.error("REFUSED: E4 compliance tables or ledger entries already exist in QA.", pre);
    process.exit(2);
  }
  const res = await mgmt(EXECUTE_SQL, { readOnly: false });
  if (!res.ok) {
    console.error("E4 QA apply failed (rolled back):", res.status, res.text.slice(0, 1200));
    process.exit(1);
  }
  const [post] = await readQuery(INSPECT_SQL);
  console.log(JSON.stringify({ mode: "EXECUTED_E4_QA", qaRef: QA_PROJECT_REF, state: post }, null, 2));
}
