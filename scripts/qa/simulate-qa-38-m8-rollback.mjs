/**
 * End-to-end rollback-only QA simulation for:
 *   Phase A: All 38 QA `public.users` classified to TEST + institution-specific scoped memberships
 *   Pre-M8:  `20261119100000_isolation_pre_m8_rls_and_attendance_lock.sql`
 *   Phase B: Full 88-table Migration 8 (`20261116220000_operational_scope_guard.sql`) +
 *            deterministic owner-scope backfill (ZERO manual lock hacks; preserving ambiguous NULL rows)
 *   Post-M8: `20261119110000_isolation_post_m8_rpc_and_storage_scope.sql` +
 *            positive & negative RPC / Storage / audit_logs / attendance-lock verification
 *
 * Modes (strictly non-mutating across commits):
 *   --inspect-backfill   Strictly read-only query of all 88 Migration 8 tables on QA
 *   --simulate           (default) Full BEGIN ... Phase A -> Pre-M8 -> M8 -> Backfill -> Post-M8 -> Checks ... ROLLBACK
 *
 * Never commits, never touches Production (ulfpefapjpglqrqbmgxp), refuses --apply/--commit/--execute.
 */
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
} from "../lib/qa-runtime-guard.mjs";
import {
  APPLY_BLOCK_38,
  DECLARE_BLOCK_38,
  MATRIX_FUNCTIONS_38,
  diffMatrix,
  extractReport,
  loadState,
  mgmt,
  readQuery,
} from "./classify-qa-38.mjs";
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

export { M8_TABLES };
if (M8_TABLES.length !== 88) {
  throw new Error(`Expected 88 Migration 8 tables, parsed ${M8_TABLES.length}`);
}

const argv = process.argv.slice(2);
for (const forbidden of ["--apply", "--commit", "--execute"]) {
  if (argv.includes(forbidden)) {
    console.error(
      `REFUSED: ${forbidden} is forbidden in rollback-only simulator (Production=${PRODUCTION_PROJECT_REF}).`,
    );
    process.exit(2);
  }
}
const INSPECT_ONLY = argv.includes("--inspect-backfill");

const INSPECT_COLUMNS_SQL = `
select
  t.tbl,
  c.has_inst,
  coalesce(c.actor_cols, array[]::text[]) as actor_cols
from unnest(array[${M8_TABLES.map((t) => `'${t}'`).join(", ")}]::text[]) as t(tbl)
left join lateral (
  select
    bool_or(column_name = 'institution_id') as has_inst,
    array_agg(column_name order by case column_name
      when 'created_by' then 1
      when 'uploaded_by' then 2
      when 'recorded_by' then 3
      when 'marked_by' then 4
      when 'initiated_by' then 5
      when 'changed_by' then 6
      when 'granted_by' then 7
      when 'updated_by' then 8
      when 'user_id' then 9
      else 99 end) filter (where column_name in (
        'created_by','uploaded_by','recorded_by','marked_by','initiated_by',
        'changed_by','granted_by','updated_by','user_id'
      )) as actor_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = t.tbl
) c on true
order by t.tbl;`;

