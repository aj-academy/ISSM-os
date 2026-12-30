import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

function readMigration(name: string): string {
  return readFileSync(path.resolve(process.cwd(), "supabase/migrations", name), "utf8");
}

/** Extract one `create or replace function public.<name>(...) ... $$;` block verbatim. */
function extractFunction(sql: string, name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  if (start < 0) throw new Error(`function ${name} not found`);
  const bodyOpen = sql.indexOf("$$", start);
  const bodyClose = sql.indexOf("$$;", bodyOpen + 2);
  return sql.slice(start, bodyClose + 3);
}

const DATA_CLASS_SQL = readMigration("20261116190000_data_class_same_scope_rls.sql");
const DATA_CLASS_PERF_SQL = readMigration("20261203120000_crm_activity_persistence_performance_p0.sql");
const OWNER_VISIBILITY_SQL = readMigration("20261118120000_identity_profile_owner_data_class_visibility.sql");
const HOUSES_SQL = readMigration("20261013130000_academic_houses_and_assignments.sql");
const ISOLATION_SQL = readMigration("20261228120000_faculty_assignment_data_class_isolation.sql");

const INST = "11111111-1111-4111-8111-111111111111";
const CAMPUS_ALU = "22222222-2222-4222-8222-222222222201";
const CAMPUS_MUST = "22222222-2222-4222-8222-222222222202";
const ROLE_FACULTY = "29999999-2999-4999-8999-299999999999";

const ADMIN_REAL = "33333333-3333-4333-8333-333333333301";
const ADMIN_TEST = "33333333-3333-4333-8333-333333333302";

const F_REAL_1 = "44444444-4444-4444-8444-444444444411";
const F_REAL_2 = "44444444-4444-4444-8444-444444444412";
const F_TEST_1 = "44444444-4444-4444-8444-444444444421";
const F_TEST_2 = "44444444-4444-4444-8444-444444444422";
const FP = (userId: string) => userId.replace(/^44444444/, "88888888");

const SEC_REAL = "55555555-5555-4555-8555-555555555501";
const SEC_TEST = "55555555-5555-4555-8555-555555555502";
const SEC_EMPTY = "55555555-5555-4555-8555-555555555503";
const SEC_MUST = "55555555-5555-4555-8555-555555555504";
const HOUSE_REAL = "55555555-5555-4555-8555-555555555511";
const HOUSE_TEST = "55555555-5555-4555-8555-555555555512";
const HOUSE_MUST = "55555555-5555-4555-8555-555555555513";

const CT_REAL = "66666666-6666-4666-8666-666666666601";
const CT_TEST = "66666666-6666-4666-8666-666666666602";
const CT_HISTORY = "66666666-6666-4666-8666-666666666603";
const MENTOR_REAL = "66666666-6666-4666-8666-666666666611";
const MENTOR_TEST = "66666666-6666-4666-8666-666666666612";
const FA_REAL = "66666666-6666-4666-8666-666666666621";
const FA_REAL_ENDED = "66666666-6666-4666-8666-666666666622";
const FA_TEST = "66666666-6666-4666-8666-666666666623";

const PROG = "77777777-7777-4777-8777-777777777701";
const BATCH = "77777777-7777-4777-8777-777777777702";
const SEM = "77777777-7777-4777-8777-777777777703";
const SUBJECT = "77777777-7777-4777-8777-777777777704";
const SUBJECT_2 = "77777777-7777-4777-8777-777777777705";

