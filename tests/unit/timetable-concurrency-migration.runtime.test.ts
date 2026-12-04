import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261204120000_timetable_concurrency_and_scope_hardening.sql",
);
const MIGRATION_SQL = readFileSync(MIGRATION_PATH, "utf8");

const INST_ID = "11111111-1111-4111-8111-111111111111";
const USER_ADMIN = "22222222-2222-4222-8222-222222222222";
const REAL_SCOPE = "33333333-3333-4333-8333-333333333333";
const TEST_SCOPE = "44444444-4444-4444-8444-444444444444";

const PROG_ID = "55555555-5555-4555-8555-555555555551";
const BATCH_ID = "55555555-5555-4555-8555-555555555552";
const SEM_ID = "55555555-5555-4555-8555-555555555553";
const SUB_ID = "55555555-5555-4555-8555-555555555554";

const SEC_A = "66666666-6666-4666-8666-666666666601";
const SEC_B = "66666666-6666-4666-8666-666666666602";
const SEC_C = "66666666-6666-4666-8666-666666666603";

const FAC_1 = "77777777-7777-4777-8777-777777777701";
const FAC_2 = "77777777-7777-4777-8777-777777777702";
const FAC_3 = "77777777-7777-4777-8777-777777777703";

const ASGN_SEC_A_FAC_1 = "88888888-8888-4888-8888-888888888801";
const ASGN_SEC_B_FAC_2 = "88888888-8888-4888-8888-888888888802";
const ASGN_SEC_C_FAC_3 = "88888888-8888-4888-8888-888888888803";
const ASGN_TEST_SEC_A_FAC_1 = "88888888-8888-4888-8888-888888888804";