function buildInspectCountPlpgsql() {
  return `do $insp$
declare
  v_rec record;
  v_total int;
  v_det int;
  v_tier text;
  v_out jsonb := '[]'::jsonb;
begin
  for v_rec in
    select
      t.tbl,
      bool_or(c.column_name = 'institution_id') as has_inst,
      bool_or(c.column_name = 'student_profile_id') as has_sp_id,
      bool_or(c.column_name = 'student_id') as has_stu_id,
      array_agg(c.column_name::text order by case c.column_name
        when 'created_by' then 1
        when 'uploaded_by' then 2
        when 'recorded_by' then 3
        when 'marked_by' then 4
        when 'requested_by' then 5
        when 'issued_by' then 6
        when 'confirmed_by' then 7
        when 'decided_by' then 8
        when 'assigned_by' then 9
        when 'committed_by' then 10
        when 'initiated_by' then 11
        when 'changed_by' then 12
        when 'granted_by' then 13
        when 'user_id' then 14
        when 'updated_by' then 15
        else 99 end) filter (where c.column_name in (
          'created_by','uploaded_by','recorded_by','marked_by','requested_by',
          'issued_by','confirmed_by','decided_by','assigned_by','committed_by',
          'initiated_by','changed_by','granted_by','user_id','updated_by'
        )) as actor_cols
    from unnest(array[${M8_TABLES.map((t) => `'${t}'`).join(", ")}]::text[]) as t(tbl)
    left join information_schema.columns c
      on c.table_schema = 'public' and c.table_name = t.tbl
    group by t.tbl
    order by t.tbl
  loop
    if to_regclass(format('public.%I', v_rec.tbl)) is null then
      continue;
    end if;
    execute format('select count(*)::int from public.%I', v_rec.tbl) into v_total;
    if v_total = 0 then
      continue;
    end if;
    if v_rec.actor_cols is not null and cardinality(v_rec.actor_cols) > 0 then
      declare
        v_coalesce text;
      begin
        select string_agg(format('r.%I', col), ', ') into v_coalesce from unnest(v_rec.actor_cols) as col;
        v_coalesce := 'coalesce(' || v_coalesce || ')';
        if v_rec.has_inst then
          execute format(
            'select count(*)::int from public.%I r join public.users u on u.id = %s and u.institution_id = r.institution_id',
            v_rec.tbl, v_coalesce
          ) into v_det;
        else
          execute format(
            'select count(*)::int from public.%I r join public.users u on u.id = %s',
            v_rec.tbl, v_coalesce
          ) into v_det;
        end if;
        v_tier := 'actor:' || array_to_string(v_rec.actor_cols, ',');
      end;
    elsif v_rec.has_sp_id and v_rec.has_inst then
      execute format(
        'select count(*)::int from public.%I r join public.student_profiles sp on sp.id = r.student_profile_id and sp.institution_id = r.institution_id join public.users u on u.id = sp.user_id and u.institution_id = sp.institution_id',
        v_rec.tbl
      ) into v_det;
      v_tier := 'fk:student_profile_id->users';
    elsif v_rec.has_stu_id and v_rec.has_inst then
      execute format(
        'select count(*)::int from public.%I r join public.student_profiles sp on sp.id = r.student_id and sp.institution_id = r.institution_id join public.users u on u.id = sp.user_id and u.institution_id = sp.institution_id',
        v_rec.tbl
      ) into v_det;
      v_tier := 'fk:student_id->student_profiles';
    else
      v_det := 0;
      v_tier := 'none';
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object(
      'table', v_rec.tbl,
      'total', v_total,
      'hasInst', coalesce(v_rec.has_inst, false),
      'provenanceSource', v_tier,
      'deterministicCreatorRows', v_det,
      'unresolvedNullOrOtherRows', v_total - v_det
    ));
  end loop;
  raise exception 'BACKFILL_INSPECT:%', jsonb_build_object('tables', v_out)::text using errcode = 'P0001';
end $insp$;`;
}

