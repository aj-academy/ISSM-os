import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();

export const PRE_M8_FILENAME = "20261119100000_isolation_pre_m8_rls_and_attendance_lock";
export const M8_FILENAME = "20261116220000_operational_scope_guard";
export const POST_M8_FILENAME = "20261119110000_isolation_post_m8_rpc_and_storage_scope";

export const MIGRATION_SEQUENCE = [
  { version: "20261119100000", name: PRE_M8_FILENAME, file: `${PRE_M8_FILENAME}.sql` },
  { version: "20261116220000", name: M8_FILENAME, file: `${M8_FILENAME}.sql` },
  { version: "20261119110000", name: POST_M8_FILENAME, file: `${POST_M8_FILENAME}.sql` },
];

export function loadMigrationSql(file) {
  const fullPath = path.join(ROOT, "supabase/migrations", file);
  const raw = fs.readFileSync(fullPath, "utf8");
  if (/\b(commit|rollback)\b/i.test(raw)) {
    throw new Error(`Migration ${file} contains unexpected transaction keyword`);
  }
  return raw;
}

export function extractM8Tables(sql) {
  const start = sql.indexOf("tables text[] := array[");
  const end = sql.indexOf("];", start);
  if (start === -1 || end === -1) {
    throw new Error("Could not extract tables array from Migration 8 SQL");
  }
  return [...sql.slice(start, end).matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
}

export const PRE_M8_SQL = loadMigrationSql(`${PRE_M8_FILENAME}.sql`);
export const M8_SQL = loadMigrationSql(`${M8_FILENAME}.sql`);
export const POST_M8_SQL = loadMigrationSql(`${POST_M8_FILENAME}.sql`);
export const M8_TABLES = extractM8Tables(M8_SQL);

if (M8_TABLES.length !== 88) {
  throw new Error(`Expected 88 Migration 8 tables, parsed ${M8_TABLES.length}`);
}

const SQL_BY_VERSION = new Map([
  ["20261119100000", PRE_M8_SQL],
  ["20261116220000", M8_SQL],
  ["20261119110000", POST_M8_SQL],
]);

function makeStatementArrayLiteral(version, body) {
  const tag = `$issm_body_${version}$`;
  if (body.includes(tag)) {
    throw new Error(`Migration ${version} SQL unexpectedly contains delimiter ${tag}`);
  }
  const normalized = body.endsWith("\n") ? body : `${body}\n`;
  return `array[${tag}${normalized}${tag}]::text[]`;
}

/**
 * Atomic, fail-closed migration ledger stamp matching repository convention
 * (`version`, `name`, `statements text[] NOT NULL`, `created_by text NOT NULL`).
 * Ensures every migration is stamped exactly once without altering table constraints.
 */
export const LEDGER_STAMP_SQL = `
do $issm_ledger_guard$
begin
  if exists (
    select 1
    from supabase_migrations.schema_migrations sm
    where sm.version in (${MIGRATION_SEQUENCE.map((m) => `'${m.version}'`).join(", ")})
       or sm.name in (${MIGRATION_SEQUENCE.map((m) => `'${m.name}'`).join(", ")})
  ) then
    raise exception 'LEDGER_ALREADY_STAMPED';
  end if;
end $issm_ledger_guard$;

insert into supabase_migrations.schema_migrations (version, name, statements, created_by)
values
${MIGRATION_SEQUENCE.map((m) => {
  const body = SQL_BY_VERSION.get(m.version);
  if (!body) throw new Error(`Missing SQL body for ${m.version}`);
  return `  ('${m.version}', '${m.name}', ${makeStatementArrayLiteral(m.version, body)}, current_user)`;
}).join(",\n")};

do $issm_ledger_check$
declare
  v_cnt int;
  v_bad int;
begin
  select
    count(*)::int,
    count(*) filter (
      where cardinality(statements) is distinct from 1
         or coalesce(length(statements[1]), 0) = 0
         or coalesce(nullif(created_by, ''), '') = ''
    )::int
  into v_cnt, v_bad
  from supabase_migrations.schema_migrations
  where version in (${MIGRATION_SEQUENCE.map((m) => `'${m.version}'`).join(", ")});

  if v_cnt <> ${MIGRATION_SEQUENCE.length} or v_bad <> 0 then
    raise exception 'LEDGER_STAMP_INVALID count=% bad=%', v_cnt, v_bad;
  end if;
end $issm_ledger_check$;`;

/**
 * Deterministic owner-first scope_id backfill across Migration 8 operational tables.
 * Preserves any ambiguous/null-creator rows as NULL (never guesses ownership).
 * Relies on 20261119100000_isolation_pre_m8_rls_and_attendance_lock.sql so
 * academic_attendance_entries permits postgres/service_role initial scope_id-only
 * backfill while still blocking all client/attendance column mutations.
 */
export const DETERMINISTIC_BACKFILL_SQL = `
  do $bf$
  declare
    v_rec record;
    v_sql text;
    v_coalesce text;
    v_updated int;
    v_total_updated int := 0;
    v_locked_tables text[] := array[]::text[];
  begin
    update public.student_academic_enrolments r
       set scope_id = s.id
      from public.student_profiles sp
      join public.data_scopes s
        on s.kind = 'TEST' and s.owner_user_id = sp.user_id and s.institution_id = sp.institution_id
     where r.scope_id is null
       and sp.id = r.student_profile_id
       and sp.institution_id = r.institution_id;
    get diagnostics v_updated = row_count;
    v_total_updated := v_total_updated + v_updated;

    update public.student_house_assignments r
       set scope_id = s.id
      from public.student_profiles sp
      join public.data_scopes s
        on s.kind = 'TEST' and s.owner_user_id = sp.user_id and s.institution_id = sp.institution_id
     where r.scope_id is null
       and sp.id = r.student_profile_id
       and sp.institution_id = r.institution_id;
    get diagnostics v_updated = row_count;
    v_total_updated := v_total_updated + v_updated;

    update public.faculty_assignments r
       set scope_id = s.id
      from public.faculty_profiles fp
      join public.data_scopes s
        on s.kind = 'TEST' and s.owner_user_id = fp.user_id and s.institution_id = fp.institution_id
     where r.scope_id is null
       and fp.id = r.faculty_profile_id
       and fp.institution_id = r.institution_id;
    get diagnostics v_updated = row_count;
    v_total_updated := v_total_updated + v_updated;

    update public.section_class_teacher_assignments r
       set scope_id = s.id
      from public.data_scopes s
     where r.scope_id is null
       and s.kind = 'TEST'
       and s.owner_user_id = coalesce(r.faculty_user_id, r.assigned_by)
       and s.institution_id = r.institution_id;
    get diagnostics v_updated = row_count;
    v_total_updated := v_total_updated + v_updated;

    update public.admission_vendor_memberships r
       set scope_id = s.id
      from public.data_scopes s
     where r.scope_id is null
       and s.kind = 'TEST'
       and s.owner_user_id = coalesce(r.user_id, r.created_by, r.updated_by)
       and s.institution_id = r.institution_id;
    get diagnostics v_updated = row_count;
    v_total_updated := v_total_updated + v_updated;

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
      join information_schema.columns c
        on c.table_schema = 'public' and c.table_name = t.tbl
      group by t.tbl
      having bool_or(c.column_name = 'scope_id')
      order by t.tbl
    loop
      if v_rec.actor_cols is not null and cardinality(v_rec.actor_cols) > 0 then
        select string_agg(format('r.%I', col), ', ') into v_coalesce from unnest(v_rec.actor_cols) as col;
        v_coalesce := 'coalesce(' || v_coalesce || ')';
        if v_rec.has_inst then
          v_sql := format(
            'update public.%I r set scope_id = s.id from public.data_scopes s where r.scope_id is null and s.kind = ''TEST'' and s.owner_user_id = %s and s.institution_id = r.institution_id',
            v_rec.tbl, v_coalesce
          );
        else
          v_sql := format(
            'update public.%I r set scope_id = s.id from public.data_scopes s where r.scope_id is null and s.kind = ''TEST'' and s.owner_user_id = %s',
            v_rec.tbl, v_coalesce
          );
        end if;
      elsif v_rec.has_sp_id and v_rec.has_inst then
        v_sql := format(
          'update public.%I r set scope_id = s.id from public.student_profiles sp join public.data_scopes s on s.kind = ''TEST'' and s.owner_user_id = sp.user_id and s.institution_id = sp.institution_id where r.scope_id is null and sp.id = r.student_profile_id and sp.institution_id = r.institution_id',
          v_rec.tbl
        );
      elsif v_rec.has_stu_id and v_rec.has_inst then
        v_sql := format(
          'update public.%I r set scope_id = s.id from public.student_profiles sp join public.data_scopes s on s.kind = ''TEST'' and s.owner_user_id = sp.user_id and s.institution_id = sp.institution_id where r.scope_id is null and sp.id = r.student_id and sp.institution_id = r.institution_id',
          v_rec.tbl
        );
      else
        continue;
      end if;
      begin
        execute v_sql;
        get diagnostics v_updated = row_count;
        v_total_updated := v_total_updated + v_updated;
      exception when others then
        v_locked_tables := array_append(v_locked_tables, v_rec.tbl || ':' || sqlerrm);
        raise;
      end;
    end loop;
    perform set_config('issm.sim_backfilled_rows', v_total_updated::text, true);
    perform set_config('issm.sim_lock_blockers', array_to_json(v_locked_tables)::text, true);
  end $bf$;`;

/**
 * In-transaction positive & negative security verification suite for RPCs,
 * Storage object policies, audit_logs RLS, and attendance lock enforcement.
 */
export const SECURITY_CHECKS_FUNCTIONS_SQL = `
create or replace function pg_temp.qa_security_checks()
returns jsonb
language plpgsql
as $sc$
declare
  v_gsa_id uuid := '6d88e4cc-e755-4117-9a03-c30bbe51b9b9';
  v_acad_admin uuid := 'd802b7e3-a63e-480a-b5db-e98765f12b98';
  v_plc_admin uuid := '35a14c77-3ced-43b6-9493-223dd69e7fbe';
  v_adm_admin uuid := '73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a';
  v_counsellor_b uuid := 'ff02ba03-2ec2-4dd3-aa4f-6244bd8ae6b6';
  v_dual_student uuid := '6bd3ee13-7dec-40e6-9ad5-88bd635c6125';
  v_plc_student_qa uuid := 'e77a570e-5a34-4e78-aa3d-377ed5e1fd16';
  v_xinst_adm uuid := 'cae72eef-b0df-4a4e-92a4-00989821a650';
  v_xinst_plc uuid := '3f9f8852-ec99-4de8-9474-91af1bbcbfe9';
  v_acad_faculty uuid := 'abb3cdb0-c15e-4fa4-bc5a-2c607cd2279e';
  v_acad_coord uuid := 'b187c501-38ee-4a5c-ad49-ccb9a6f252b9';

  v_gsa_audits int := 0;
  v_xinst_audits int := 0;
  v_plc_admin_idents int := 0;
  v_xinst_plc_idents int := 0;
  v_xinst_plc_dataset int := 0;
  v_acad_faculty_opts int := 0;
  v_xinst_faculty_opts int := 0;
  v_dual_stu_opps int := 0;
  v_qa_stu_opps int := 0;
  v_dual_stu_cards int := 0;
  v_qa_stu_cards int := 0;
  v_xinst_adm_del_groups int := 0;
  v_adm_obj_acad_admin boolean := false;
  v_adm_obj_counsellor_b boolean := false;
  v_adm_obj_xinst boolean := false;
  v_email_att_anon_uuid boolean := false;
  v_att_entry_id uuid;
  v_att_lock_blocked boolean := false;
  v_drive_id uuid;
  v_plc_storage_own boolean := false;
  v_plc_storage_xinst boolean := false;
  v_acad_storage_own boolean := false;
  v_acad_storage_xinst boolean := false;
  v_sample_adm_obj text;
  v_sample_met_obj text;
  v_met_obj_xinst boolean := false;
begin
  perform set_config('role', 'authenticated', true);

  -- 1. audit_logs RLS: ISSM GSA sees ISSM TEST audit logs, XINST GSA sees 0 ISSM logs
  perform set_config('request.jwt.claims', json_build_object('sub', v_gsa_id, 'role', 'authenticated')::text, true);
  select count(*)::int into v_gsa_audits from public.audit_logs;

  perform set_config('request.jwt.claims', json_build_object('sub', v_xinst_adm, 'role', 'authenticated')::text, true);
  select count(*)::int into v_xinst_audits from public.audit_logs where institution_id <> '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba';

  -- 2. Placement identities & dataset RPC isolation
  perform set_config('request.jwt.claims', json_build_object('sub', v_plc_admin, 'role', 'authenticated')::text, true);
  select jsonb_array_length(coalesce(public.list_placement_academic_student_identities(), '[]'::jsonb)) into v_plc_admin_idents;
  select id into v_drive_id from public.placement_drives where institution_id = '6131c818-b55b-4ca1-9c48-0d885c32bc8d' limit 1;
  if v_drive_id is not null then
    v_plc_storage_own := public.placement_documents_storage_can_manage('6131c818-b55b-4ca1-9c48-0d885c32bc8d/drives/' || v_drive_id::text || '/jd/test.pdf');
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_xinst_plc, 'role', 'authenticated')::text, true);
  select jsonb_array_length(coalesce(public.list_placement_academic_student_identities(), '[]'::jsonb)) into v_xinst_plc_idents;
  select jsonb_array_length(coalesce(public.list_placement_student_dataset(), '[]'::jsonb)) into v_xinst_plc_dataset;
  if v_drive_id is not null then
    v_plc_storage_xinst := public.placement_documents_storage_can_manage('6131c818-b55b-4ca1-9c48-0d885c32bc8d/drives/' || v_drive_id::text || '/jd/test.pdf');
  end if;

  -- 3. Faculty mapping RPCs (campus + data_class)
  perform set_config('request.jwt.claims', json_build_object('sub', v_acad_coord, 'role', 'authenticated')::text, true);
  select count(*)::int into v_acad_faculty_opts from public.list_faculty_mapping_options();

  perform set_config('request.jwt.claims', json_build_object('sub', v_xinst_plc, 'role', 'authenticated')::text, true);
  select count(*)::int into v_xinst_faculty_opts from public.list_faculty_mapping_options();

  -- 4. Student self-service placement RPC isolation
  perform set_config('request.jwt.claims', json_build_object('sub', v_dual_student, 'role', 'authenticated')::text, true);
  select jsonb_array_length(coalesce(public.list_own_placement_opportunities(), '[]'::jsonb)) into v_dual_stu_opps;
  select jsonb_array_length(coalesce(public.list_own_placement_drive_cards(), '[]'::jsonb)) into v_dual_stu_cards;

  perform set_config('request.jwt.claims', json_build_object('sub', v_plc_student_qa, 'role', 'authenticated')::text, true);
  select jsonb_array_length(coalesce(public.list_own_placement_opportunities(), '[]'::jsonb)) into v_qa_stu_opps;
  select jsonb_array_length(coalesce(public.list_own_placement_drive_cards(), '[]'::jsonb)) into v_qa_stu_cards;

  -- 5. Deleted leads RPCs cross-inst isolation
  perform set_config('request.jwt.claims', json_build_object('sub', v_xinst_adm, 'role', 'authenticated')::text, true);
  select coalesce((public.list_admissions_deleted_lead_date_groups()->>'total')::int, 0) into v_xinst_adm_del_groups;

  -- 6. Storage helpers across all buckets (malformed paths, orphan objects, cross-scope, cross-inst)
  perform set_config('request.jwt.claims', json_build_object('sub', v_adm_admin, 'role', 'authenticated')::text, true);
  v_adm_obj_acad_admin := public.admission_documents_storage_can_access('6131c818-b55b-4ca1-9c48-0d885c32bc8d/aaaaaaaa-0000-0000-0000-000000000000/legacy.pdf', false);
  v_email_att_anon_uuid := public.institution_email_attachments_storage_can_access('6131c818-b55b-4ca1-9c48-0d885c32bc8d/not-a-uuid/file.pdf', false);

  perform set_config('request.jwt.claims', json_build_object('sub', v_counsellor_b, 'role', 'authenticated')::text, true);
  v_adm_obj_counsellor_b := public.admission_documents_storage_can_access('6131c818-b55b-4ca1-9c48-0d885c32bc8d/aaaaaaaa-0000-0000-0000-000000000000/legacy.pdf', false);

  perform set_config('request.jwt.claims', json_build_object('sub', v_xinst_adm, 'role', 'authenticated')::text, true);
  v_adm_obj_xinst := public.admission_documents_storage_can_access('6131c818-b55b-4ca1-9c48-0d885c32bc8d/aaaaaaaa-0000-0000-0000-000000000000/legacy.pdf', false);
  v_met_obj_xinst := public.admission_met_monitoring_storage_can_select('6131c818-b55b-4ca1-9c48-0d885c32bc8d/00000000-0000-0000-0000-000000000001/snap.jpg');
  v_acad_storage_xinst := public.academic_documents_storage_can_access('6131c818-b55b-4ca1-9c48-0d885c32bc8d/STUDENT/363f25cd-d1e4-4b35-afab-42534ff6420b/00000000-0000-0000-0000-000000000001/doc.pdf');

  perform set_config('request.jwt.claims', json_build_object('sub', v_acad_admin, 'role', 'authenticated')::text, true);
  v_acad_storage_own := public.academic_documents_storage_can_access('6131c818-b55b-4ca1-9c48-0d885c32bc8d/STUDENT/363f25cd-d1e4-4b35-afab-42534ff6420b/00000000-0000-0000-0000-000000000001/doc.pdf');

  -- 7. Attendance lock STILL blocks authenticated status edits on SUBMITTED/LOCKED rows
  perform set_config('request.jwt.claims', json_build_object('sub', v_acad_admin, 'role', 'authenticated')::text, true);
  select e.id into v_att_entry_id
  from public.academic_attendance_entries e
  join public.academic_attendance_sessions s on s.id = e.attendance_session_id
  where s.status in ('SUBMITTED', 'LOCKED')
  limit 1;
  if v_att_entry_id is not null then
    begin
      update public.academic_attendance_entries set status = status where id = v_att_entry_id;
      v_att_lock_blocked := false;
    exception when others then
      v_att_lock_blocked := (sqlerrm like '%ATTENDANCE_SESSION_LOCKED%');
    end;
  else
    v_att_lock_blocked := true;
  end if;

  reset role;
  perform set_config('request.jwt.claims', '', true);

  return jsonb_build_object(
    'gsaAuditsCount', v_gsa_audits,
    'xinstCrossInstAuditsCount', v_xinst_audits,
    'plcAdminIdents', v_plc_admin_idents,
    'xinstPlcIdents', v_xinst_plc_idents,
    'xinstPlcDataset', v_xinst_plc_dataset,
    'acadFacultyOpts', v_acad_faculty_opts,
    'xinstFacultyOpts', v_xinst_faculty_opts,
    'dualStudentOpps', v_dual_stu_opps,
    'qaStudentOpps', v_qa_stu_opps,
    'dualStudentDriveCards', v_dual_stu_cards,
    'qaStudentDriveCards', v_qa_stu_cards,
    'xinstDeletedLeadGroups', v_xinst_adm_del_groups,
    'admOrphanDocBlockedForTestAdmin', not v_adm_obj_acad_admin,
    'admOrphanDocBlockedForCounsellorB', not v_adm_obj_counsellor_b,
    'admOrphanDocBlockedForXinst', not v_adm_obj_xinst,
    'emailAttachmentMalformedUuidBlocked', not v_email_att_anon_uuid,
    'metSnapshotBlockedForXinst', not v_met_obj_xinst,
    'plcStorageOwnAllowed', v_plc_storage_own,
    'plcStorageBlockedForXinst', not v_plc_storage_xinst,
    'acadStorageOwnAllowed', v_acad_storage_own,
    'acadStorageBlockedForXinst', not v_acad_storage_xinst,
    'attendanceLockPreservedForAuthenticated', v_att_lock_blocked
  );
end;
$sc$;`;