const BOOTSTRAP_SQL = `
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'postgres') then
    create role postgres superuser;
  end if;
end $$;

create schema if not exists auth;

create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.test_uid', true), '')::uuid;
$$;

create table public.data_scopes (
  id uuid primary key,
  institution_id uuid not null,
  kind text not null
);

create table public.faculty_assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  faculty_profile_id uuid not null,
  subject_id uuid not null,
  programme_id uuid not null,
  batch_id uuid not null,
  semester_id uuid not null,
  section_id uuid not null,
  status text not null default 'ACTIVE',
  effective_from date not null default '2026-11-01',
  effective_to date,
  scope_id uuid
);

create table public.timetable_entries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  faculty_assignment_id uuid not null references public.faculty_assignments (id) on delete restrict,
  schedule_type text not null,
  day_of_week smallint,
  specific_date date,
  effective_from date,
  effective_to date,
  start_time time not null,
  end_time time not null,
  room text,
  notes text,
  status text not null default 'DRAFT',
  version integer not null default 1,
  scope_id uuid,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.timetable_exceptions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null,
  timetable_entry_id uuid not null references public.timetable_entries (id) on delete restrict,
  exception_date date not null,
  type text not null,
  new_start_time time,
  new_end_time time,
  new_room text,
  reason text,
  version integer not null default 1,
  scope_id uuid,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (timetable_entry_id, exception_date)
);

create table public.timetable_test_audit (
  id bigserial primary key,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  summary text
);

create or replace function public.timetable_times_overlap(
  a_start time,
  a_end time,
  b_start time,
  b_end time
)
returns boolean
language sql
immutable
as $$
  select a_start < b_end and b_start < a_end;
$$;

create or replace function public.current_app_user_institution_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.test_institution_id', true), '')::uuid;
$$;

create or replace function public.current_app_user_is_active()
returns boolean
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.test_active', true), ''), 'true')::boolean;
$$;

create or replace function public.current_app_user_default_scope_id()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('app.test_scope_id', true), '')::uuid;
$$;

create or replace function public.operational_scope_visible(target_scope uuid)
returns boolean
language sql
stable
as $$
  select case
    when nullif(current_setting('app.test_scope_id', true), '') is null then target_scope is null or exists (
      select 1 from public.data_scopes ds where ds.id = target_scope and ds.kind = 'REAL'
    )
    when exists (
      select 1 from public.data_scopes ds
      where ds.id = nullif(current_setting('app.test_scope_id', true), '')::uuid
        and ds.kind = 'TEST'
    ) then target_scope = nullif(current_setting('app.test_scope_id', true), '')::uuid
    else target_scope is null or exists (
      select 1 from public.data_scopes ds where ds.id = target_scope and ds.kind = 'REAL'
    )
  end;
$$;

create or replace function public.academic_enrolment_section_campus_visible(p_section_id uuid)
returns boolean
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.test_campus_visible', true), ''), 'true')::boolean;
$$;

create or replace function public.coordinator_has_scope(
  p_programme_id uuid,
  p_batch_id uuid,
  p_semester_id uuid,
  p_section_id uuid
)
returns boolean
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.test_coord_scope', true), ''), 'true')::boolean;
$$;

create or replace function public.is_academic_admin()
returns boolean
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.test_is_admin', true), ''), 'true')::boolean;
$$;

create or replace function public.is_faculty_coordinator()
returns boolean
language sql
stable
as $$
  select coalesce(nullif(current_setting('app.test_is_coord', true), ''), 'false')::boolean;
$$;

create or replace function public.timetable_write_required_audit(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_before jsonb,
  p_after jsonb,
  p_summary text
)
returns void
language plpgsql
as $$
begin
  insert into public.timetable_test_audit (action, entity_type, entity_id, summary)
  values (p_action, p_entity_type, p_entity_id, p_summary);
end;
$$;

-- Stub dependent notification RPCs so post-rollback dependency/privilege check verifies real catalog state.
create or replace function public.publish_timetable_with_notifications(uuid, integer)
returns jsonb language sql as $$ select '{}'::jsonb; $$;
grant execute on function public.publish_timetable_with_notifications(uuid, integer) to authenticated;

create or replace function public.update_published_timetable_with_notifications(
  uuid, integer, uuid, text, smallint, date, date, date, time, time, text, text
)
returns jsonb language sql as $$ select '{}'::jsonb; $$;
grant execute on function public.update_published_timetable_with_notifications(
  uuid, integer, uuid, text, smallint, date, date, date, time, time, text, text
) to authenticated;

create or replace function public.reschedule_timetable_occurrence_with_notifications(
  uuid, date, time, time, text, text, integer
)
returns jsonb language sql as $$ select '{}'::jsonb; $$;
grant execute on function public.reschedule_timetable_occurrence_with_notifications(
  uuid, date, time, time, text, text, integer
) to authenticated;
`;

function extractRollbackSql(sql: string) {
  const marker = "-- begin;";
  const start = sql.indexOf(marker);
  if (start < 0) {
    throw new Error("Rollback block marker '-- begin;' not found");
  }
  return sql
    .slice(start)
    .split(/\r?\n/)
    .map((line) => (line.startsWith("-- ") ? line.slice(3) : line === "--" ? "" : line))
    .join("\n");
}

async function expectSqlError(promise: Promise<unknown>, code: string, messageSubstring?: string) {
  let caught: { code?: string; message?: string } | null = null;
  try {
    await promise;
  } catch (err) {
    caught = err as { code?: string; message?: string };
  }
  expect(caught).not.toBeNull();
  expect(caught?.code).toBe(code);
  if (messageSubstring) {
    expect(caught?.message).toContain(messageSubstring);
  }
}