function buildSimulateM8Sql(gate1AlreadyApplied) {
  const phaseABlock = gate1AlreadyApplied
    ? `DO $pA$
declare
  v_before jsonb;
begin
  if (select count(*) from public.users) <> 38
     or (select count(*) from public.users where data_class <> 'TEST') <> 0
     or (select count(*) from public.data_scopes where kind = 'TEST') <> 38
     or (select count(*) from public.data_scope_memberships) <> 149 then
    raise exception 'PRECONDITION_FAILED Gate 1 baseline drifted';
  end if;
  v_before := pg_temp.qa_matrix();
  perform set_config('issm.sim_before', v_before::text, true);
  perform set_config('issm.sim_after_a', v_before::text, true);
end $pA$;`
    : `DO $pA$
declare${DECLARE_BLOCK_38}
begin
  perform set_config('issm.sim_before', pg_temp.qa_matrix()::text, true);${APPLY_BLOCK_38}
  perform set_config('issm.sim_after_a', pg_temp.qa_matrix()::text, true);
end $pA$;`;

  const sql = `BEGIN;
${MATRIX_FUNCTIONS_38}
${SECURITY_CHECKS_FUNCTIONS_SQL}
${phaseABlock}

${PRE_M8_SQL}

${M8_SQL}

${DETERMINISTIC_BACKFILL_SQL}

${POST_M8_SQL}

${LEDGER_STAMP_SQL}

DO $pB$
declare
  v_m8_cols int;
  v_remaining_null int := 0;
  v_total_rows int := 0;
  v_tbl text;
  v_cnt int;
  v_null_cnt int;
  v_after_b jsonb;
  v_sec jsonb;
  v_ledger_total int;
  v_ledger_entries jsonb;
  v_gate1 jsonb;
begin
  select count(*)::int into v_m8_cols
  from information_schema.columns
  where table_schema = 'public' and column_name = 'scope_id' and table_name <> 'data_scope_memberships';

  foreach v_tbl in array array[${M8_TABLES.map((t) => `'${t}'`).join(", ")}] loop
    if to_regclass(format('public.%I', v_tbl)) is null then
      continue;
    end if;
    execute format('select count(*)::int, count(*) filter (where scope_id is null)::int from public.%I', v_tbl)
      into v_cnt, v_null_cnt;
    v_total_rows := v_total_rows + v_cnt;
    v_remaining_null := v_remaining_null + v_null_cnt;
  end loop;

  select count(*)::int into v_ledger_total from supabase_migrations.schema_migrations;
  select coalesce(jsonb_agg(jsonb_build_object(
    'version', sm.version,
    'name', sm.name,
    'stmtCount', cardinality(sm.statements),
    'stmtLength', length(sm.statements[1]),
    'createdBy', sm.created_by
  ) order by sm.version), '[]'::jsonb)
  into v_ledger_entries
  from supabase_migrations.schema_migrations sm
  where sm.version in (${MIGRATION_SEQUENCE.map((m) => `'${m.version}'`).join(", ")});

  select jsonb_build_object(
    'testUsers', (select count(*)::int from public.users where data_class = 'TEST'),
    'unknownUsers', (select count(*)::int from public.users where data_class = 'UNKNOWN'),
    'realUsers', (select count(*)::int from public.users where data_class = 'REAL'),
    'totalScopes', (select count(*)::int from public.data_scopes),
    'testScopes', (select count(*)::int from public.data_scopes where kind = 'TEST'),
    'memberships', (select count(*)::int from public.data_scope_memberships),
    'realScopeMemberships', (select count(*)::int from public.data_scope_memberships m join public.data_scopes s on s.id = m.scope_id where s.kind = 'REAL'),
    'crossInstitutionMemberships', (select count(*)::int from public.data_scope_memberships m join public.data_scopes s on s.id = m.scope_id join public.users u on u.id = m.user_id where s.institution_id <> u.institution_id)
  ) into v_gate1;

  v_after_b := pg_temp.qa_matrix();
  v_sec := pg_temp.qa_security_checks();
  raise exception 'M8_SIM_REPORT:%', jsonb_build_object(
    'm8ScopeColumnsAdded', v_m8_cols,
    'm8TotalRows', v_total_rows,
    'backfilledDeterministicTestRows', v_total_rows - v_remaining_null,
    'preservedNullScopeRows', v_remaining_null,
    'backfillLockBlockersEncountered', coalesce(nullif(current_setting('issm.sim_lock_blockers', true), ''), '[]')::jsonb,
    'ledgerTotalInTx', v_ledger_total,
    'ledgerStampedEntries', v_ledger_entries,
    'gate1PreservedInTx', v_gate1,
    'securityChecks', v_sec,
    'before', current_setting('issm.sim_before')::jsonb,
    'afterPhaseA', current_setting('issm.sim_after_a')::jsonb,
    'afterPhaseB', v_after_b
  )::text using errcode = 'P0001';
end $pB$;
ROLLBACK;`;

  if (!sql.trimStart().startsWith("BEGIN;") || !sql.trimEnd().endsWith("ROLLBACK;")) {
    throw new Error("REFUSED: SIMULATE_M8_SQL is not rollback-wrapped");
  }
  return sql;
}