describe("TEST/REAL isolation for faculty assignment writes (PGlite runtime, 20261228120000)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema if not exists auth;

      create table public.test_session_ctx (actor_id uuid, allowed_campuses uuid[] not null default '{}');
      insert into public.test_session_ctx values (null, '{}');

      create or replace function auth.uid() returns uuid language sql stable as $$
        select actor_id from public.test_session_ctx limit 1;
      $$;
      create or replace function public.current_app_user_is_active() returns boolean language sql stable as $$
        select actor_id is not null from public.test_session_ctx limit 1;
      $$;
      create or replace function public.current_app_user_institution_id() returns uuid language sql stable as $$
        select '${INST}'::uuid;
      $$;
      create or replace function public.is_academic_admin() returns boolean language sql stable as $$
        select true;
      $$;
      create or replace function public.is_global_super_admin() returns boolean language sql stable as $$
        select false;
      $$;
      create or replace function public.assert_current_app_user_campus_access(p_campus uuid) returns void language plpgsql stable as $$
      begin
        if p_campus is null then raise exception 'CAMPUS_REQUIRED'; end if;
        if not exists (select 1 from public.test_session_ctx where p_campus = any(allowed_campuses)) then
          raise exception 'CAMPUS_FORBIDDEN';
        end if;
      end;
      $$;

      create table public.users (
        id uuid primary key,
        institution_id uuid not null,
        full_name text,
        status text not null default 'ACTIVE',
        data_class text not null default 'UNKNOWN'
      );
      create table public.faculty_profiles (
        id uuid primary key,
        institution_id uuid not null,
        user_id uuid not null references public.users(id),
        full_name text not null,
        status text not null default 'ACTIVE'
      );
      create table public.roles (id uuid primary key, code text not null);
      create table public.user_roles (
        user_id uuid not null, role_id uuid not null, status text not null default 'ACTIVE'
      );
      create table public.user_module_access (
        user_id uuid not null, institution_id uuid not null, module text not null, status text not null default 'ACTIVE'
      );
      create table public.user_campus_access (
        user_id uuid not null, campus_id uuid not null, institution_id uuid not null,
        status text not null default 'ACTIVE',
        effective_from timestamptz not null default now() - interval '1 day',
        effective_to timestamptz
      );
      create table public.sections (
        id uuid primary key, institution_id uuid not null, campus_id uuid, name text not null
      );
      create table public.academic_houses (
        id uuid primary key, institution_id uuid not null, campus_id uuid not null,
        name text not null, status text not null default 'ACTIVE'
      );
      create table public.section_class_teacher_assignments (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null,
        section_id uuid not null references public.sections(id),
        faculty_user_id uuid not null references public.users(id),
        status text not null default 'ACTIVE',
        effective_from timestamptz not null default now(),
        effective_to timestamptz,
        assigned_by uuid,
        updated_at timestamptz not null default now()
      );
      create table public.academic_house_mentor_assignments (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null,
        house_id uuid not null references public.academic_houses(id),
        faculty_user_id uuid not null references public.users(id),
        status text not null default 'ACTIVE',
        effective_from timestamptz not null default now(),
        effective_to timestamptz,
        assigned_by uuid,
        updated_at timestamptz not null default now()
      );
      create table public.faculty_assignments (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null,
        faculty_profile_id uuid not null references public.faculty_profiles(id),
        programme_id uuid not null,
        batch_id uuid not null,
        semester_id uuid not null,
        section_id uuid not null references public.sections(id),
        subject_id uuid not null,
        specialization_id uuid,
        status text not null default 'ACTIVE',
        effective_from date not null default current_date,
        effective_to date,
        change_reason text,
        ended_by uuid,
        constraint faculty_assignments_status_check check (status in ('ACTIVE', 'ENDED')),
        constraint faculty_assignments_dates_check check (effective_to is null or effective_to >= effective_from)
      );
      create table public.audit_logs (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null, actor_user_id uuid, actor_role text, action text not null,
        entity_type text not null, entity_id uuid, before_json jsonb, after_json jsonb, reason text,
        created_at timestamptz not null default clock_timestamp()
      );
      create table public.academic_attendance_sessions (
        id uuid primary key default gen_random_uuid(), section_id uuid not null, subject_id uuid
      );
      create table public.academic_assessment_marks (
        id uuid primary key default gen_random_uuid(), section_id uuid not null, marks numeric
      );
    `);

    // Production data-class helpers and the pre-existing assignment RPCs, verbatim.
    await db.exec(extractFunction(DATA_CLASS_PERF_SQL, "current_app_user_data_class"));
    await db.exec(extractFunction(DATA_CLASS_SQL, "identity_data_class_visible"));
    await db.exec(extractFunction(OWNER_VISIBILITY_SQL, "user_id_data_class_visible"));
    await db.exec(extractFunction(HOUSES_SQL, "assert_academics_faculty_on_campus"));
    await db.exec(extractFunction(HOUSES_SQL, "assign_academic_house_mentor"));
    await db.exec(extractFunction(HOUSES_SQL, "assign_section_class_teacher"));

    await db.exec(ISOLATION_SQL);

    await db.exec(`
      insert into public.roles values ('${ROLE_FACULTY}', 'FACULTY');
      insert into public.users (id, institution_id, full_name, data_class) values
        ('${ADMIN_REAL}', '${INST}', 'Real Admin', 'REAL'),
        ('${ADMIN_TEST}', '${INST}', 'Test Admin', 'TEST'),
        ('${F_REAL_1}', '${INST}', 'Dr. Real One', 'REAL'),
        ('${F_REAL_2}', '${INST}', 'Dr. Real Two', 'UNKNOWN'),
        ('${F_TEST_1}', '${INST}', 'Dr. Test One', 'TEST'),
        ('${F_TEST_2}', '${INST}', 'Dr. Test Two', 'TEST');
    `);
    for (const userId of [F_REAL_1, F_REAL_2, F_TEST_1, F_TEST_2]) {
      await db.query(
        `insert into public.faculty_profiles (id, institution_id, user_id, full_name)
         select $1, institution_id, id, full_name from public.users where id = $2`,
        [FP(userId), userId],
      );
      await db.query(`insert into public.user_roles (user_id, role_id) values ($1, $2)`, [
        userId,
        ROLE_FACULTY,
      ]);
      await db.query(
        `insert into public.user_campus_access (user_id, campus_id, institution_id) values ($1, $2, $3)`,
        [userId, CAMPUS_ALU, INST],
      );
    }
    await db.exec(`
      insert into public.sections values
        ('${SEC_REAL}', '${INST}', '${CAMPUS_ALU}', 'Real Section'),
        ('${SEC_TEST}', '${INST}', '${CAMPUS_ALU}', 'Test Section'),
        ('${SEC_EMPTY}', '${INST}', '${CAMPUS_ALU}', 'Empty Section'),
        ('${SEC_MUST}', '${INST}', '${CAMPUS_MUST}', 'MUST Section');
      insert into public.academic_houses values
        ('${HOUSE_REAL}', '${INST}', '${CAMPUS_ALU}', 'Agni', 'ACTIVE'),
        ('${HOUSE_TEST}', '${INST}', '${CAMPUS_ALU}', 'Vayu', 'ACTIVE'),
        ('${HOUSE_MUST}', '${INST}', '${CAMPUS_MUST}', 'Jal', 'ACTIVE');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  beforeEach(async () => {
    await db.exec(`
      update public.test_session_ctx set actor_id = null, allowed_campuses = '{}';
      truncate public.audit_logs, public.faculty_assignments,
        public.section_class_teacher_assignments, public.academic_house_mentor_assignments,
        public.academic_attendance_sessions, public.academic_assessment_marks;
      update public.users set status = 'ACTIVE';
      update public.faculty_profiles set status = 'ACTIVE';

      insert into public.section_class_teacher_assignments (id, institution_id, section_id, faculty_user_id, status, effective_from, effective_to) values
        ('${CT_REAL}', '${INST}', '${SEC_REAL}', '${F_REAL_1}', 'ACTIVE', now() - interval '30 days', null),
        ('${CT_TEST}', '${INST}', '${SEC_TEST}', '${F_TEST_1}', 'ACTIVE', now() - interval '30 days', null),
        ('${CT_HISTORY}', '${INST}', '${SEC_REAL}', '${F_REAL_2}', 'CLOSED', now() - interval '200 days', now() - interval '31 days');
      insert into public.academic_house_mentor_assignments (id, institution_id, house_id, faculty_user_id, status) values
        ('${MENTOR_REAL}', '${INST}', '${HOUSE_REAL}', '${F_REAL_1}', 'ACTIVE'),
        ('${MENTOR_TEST}', '${INST}', '${HOUSE_TEST}', '${F_TEST_1}', 'ACTIVE');
      insert into public.faculty_assignments (id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, status, effective_from, effective_to) values
        ('${FA_REAL}', '${INST}', '${FP(F_REAL_1)}', '${PROG}', '${BATCH}', '${SEM}', '${SEC_REAL}', '${SUBJECT}', 'ACTIVE', '2026-12-01', null),
        ('${FA_REAL_ENDED}', '${INST}', '${FP(F_REAL_2)}', '${PROG}', '${BATCH}', '${SEM}', '${SEC_REAL}', '${SUBJECT_2}', 'ENDED', '2026-06-01', '2026-11-30'),
        ('${FA_TEST}', '${INST}', '${FP(F_TEST_1)}', '${PROG}', '${BATCH}', '${SEM}', '${SEC_TEST}', '${SUBJECT}', 'ACTIVE', '2026-12-01', null);
      insert into public.academic_attendance_sessions (section_id, subject_id) values ('${SEC_REAL}', '${SUBJECT}'), ('${SEC_TEST}', '${SUBJECT}');
      insert into public.academic_assessment_marks (section_id, marks) values ('${SEC_REAL}', 42), ('${SEC_TEST}', 37);
    `);
  });

  async function actAs(actorId: string | null, campuses: string[] = [CAMPUS_ALU]) {
    await db.query(
      `update public.test_session_ctx set actor_id = $1, allowed_campuses = $2::uuid[]`,
      [actorId, campuses],
    );
  }

  async function snapshot() {
    const tables = [
      "section_class_teacher_assignments",
      "academic_house_mentor_assignments",
      "faculty_assignments",
      "faculty_profiles",
      "users",
      "audit_logs",
      "academic_attendance_sessions",
      "academic_assessment_marks",
    ];
    const out: Record<string, unknown> = {};
    for (const table of tables) {
      const res = await db.query(`select to_jsonb(t) as row from public.${table} t order by t.id`);
      out[table] = res.rows;
    }
    return JSON.stringify(out);
  }

  async function expectBlocked(sql: string, params: unknown[], pattern: RegExp) {
    const before = await snapshot();
    await expect(db.query(sql, params)).rejects.toThrow(pattern);
    expect(await snapshot()).toBe(before);
  }

  async function activeHolder(table: string, column: string, id: string) {
    const res = await db.query<{ faculty_user_id: string }>(
      `select faculty_user_id from public.${table} where ${column} = $1 and status = 'ACTIVE'`,
      [id],
    );
    return res.rows.map((r) => r.faculty_user_id);
  }

  const ASSIGN_CT = `select public.assign_section_class_teacher($1, $2, $3, 'Term handover') as id`;
  const ASSIGN_MENTOR = `select public.assign_academic_house_mentor($1, $2, $3, 'Rotation') as id`;

  it("1 & 7: TEST admin replaces a TEST class teacher and TEST mentor; history + audit preserved", async () => {
    await actAs(ADMIN_TEST);
    await db.query(ASSIGN_CT, [SEC_TEST, F_TEST_2, CAMPUS_ALU]);
    await db.query(ASSIGN_MENTOR, [HOUSE_TEST, F_TEST_2, CAMPUS_ALU]);

    expect(await activeHolder("section_class_teacher_assignments", "section_id", SEC_TEST)).toEqual([F_TEST_2]);
    expect(await activeHolder("academic_house_mentor_assignments", "house_id", HOUSE_TEST)).toEqual([F_TEST_2]);
    const closed = await db.query<{ status: string; effective_to: string | null }>(
      `select status, effective_to from public.section_class_teacher_assignments where id = $1`,
      [CT_TEST],
    );
    expect(closed.rows[0]).toMatchObject({ status: "CLOSED" });
    expect(closed.rows[0]!.effective_to).not.toBeNull();
    const audits = await db.query<{ action: string }>(`select action from public.audit_logs order by created_at`);
    expect(audits.rows.map((r) => r.action)).toEqual([
      "SECTION_CLASS_TEACHER_CLOSED",
      "SECTION_CLASS_TEACHER_ASSIGNED",
      "ACADEMIC_HOUSE_MENTOR_CLOSED",
      "ACADEMIC_HOUSE_MENTOR_ASSIGNED",
    ]);
  });

  it("2 & 7: REAL admin replaces a REAL class teacher and REAL mentor (REAL/UNKNOWN share the non-TEST family)", async () => {
    await actAs(ADMIN_REAL);
    await db.query(ASSIGN_CT, [SEC_REAL, F_REAL_2, CAMPUS_ALU]);
    await db.query(ASSIGN_MENTOR, [HOUSE_REAL, F_REAL_2, CAMPUS_ALU]);
    expect(await activeHolder("section_class_teacher_assignments", "section_id", SEC_REAL)).toEqual([F_REAL_2]);
    expect(await activeHolder("academic_house_mentor_assignments", "house_id", HOUSE_REAL)).toEqual([F_REAL_2]);
    const history = await db.query<{ status: string }>(
      `select status from public.section_class_teacher_assignments where id = $1`,
      [CT_HISTORY],
    );
    expect(history.rows[0]!.status).toBe("CLOSED");
  });

  it("3: TEST faculty can never replace a REAL class teacher or mentor; nothing changes", async () => {
    await actAs(ADMIN_TEST);
    await expectBlocked(ASSIGN_CT, [SEC_REAL, F_TEST_1, CAMPUS_ALU], /DATA_CLASS_FORBIDDEN/);
    await expectBlocked(ASSIGN_MENTOR, [HOUSE_REAL, F_TEST_1, CAMPUS_ALU], /DATA_CLASS_FORBIDDEN/);
    expect(await activeHolder("section_class_teacher_assignments", "section_id", SEC_REAL)).toEqual([F_REAL_1]);
    expect(await activeHolder("academic_house_mentor_assignments", "house_id", HOUSE_REAL)).toEqual([F_REAL_1]);
  });

  it("4: REAL faculty can never replace a TEST class teacher or mentor, and a REAL session cannot assign TEST faculty", async () => {
    await actAs(ADMIN_REAL);
    await expectBlocked(ASSIGN_CT, [SEC_TEST, F_REAL_1, CAMPUS_ALU], /DATA_CLASS_FORBIDDEN/);
    await expectBlocked(ASSIGN_MENTOR, [HOUSE_TEST, F_REAL_1, CAMPUS_ALU], /DATA_CLASS_FORBIDDEN/);
    await expectBlocked(ASSIGN_CT, [SEC_EMPTY, F_TEST_1, CAMPUS_ALU], /DATA_CLASS_FORBIDDEN/);
    expect(await activeHolder("section_class_teacher_assignments", "section_id", SEC_TEST)).toEqual([F_TEST_1]);
    expect(await activeHolder("academic_house_mentor_assignments", "house_id", HOUSE_TEST)).toEqual([F_TEST_1]);
  });

  it("3 & 4: cross-family replacement is rejected even if session visibility were widened (DATA_CLASS_MISMATCH)", async () => {
    await actAs(ADMIN_REAL);
    await db.exec(`
      create or replace function public.user_id_data_class_visible(target_user_id uuid) returns boolean
        language sql stable security definer set search_path = pg_catalog, public
        as $$ select target_user_id is not null $$;
    `);
    try {
      await expectBlocked(ASSIGN_CT, [SEC_TEST, F_REAL_1, CAMPUS_ALU], /DATA_CLASS_MISMATCH/);
      await expectBlocked(ASSIGN_MENTOR, [HOUSE_REAL, F_TEST_1, CAMPUS_ALU], /DATA_CLASS_MISMATCH/);
    } finally {
      await db.exec(extractFunction(OWNER_VISIBILITY_SQL, "user_id_data_class_visible"));
    }
  });

  it("5: unauthorized campus replacement is blocked before any write", async () => {
    await actAs(ADMIN_REAL, [CAMPUS_ALU]);
    await expectBlocked(ASSIGN_CT, [SEC_MUST, F_REAL_1, CAMPUS_MUST], /CAMPUS_FORBIDDEN/);
    await expectBlocked(ASSIGN_CT, [SEC_MUST, F_REAL_1, CAMPUS_ALU], /CAMPUS_MISMATCH/);
    await expectBlocked(ASSIGN_MENTOR, [HOUSE_MUST, F_REAL_1, CAMPUS_MUST], /CAMPUS_FORBIDDEN/);
    await expectBlocked(ASSIGN_MENTOR, [HOUSE_MUST, F_REAL_1, CAMPUS_ALU], /CAMPUS_MISMATCH/);
  });

  it("6 & 8: TEST session cannot create, edit, end, reactivate or re-point REAL subject assignments; rows unchanged", async () => {
    await actAs(ADMIN_TEST);
    await expectBlocked(
      `insert into public.faculty_assignments (institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [INST, FP(F_REAL_1), PROG, BATCH, SEM, SEC_EMPTY, SUBJECT],
      /DATA_CLASS_FORBIDDEN/,
    );
    await expectBlocked(
      `update public.faculty_assignments set effective_to = '2027-03-31', change_reason = 'Edit' where id = $1`,
      [FA_REAL],
      /DATA_CLASS_FORBIDDEN/,
    );
    await expectBlocked(
      `update public.faculty_assignments set status = 'ENDED', effective_to = '2026-12-20' where id = $1`,
      [FA_REAL],
      /DATA_CLASS_FORBIDDEN/,
    );
    await expectBlocked(
      `update public.faculty_assignments set status = 'ACTIVE', effective_to = null where id = $1`,
      [FA_REAL_ENDED],
      /DATA_CLASS_FORBIDDEN/,
    );
    await expectBlocked(
      `update public.faculty_assignments set section_id = $2, subject_id = $3, specialization_id = $4 where id = $1`,
      [FA_REAL, SEC_EMPTY, SUBJECT_2, PROG],
      /DATA_CLASS_FORBIDDEN/,
    );
    // Re-pointing a REAL row to TEST faculty: previous holder is invisible to the TEST session.
    await expectBlocked(
      `update public.faculty_assignments set faculty_profile_id = $2 where id = $1`,
      [FA_REAL, FP(F_TEST_1)],
      /DATA_CLASS_FORBIDDEN/,
    );
  });

  it("6 & 8: REAL session cannot touch TEST subject assignments or move a REAL row onto TEST faculty", async () => {
    await actAs(ADMIN_REAL);
    await expectBlocked(
      `insert into public.faculty_assignments (institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [INST, FP(F_TEST_2), PROG, BATCH, SEM, SEC_EMPTY, SUBJECT],
      /DATA_CLASS_FORBIDDEN/,
    );
    await expectBlocked(
      `update public.faculty_assignments set status = 'ENDED', effective_to = '2026-12-20' where id = $1`,
      [FA_TEST],
      /DATA_CLASS_FORBIDDEN/,
    );
    await expectBlocked(
      `update public.faculty_assignments set faculty_profile_id = $2 where id = $1`,
      [FA_REAL, FP(F_TEST_1)],
      /DATA_CLASS_FORBIDDEN/,
    );
  });

  it("7: authorized same-classification subject create / edit / end / reactivate / reassign succeed", async () => {
    await actAs(ADMIN_REAL);
    await db.query(
      `insert into public.faculty_assignments (institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [INST, FP(F_REAL_2), PROG, BATCH, SEM, SEC_EMPTY, SUBJECT],
    );
    await db.query(`update public.faculty_assignments set effective_to = '2027-03-31' where id = $1`, [FA_REAL]);
    await db.query(
      `update public.faculty_assignments set status = 'ENDED', effective_to = '2026-12-20', ended_by = $2 where id = $1`,
      [FA_REAL, ADMIN_REAL],
    );
    await db.query(
      `update public.faculty_assignments set status = 'ACTIVE', effective_to = null where id = $1`,
      [FA_REAL_ENDED],
    );
    await db.query(`update public.faculty_assignments set faculty_profile_id = $2 where id = $1`, [
      FA_REAL,
      FP(F_REAL_2),
    ]);

    await actAs(ADMIN_TEST);
    await db.query(
      `update public.faculty_assignments set status = 'ENDED', effective_to = '2026-12-20' where id = $1`,
      [FA_TEST],
    );
    await db.query(`update public.faculty_assignments set faculty_profile_id = $2 where id = $1`, [
      FA_TEST,
      FP(F_TEST_2),
    ]);

    const rows = await db.query<{ id: string; status: string; faculty_profile_id: string; effective_from: string }>(
      `select id, status, faculty_profile_id, effective_from::text from public.faculty_assignments where id = any($1::uuid[]) order by id`,
      [[FA_REAL, FA_REAL_ENDED, FA_TEST]],
    );
    expect(rows.rows).toEqual([
      { id: FA_REAL, status: "ENDED", faculty_profile_id: FP(F_REAL_2), effective_from: "2026-12-01" },
      { id: FA_REAL_ENDED, status: "ACTIVE", faculty_profile_id: FP(F_REAL_2), effective_from: "2026-06-01" },
      { id: FA_TEST, status: "ENDED", faculty_profile_id: FP(F_TEST_2), effective_from: "2026-12-01" },
    ]);
  });

  it("trusted backend sessions without auth.uid() (service role / migrations) are not classified by the trigger", async () => {
    await actAs(null);
    await db.query(
      `update public.faculty_assignments set change_reason = 'Maintenance note' where id = $1`,
      [FA_TEST],
    );
    const row = await db.query<{ change_reason: string }>(
      `select change_reason from public.faculty_assignments where id = $1`,
      [FA_TEST],
    );
    expect(row.rows[0]!.change_reason).toBe("Maintenance note");
  });

  it("9 & 10: historical records, faculty profiles and login status remain unchanged across blocked and allowed operations", async () => {
    const counts = async () =>
      (
        await db.query<{ att: number; marks: number; closed_ct: number; profiles: string; logins: string }>(`
          select
            (select count(*)::int from public.academic_attendance_sessions) as att,
            (select count(*)::int from public.academic_assessment_marks) as marks,
            (select count(*)::int from public.section_class_teacher_assignments where id = '${CT_HISTORY}' and status = 'CLOSED') as closed_ct,
            (select string_agg(status, ',' order by id) from public.faculty_profiles) as profiles,
            (select string_agg(status, ',' order by id) from public.users) as logins
        `)
      ).rows[0]!;
    const before = await counts();

    await actAs(ADMIN_TEST);
    await db.query(ASSIGN_CT, [SEC_TEST, F_TEST_2, CAMPUS_ALU]).catch(() => undefined);
    await db.query(ASSIGN_CT, [SEC_REAL, F_TEST_2, CAMPUS_ALU]).catch(() => undefined);
    await actAs(ADMIN_REAL);
    await db.query(ASSIGN_MENTOR, [HOUSE_REAL, F_REAL_2, CAMPUS_ALU]).catch(() => undefined);
    await db.query(ASSIGN_MENTOR, [HOUSE_TEST, F_REAL_2, CAMPUS_ALU]).catch(() => undefined);
    await db
      .query(`update public.faculty_assignments set status = 'ENDED', effective_to = '2026-12-20' where id = $1`, [FA_REAL])
      .catch(() => undefined);

    const after = await counts();
    expect(after).toEqual(before);
    expect(after.profiles.split(",").every((s) => s === "ACTIVE")).toBe(true);
    expect(after.logins.split(",").every((s) => s === "ACTIVE")).toBe(true);
  });

  it("keeps the RPC signatures, grants, and an internal-only helper", () => {
    for (const fn of ["assign_section_class_teacher", "assign_academic_house_mentor"]) {
      expect(ISOLATION_SQL).toContain(`create or replace function public.${fn}(`);
      expect(ISOLATION_SQL).toContain(`grant execute on function public.${fn}(uuid, uuid, uuid, text) to authenticated;`);
      expect(ISOLATION_SQL).toContain(`revoke all on function public.${fn}(uuid, uuid, uuid, text) from public, anon;`);
    }
    expect(ISOLATION_SQL).toMatch(
      /revoke all on function public\.assert_academic_assignment_data_class\(uuid, uuid\)\s+from public, anon, authenticated;/,
    );
    expect(ISOLATION_SQL).toMatch(
      /revoke all on function public\.enforce_faculty_assignment_data_class\(\)\s+from public, anon, authenticated;/,
    );
    expect(ISOLATION_SQL).not.toMatch(/\b(delete from|drop table|truncate)\b/i);
    expect(ISOLATION_SQL).not.toMatch(/update\s+public\.(faculty_profiles|users)\b/i);
  });
});