describe("Timetable concurrency migration runtime SQL execution (PostgreSQL / PGlite)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(BOOTSTRAP_SQL);
    await db.exec(MIGRATION_SQL);
    // Verify idempotency: applying the migration SQL a second time succeeds cleanly.
    await db.exec(MIGRATION_SQL);
  });

  afterAll(async () => {
    await db.close();
  });

  beforeEach(async () => {
    await db.exec(`
      truncate table public.timetable_test_audit, public.timetable_exceptions, public.timetable_entries, public.faculty_assignments, public.data_scopes restart identity cascade;
      select set_config('app.test_uid', '${USER_ADMIN}', false);
      select set_config('app.test_institution_id', '${INST_ID}', false);
      select set_config('app.test_active', 'true', false);
      select set_config('app.test_scope_id', '${REAL_SCOPE}', false);
      select set_config('app.test_is_admin', 'true', false);
      select set_config('app.test_is_coord', 'false', false);
      select set_config('app.test_campus_visible', 'true', false);
      select set_config('app.test_coord_scope', 'true', false);

      insert into public.data_scopes (id, institution_id, kind) values
        ('${REAL_SCOPE}', '${INST_ID}', 'REAL'),
        ('${TEST_SCOPE}', '${INST_ID}', 'TEST');

      insert into public.faculty_assignments (id, institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, status, scope_id) values
        ('${ASGN_SEC_A_FAC_1}', '${INST_ID}', '${FAC_1}', '${SUB_ID}', '${PROG_ID}', '${BATCH_ID}', '${SEM_ID}', '${SEC_A}', 'ACTIVE', '${REAL_SCOPE}'),
        ('${ASGN_SEC_B_FAC_2}', '${INST_ID}', '${FAC_2}', '${SUB_ID}', '${PROG_ID}', '${BATCH_ID}', '${SEM_ID}', '${SEC_B}', 'ACTIVE', '${REAL_SCOPE}'),
        ('${ASGN_SEC_C_FAC_3}', '${INST_ID}', '${FAC_3}', '${SUB_ID}', '${PROG_ID}', '${BATCH_ID}', '${SEM_ID}', '${SEC_C}', 'ACTIVE', '${REAL_SCOPE}'),
        ('${ASGN_TEST_SEC_A_FAC_1}', '${INST_ID}', '${FAC_1}', '${SUB_ID}', '${PROG_ID}', '${BATCH_ID}', '${SEM_ID}', '${SEC_A}', 'ACTIVE', '${TEST_SCOPE}');
    `);
  });

  it("executes timetable_acquire_conflict_locks with normalized distinct room keys and acquires section, faculty, and room advisory locks", async () => {
    await db.exec(`
      begin;
      select public.timetable_acquire_conflict_locks(
        '${INST_ID}'::uuid,
        array['${SEC_B}'::uuid, '${SEC_A}'::uuid, '${SEC_A}'::uuid, null::uuid],
        array['${FAC_2}'::uuid, '${FAC_1}'::uuid, null::uuid],
        array['  Room 202 ', 'room 101', 'ROOM 101', '   ', null::text]
      );
    `);
    const res = await db.query<{ lock_count: number }>(`
      select count(*)::int as lock_count
      from pg_locks
      where locktype = 'advisory'
        and pid = pg_backend_pid();
    `);
    await db.exec("commit;");
    // 2 distinct sections + 2 distinct faculty + 2 distinct normalized rooms ("room 101", "room 202") = 6 advisory locks
    expect(res.rows[0]?.lock_count).toBe(6);
  });

  it("enforces PUBLISHED room collisions, PUBLISHED-protection for DRAFTs, multi-row statement atomicity, back-to-back allowance, and REAL/TEST isolation", async () => {
    await db.exec(`
      insert into public.timetable_entries (
        id, institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, room, status, scope_id
      ) values (
        '99999999-9999-4999-8999-999999999901',
        '${INST_ID}', '${ASGN_SEC_A_FAC_1}', 'WEEKLY', 1, '2026-12-01', '09:00', '09:45', ' Room 101 ', 'PUBLISHED', '${REAL_SCOPE}'
      );
    `);

    // Another section & faculty trying to publish into the same normalized room ("room 101") fails with 23P01.
    await expectSqlError(
      db.exec(`
        insert into public.timetable_entries (
          institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, room, status, scope_id
        ) values (
          '${INST_ID}', '${ASGN_SEC_B_FAC_2}', 'WEEKLY', 1, '2026-12-01', '09:15', '10:00', 'room 101', 'PUBLISHED', '${REAL_SCOPE}'
        );
      `),
      "23P01",
      "TIMETABLE_SLOT_CONFLICT",
    );

    // DRAFT overlapping PUBLISHED on same section fails with TIMETABLE_PUBLISHED_PROTECTED.
    await expectSqlError(
      db.exec(`
        insert into public.timetable_entries (
          institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, scope_id
        ) values (
          '${INST_ID}', '${ASGN_SEC_A_FAC_1}', 'WEEKLY', 1, '2026-12-01', '09:00', '09:45', 'DRAFT', '${REAL_SCOPE}'
        );
      `),
      "23P01",
      "TIMETABLE_PUBLISHED_PROTECTED",
    );

    // Back-to-back non-overlapping period succeeds; TEST actor inserting TEST scope row in same slot succeeds (isolated from REAL).
    await db.exec(`
      insert into public.timetable_entries (
        institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, room, status, scope_id
      ) values
        ('${INST_ID}', '${ASGN_SEC_A_FAC_1}', 'WEEKLY', 1, '2026-12-01', '09:45', '10:30', 'room 101', 'PUBLISHED', '${REAL_SCOPE}');

      select set_config('app.test_scope_id', '${TEST_SCOPE}', false);
      insert into public.timetable_entries (
        institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, room, status, scope_id
      ) values
        ('${INST_ID}', '${ASGN_TEST_SEC_A_FAC_1}', 'WEEKLY', 1, '2026-12-01', '09:00', '09:45', 'room 101', 'PUBLISHED', '${TEST_SCOPE}');
      select set_config('app.test_scope_id', '${REAL_SCOPE}', false);
    `);

    // Multi-row INSERT containing an intra-statement overlap rolls back the entire statement.
    await expectSqlError(
      db.exec(`
        insert into public.timetable_entries (
          institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, scope_id
        ) values
          ('${INST_ID}', '${ASGN_SEC_B_FAC_2}', 'WEEKLY', 2, '2026-12-01', '10:00', '10:45', 'DRAFT', '${REAL_SCOPE}'),
          ('${INST_ID}', '${ASGN_SEC_B_FAC_2}', 'WEEKLY', 2, '2026-12-01', '10:15', '11:00', 'DRAFT', '${REAL_SCOPE}');
      `),
      "23P01",
      "TIMETABLE_SLOT_CONFLICT",
    );

    const remaining = await db.query<{ cnt: number }>(
      `select count(*)::int as cnt from public.timetable_entries where day_of_week = 2;`,
    );
    expect(remaining.rows[0]?.cnt).toBe(0);

    // Incompatible REAL entry with TEST assignment fails with TIMETABLE_FORBIDDEN (42501).
    await expectSqlError(
      db.exec(`
        insert into public.timetable_entries (
          institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, scope_id
        ) values (
          '${INST_ID}', '${ASGN_TEST_SEC_A_FAC_1}', 'WEEKLY', 3, '2026-12-01', '11:00', '11:45', 'DRAFT', '${REAL_SCOPE}'
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );
  });

  it("enforces symmetric conflict detection for RESCHEDULED exceptions on both DRAFT and PUBLISHED entries (including effective room fallback via nullif)", async () => {
    const draftId = "99999999-9999-4999-8999-999999999911";
    const pubIdA = "99999999-9999-4999-8999-999999999912";
    const pubIdB = "99999999-9999-4999-8999-999999999913";

    await db.exec(`
      insert into public.timetable_entries (
        id, institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, room, status, scope_id
      ) values
        ('${draftId}', '${INST_ID}', '${ASGN_SEC_A_FAC_1}', 'WEEKLY', 1, '2026-12-01', '08:00', '08:45', null, 'DRAFT', '${REAL_SCOPE}'),
        ('${pubIdA}', '${INST_ID}', '${ASGN_SEC_B_FAC_2}', 'WEEKLY', 1, '2026-12-01', '09:00', '09:45', 'Room 303', 'PUBLISHED', '${REAL_SCOPE}'),
        ('${pubIdB}', '${INST_ID}', '${ASGN_SEC_C_FAC_3}', 'WEEKLY', 1, '2026-12-01', '10:00', '10:45', '   ', 'PUBLISHED', '${REAL_SCOPE}');
    `);

    // Reschedule the DRAFT entry's Monday 2026-12-07 occurrence to 14:00-14:45.
    await db.exec(`
      insert into public.timetable_exceptions (
        institution_id, timetable_entry_id, exception_date, type, new_start_time, new_end_time, scope_id
      ) values (
        '${INST_ID}', '${draftId}', '2026-12-07', 'RESCHEDULED', '14:00', '14:45', '${REAL_SCOPE}'
      );
    `);

    // Entry insert guard sees the RESCHEDULED exception on the DRAFT parent entry!
    await expectSqlError(
      db.exec(`
        insert into public.timetable_entries (
          institution_id, faculty_assignment_id, schedule_type, specific_date, effective_from, start_time, end_time, status, scope_id
        ) values (
          '${INST_ID}', '${ASGN_SEC_A_FAC_1}', 'ONE_OFF', '2026-12-07', '2026-12-07', '14:15', '15:00', 'DRAFT', '${REAL_SCOPE}'
        );
      `),
      "23P01",
      "TIMETABLE_SLOT_CONFLICT",
    );

    // Exception insert guard evaluates nullif(btrim(new_room), '') -> parent room fallback & room collision!
    // Reschedule pubIdA with whitespace-only new_room='' into a time overlapping a new PUBLISHED entry in Room 303.
    await db.exec(`
      insert into public.timetable_entries (
        institution_id, faculty_assignment_id, schedule_type, specific_date, effective_from, start_time, end_time, room, status, scope_id
      ) values (
        '${INST_ID}', '${ASGN_SEC_C_FAC_3}', 'ONE_OFF', '2026-12-10', '2026-12-10', '16:00', '16:45', 'room 303', 'PUBLISHED', '${REAL_SCOPE}'
      );
    `);

    await expectSqlError(
      db.exec(`
        insert into public.timetable_exceptions (
          institution_id, timetable_entry_id, exception_date, type, new_start_time, new_end_time, new_room, scope_id
        ) values (
          '${INST_ID}', '${pubIdA}', '2026-12-10', 'RESCHEDULED', '16:00', '16:45', '   ', '${REAL_SCOPE}'
        );
      `),
      "23P01",
      "TIMETABLE_SLOT_CONFLICT",
    );

    // Updating pubIdB into an overlapping time with pubIdA in the same normalized room ("room 303") is caught too.
    await expectSqlError(
      db.exec(`
        update public.timetable_entries
        set start_time = '09:15', end_time = '10:00', room = 'room 303'
        where id = '${pubIdB}';
      `),
      "23P01",
      "TIMETABLE_SLOT_CONFLICT",
    );
  });

  it("prevents faculty_assignments remapping races from introducing DRAFT, PUBLISHED, or RESCHEDULED conflicts", async () => {
    await db.exec(`
      insert into public.timetable_entries (
        id, institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, scope_id
      ) values
        ('99999999-9999-4999-8999-999999999921', '${INST_ID}', '${ASGN_SEC_A_FAC_1}', 'WEEKLY', 4, '2026-12-01', '11:00', '11:45', 'DRAFT', '${REAL_SCOPE}'),
        ('99999999-9999-4999-8999-999999999922', '${INST_ID}', '${ASGN_SEC_B_FAC_2}', 'WEEKLY', 4, '2026-12-01', '15:00', '15:45', 'DRAFT', '${REAL_SCOPE}');

      insert into public.timetable_exceptions (
        institution_id, timetable_entry_id, exception_date, type, new_start_time, new_end_time, scope_id
      ) values (
        '${INST_ID}', '99999999-9999-4999-8999-999999999922', '2026-12-10', 'RESCHEDULED', '11:00', '11:45', '${REAL_SCOPE}'
      );
    `);

    // Remapping ASGN_SEC_A_FAC_1 onto FAC_2 collides with FAC_2's RESCHEDULED DRAFT exception on 2026-12-10 11:00-11:45!
    await expectSqlError(
      db.exec(`
        update public.faculty_assignments
        set faculty_profile_id = '${FAC_2}'
        where id = '${ASGN_SEC_A_FAC_1}';
      `),
      "23P01",
      "TIMETABLE_SLOT_CONFLICT",
    );

    // Remapping ASGN_SEC_A_FAC_1 onto FAC_3 (non-conflicting) succeeds!
    await db.exec(`
      update public.faculty_assignments
      set faculty_profile_id = '${FAC_3}'
      where id = '${ASGN_SEC_A_FAC_1}';
    `);
  });

  it("executes save_timetable_draft_batch atomically and rejects PUBLISHED, DRAFT, RESCHEDULED DRAFT, and intra-batch overlaps", async () => {
    await db.exec(`
      insert into public.timetable_entries (
        id, institution_id, faculty_assignment_id, schedule_type, day_of_week, effective_from, start_time, end_time, status, scope_id
      ) values
        ('99999999-9999-4999-8999-999999999931', '${INST_ID}', '${ASGN_SEC_B_FAC_2}', 'WEEKLY', 5, '2026-12-01', '09:00', '09:45', 'PUBLISHED', '${REAL_SCOPE}'),
        ('99999999-9999-4999-8999-999999999932', '${INST_ID}', '${ASGN_SEC_C_FAC_3}', 'WEEKLY', 5, '2026-12-01', '12:00', '12:45', 'DRAFT', '${REAL_SCOPE}');

      insert into public.timetable_exceptions (
        institution_id, timetable_entry_id, exception_date, type, new_start_time, new_end_time, scope_id
      ) values (
        '${INST_ID}', '99999999-9999-4999-8999-999999999932', '2026-12-11', 'RESCHEDULED', '15:00', '15:45', '${REAL_SCOPE}'
      );
    `);

    const saved = await db.query<{ result: { saved: number } }>(`
      select public.save_timetable_draft_batch(
        '${SEC_A}'::uuid,
        '[
          {"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"},
          {"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:45","endTime":"11:30"}
        ]'::jsonb
      ) as result;
    `);
    expect(saved.rows[0]?.result).toEqual({ saved: 2 });

    // Published conflict -> TIMETABLE_PUBLISHED_PROTECTED
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_B}'::uuid,
          '[{"facultyAssignmentId":"${ASGN_SEC_B_FAC_2}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"09:00","endTime":"09:45"}]'::jsonb
        );
      `),
      "23P01",
      "TIMETABLE_PUBLISHED_PROTECTED",
    );

    // Rescheduled DRAFT conflict -> TIMETABLE_SLOT_CONFLICT
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_C}'::uuid,
          '[{"facultyAssignmentId":"${ASGN_SEC_C_FAC_3}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"15:00","endTime":"15:45"}]'::jsonb
        );
      `),
      "23P01",
      "TIMETABLE_SLOT_CONFLICT",
    );
  });

  it("rejects unauthorized Faculty, Student, out-of-scope, missing, and cross-scope callers before assignment locking or validation", async () => {
    const endedTestAssignmentId = "88888888-8888-4888-8888-888888888899";
    const otherInstitutionId = "11111111-1111-4111-8111-111111111199";
    const otherInstAssignmentId = "88888888-8888-4888-8888-888888888898";
    const missingAssignmentId = "88888888-8888-4888-8888-888888888897";

    await db.exec(`
      insert into public.faculty_assignments (
        id, institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, status, scope_id
      ) values
        ('${endedTestAssignmentId}', '${INST_ID}', '${FAC_2}', '${SUB_ID}', '${PROG_ID}', '${BATCH_ID}', '${SEM_ID}', '${SEC_B}', 'ENDED', '${TEST_SCOPE}'),
        ('${otherInstAssignmentId}', '${otherInstitutionId}', '${FAC_2}', '${SUB_ID}', '${PROG_ID}', '${BATCH_ID}', '${SEM_ID}', '${SEC_A}', 'ACTIVE', null);
    `);

    // 1. Faculty role (neither admin nor coordinator) rejected BEFORE touching assignments or validating times.
    await db.exec(`
      select set_config('app.test_uid', '22222222-2222-4222-8222-222222222277', false);
      select set_config('app.test_is_admin', 'false', false);
      select set_config('app.test_is_coord', 'false', false);
    `);
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":99,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"09:00"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );

    // 2. Student role rejected with TIMETABLE_FORBIDDEN before assignment access/locking.
    await db.exec(`select set_config('app.test_uid', '22222222-2222-4222-8222-222222222288', false);`);
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );

    // 3. Cross-scope reference: REAL Admin referencing an ENDED wrong-section TEST assignment
    // gets TIMETABLE_FORBIDDEN (42501) rather than TIMETABLE_VALIDATION (no state/existence oracle).
    await db.exec(`
      select set_config('app.test_uid', '${USER_ADMIN}', false);
      select set_config('app.test_is_admin', 'true', false);
      select set_config('app.test_is_coord', 'false', false);
      select set_config('app.test_scope_id', '${REAL_SCOPE}', false);
    `);
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${endedTestAssignmentId}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );

    // 4. Reverse cross-scope: TEST Admin referencing a REAL assignment gets TIMETABLE_FORBIDDEN.
    await db.exec(`select set_config('app.test_scope_id', '${TEST_SCOPE}', false);`);
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );

    // 5. Missing and cross-institution assignment references both return consistent TIMETABLE_FORBIDDEN.
    await db.exec(`select set_config('app.test_scope_id', '${REAL_SCOPE}', false);`);
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${missingAssignmentId}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${otherInstAssignmentId}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );

    // 6. Out-of-campus Admin and out-of-scope Coordinator are rejected before assignment locking/validation.
    await db.exec(`select set_config('app.test_campus_visible', 'false', false);`);
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );

    await db.exec(`
      select set_config('app.test_campus_visible', 'true', false);
      select set_config('app.test_is_admin', 'false', false);
      select set_config('app.test_is_coord', 'true', false);
      select set_config('app.test_coord_scope', 'false', false);
    `);
    await expectSqlError(
      db.query(`
        select public.save_timetable_draft_batch(
          '${SEC_A}'::uuid,
          '[{"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
        );
      `),
      "42501",
      "TIMETABLE_FORBIDDEN",
    );

    // 7. In-scope Coordinator succeeds cleanly.
    await db.exec(`select set_config('app.test_coord_scope', 'true', false);`);
    const coordSaved = await db.query<{ result: { saved: number } }>(`
      select public.save_timetable_draft_batch(
        '${SEC_A}'::uuid,
        '[{"facultyAssignmentId":"${ASGN_SEC_A_FAC_1}","dayOfWeek":5,"effectiveFrom":"2026-12-04","startTime":"10:00","endTime":"10:45"}]'::jsonb
      ) as result;
    `);
    expect(coordSaved.rows[0]?.result).toEqual({ saved: 1 });
  });

  it("executes the complete self-contained rollback script cleanly and passes post-rollback privilege/dependency checks", async () => {
    const rollbackSql = extractRollbackSql(MIGRATION_SQL);
    await db.exec(rollbackSql);

    const check = await db.query<{
      publish_conflict_exists: boolean;
      batch_rpc_exists: boolean;
      entry_guard_trigger_count: number;
    }>(`
      select
        to_regprocedure('public.timetable_core_publish_conflict(uuid, uuid, text, smallint, date, date, date, time, time, text)') is not null as publish_conflict_exists,
        to_regprocedure('public.save_timetable_draft_batch(uuid, jsonb)') is not null as batch_rpc_exists,
        (
          select count(*)::int
          from pg_trigger
          where tgname like 'zz_%timetable%' or tgname = 'zz_faculty_assignments_timetable_conflict_guard'
        ) as entry_guard_trigger_count;
    `);

    expect(check.rows[0]).toEqual({
      publish_conflict_exists: true,
      batch_rpc_exists: false,
      entry_guard_trigger_count: 0,
    });
  });
});