if (INSPECT_ONLY) {
  const [cols, inspRes] = await Promise.all([
    readQuery(INSPECT_COLUMNS_SQL),
    mgmt(`BEGIN; ${buildInspectCountPlpgsql()} ROLLBACK;`, { readOnly: false }),
  ]);
  const insp = extractReport(inspRes.text, "BACKFILL_INSPECT:");
  if (!insp) {
    console.error("Backfill inspect failed:", inspRes.status, inspRes.text.slice(0, 1200));
    process.exit(1);
  }
  const totals = insp.tables.reduce(
    (acc, r) => ({
      nonEmptyTables: acc.nonEmptyTables + 1,
      totalRows: acc.totalRows + r.total,
      deterministicCreatorRows: acc.deterministicCreatorRows + r.deterministicCreatorRows,
      unresolvedNullOrOtherRows: acc.unresolvedNullOrOtherRows + r.unresolvedNullOrOtherRows,
    }),
    { nonEmptyTables: 0, totalRows: 0, deterministicCreatorRows: 0, unresolvedNullOrOtherRows: 0 },
  );
  console.log(
    JSON.stringify(
      {
        mode: "INSPECT_M8_BACKFILL_READ_ONLY",
        qaRef: QA_PROJECT_REF,
        m8TablesCount: M8_TABLES.length,
        tablesWithoutInstitutionId: cols.filter((c) => !c.has_inst).map((c) => c.tbl),
        summary: totals,
        nonEmptyTables: insp.tables,
      },
      null,
      2,
    ),
  );
} else {
  const pre = await loadState();
  const gate1AlreadyApplied = pre.users.filter((u) => u.data_class === "TEST").length === 38;
  const simulateSql = buildSimulateM8Sql(gate1AlreadyApplied);
  const res = await mgmt(simulateSql, { readOnly: false });
  const report = extractReport(res.text, "M8_SIM_REPORT:");
  const post = await loadState();
  if (post.digest !== pre.digest || post.scopeIdColumns !== 0 || post.ledger.n !== pre.ledger.n) {
    throw new Error("CRITICAL: QA state changed after Gate 2 rollback-only simulation!");
  }
  if (!report) {
    console.error("Simulation failed:", res.status, res.text.slice(0, 2000));
    process.exit(1);
  }
  console.log(
    JSON.stringify(
      {
        mode: gate1AlreadyApplied ? "SIMULATE_GATE2_WITH_LEDGER_ROLLBACK_ONLY" : "SIMULATE_PHASE_A_AND_B_ROLLBACK_ONLY",
        qaRef: QA_PROJECT_REF,
        zeroCommittedMutations: true,
        stateDigest: post.digest,
        ledgerTotalInTx: report.ledgerTotalInTx,
        ledgerStampedEntries: report.ledgerStampedEntries,
        gate1PreservedInTx: report.gate1PreservedInTx,
        m8ScopeColumnsAddedInTx: report.m8ScopeColumnsAdded,
        m8TotalRows: report.m8TotalRows,
        backfilledDeterministicTestRows: report.backfilledDeterministicTestRows,
        preservedNullScopeRows: report.preservedNullScopeRows,
        backfillLockBlockersEncountered: report.backfillLockBlockersEncountered,
        securityChecks: report.securityChecks,
        actorsTested: Object.keys(report.afterPhaseB).length,
        diffBeforeToPhaseA: diffMatrix(report.before, report.afterPhaseA),
        diffBeforeToPhaseB: diffMatrix(report.before, report.afterPhaseB),
        keyActorSummaries: Object.fromEntries(
          [
            "academics-admin-ui@issm.test",
            "academics-faculty-ui@issm.test",
            "academics-coordinator-ui@issm.test",
            "academics-class-teacher-ui@issm.test",
            "academics-student-ui@issm.test",
            "placements-student-ui@issm.test",
            "admissions-admin-ui@issm.test",
            "placements-admin-ui@issm.test",
            "placements-coordinator-ui@issm.test",
            "gsa-ui@issm.test",
            "faculty-qa@issm.test",
            "academics-student-qa@issm.test",
            "counsellor-b-scope342@issm.test",
            "vendor-portal-qa@issm.test",
            "phase4-gsa-wfjfqr@issm-qa.test",
            "xinst-b-adm-admin@xinst-qa-20261105.test",
            "xinst-b-plc-coord@xinst-qa-20261105.test",
            "xinst-b-student@xinst-qa-20261105.test",
          ].map((email) => [email, report.afterPhaseB[email]]),
        ),
      },
      null,
      2,
    ),
  );
}
