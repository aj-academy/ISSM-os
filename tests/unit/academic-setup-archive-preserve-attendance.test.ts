import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261221170000_academic_setup_preserve_attendance_on_archive.sql",
);
const MIGRATION_SQL = readFileSync(MIGRATION_PATH, "utf8");

const INST_ID = "11111111-1111-4111-8111-111111111111";
const CAMPUS_ALU = "22222222-2222-4222-8222-222222222201";
const CAMPUS_MUST = "22222222-2222-4222-8222-222222222202";

const ADMIN_ALU_ONLY = "33333333-3333-4333-8333-333333333301";
const ADMIN_DUAL = "33333333-3333-4333-8333-333333333302";
const ADMIN_TEST_ISOLATED = "33333333-3333-4333-8333-333333333303";

const PROG_TEST = "44444444-4444-4444-8444-444444444401";
const AY_2026 = "44444444-4444-4444-8444-444444444402";
const SEM_1 = "44444444-4444-4444-8444-444444444403";
const SUB_1 = "44444444-4444-4444-8444-444444444404";
const SPEC_1 = "44444444-4444-4444-8444-444444444405";

const BATCH_ALU = "55555555-5555-4555-8555-555555555501";
const SECTION_ALU = "55555555-5555-4555-8555-555555555502";
const BATCH_MUST = "55555555-5555-4555-8555-555555555503";
const SECTION_MUST = "55555555-5555-4555-8555-555555555504";

const ATT_1 = "66666666-6666-4666-8666-666666666601";
const ATT_2 = "66666666-6666-4666-8666-666666666602";

type ImpactResult = {
  entity: string;
  id: string;
  name: string;
  campusId: string;
  campusName: string;
  shared: boolean;
  canDelete: boolean;
  willArchive: Record<string, number>;
  preserved: { attendanceSessions: number };
  blockers: Record<string, number>;
};

describe("Academic Setup recoverable archival preserving historical attendance (PGlite runtime)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema if not exists auth;

      create table public.test_session_ctx (
        actor_id uuid,
        institution_id uuid,
        is_admin boolean default true,
        allowed_campuses uuid[] default '{}',
        visible_campuses uuid[] default '{}'
      );
      insert into public.test_session_ctx values (null, '${INST_ID}', true, '{}', '{}');

      create or replace function auth.uid() returns uuid language sql stable as $$
        select actor_id from public.test_session_ctx limit 1;
      $$;
      create or replace function public.current_app_user_is_active() returns boolean language sql stable as $$
        select actor_id is not null from public.test_session_ctx limit 1;
      $$;
      create or replace function public.current_app_user_institution_id() returns uuid language sql stable as $$
        select institution_id from public.test_session_ctx limit 1;
      $$;
      create or replace function public.is_academic_admin() returns boolean language sql stable as $$
        select is_admin from public.test_session_ctx limit 1;
      $$;
      create or replace function public.current_app_user_has_campus_access(p_campus uuid) returns boolean language sql stable as $$
        select p_campus = any(allowed_campuses) from public.test_session_ctx limit 1;
      $$;
      create or replace function public.operational_row_campus_visible(p_campus uuid) returns boolean language sql stable as $$
        select p_campus = any(visible_campuses) from public.test_session_ctx limit 1;
      $$;

      create table public.institutions (id uuid primary key, name text not null);
      create table public.users (id uuid primary key, full_name text);
      create table public.campuses (
        id uuid primary key,
        institution_id uuid not null references public.institutions(id),
        code text not null,
        name text not null,
        status text not null default 'ACTIVE'
      );
      create table public.programmes (
        id uuid primary key, institution_id uuid not null, code text not null, name text not null,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.academic_years (
        id uuid primary key, institution_id uuid not null, code text not null, name text not null,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.batches (
        id uuid primary key, institution_id uuid not null, programme_id uuid not null,
        academic_year_id uuid, campus_id uuid not null, code text, name text not null,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.semesters (
        id uuid primary key, institution_id uuid not null, programme_id uuid not null,
        name text not null, sequence_no integer not null default 1,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.sections (
        id uuid primary key, institution_id uuid not null, batch_id uuid not null,
        semester_id uuid not null, campus_id uuid not null, code text, name text not null,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.subjects (
        id uuid primary key, institution_id uuid not null, programme_id uuid not null,
        semester_id uuid, code text not null, name text not null,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.specializations (
        id uuid primary key, institution_id uuid not null, programme_id uuid not null,
        code text not null, name text not null,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.academic_houses (
        id uuid primary key, institution_id uuid not null, campus_id uuid not null,
        code text not null, name text not null,
        status text not null default 'ACTIVE', deleted_at timestamptz, deleted_by uuid, deletion_reason text, updated_by uuid
      );
      create table public.academic_setup_campus_removals (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null,
        campus_id uuid not null,
        entity text not null,
        entity_id uuid not null,
        deleted_at timestamptz,
        deleted_by uuid,
        deletion_reason text,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        constraint academic_setup_campus_removals_unique unique (campus_id, entity, entity_id)
      );

      create table public.student_academic_enrolments (
        id uuid primary key default gen_random_uuid(),
        programme_id uuid, batch_id uuid, semester_id uuid, section_id uuid, specialization_id uuid
      );
      create table public.faculty_assignments (
        id uuid primary key default gen_random_uuid(),
        programme_id uuid, batch_id uuid, semester_id uuid, section_id uuid, subject_id uuid,
        status text not null default 'ACTIVE'
      );
      create table public.section_class_teacher_assignments (
        id uuid primary key default gen_random_uuid(),
        section_id uuid, status text not null default 'ACTIVE'
      );
      create table public.academic_assessments (
        id uuid primary key default gen_random_uuid(),
        programme_id uuid, batch_id uuid, semester_id uuid, section_id uuid, subject_id uuid
      );
      create table public.academic_assessment_marks (
        id uuid primary key default gen_random_uuid(),
        assessment_id uuid not null references public.academic_assessments(id)
      );
      create table public.academic_attendance_sessions (
        id uuid primary key default gen_random_uuid(),
        programme_id uuid not null, batch_id uuid not null, semester_id uuid not null,
        section_id uuid not null, subject_id uuid, attendance_date date not null default current_date
      );
      create table public.academic_teaching_materials (
        id uuid primary key default gen_random_uuid(),
        programme_id uuid, batch_id uuid, semester_id uuid, subject_id uuid
      );
      create table public.academic_teaching_material_targets (
        id uuid primary key default gen_random_uuid(),
        section_id uuid
      );
      create table public.timetable_entries (
        id uuid primary key default gen_random_uuid(),
        faculty_assignment_id uuid not null references public.faculty_assignments(id),
        status text not null default 'PUBLISHED'
      );
      create table public.admission_student_handovers (
        id uuid primary key default gen_random_uuid(),
        academic_batch_id uuid, academic_section_id uuid
      );
      create table public.student_house_assignments (
        id uuid primary key default gen_random_uuid(), house_id uuid
      );
      create table public.academic_house_mentor_assignments (
        id uuid primary key default gen_random_uuid(), house_id uuid, status text not null default 'ACTIVE'
      );

      create or replace function public.assert_academic_setup_target_campus(p_campus_id uuid)
      returns uuid language plpgsql stable as $$
      begin
        if p_campus_id is null then raise exception 'SETUP_DELETE_CAMPUS_REQUIRED'; end if;
        if not public.current_app_user_has_campus_access(p_campus_id) then
          raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
        end if;
        return p_campus_id;
      end;
      $$;

      create or replace function public.hide_academic_setup_master_for_campus(
        p_entity text, p_id uuid, p_campus_id uuid, p_reason text
      ) returns timestamptz language plpgsql as $$
      declare v_ts timestamptz;
      begin
        insert into public.academic_setup_campus_removals (
          institution_id, campus_id, entity, entity_id, deleted_at, deleted_by, deletion_reason, updated_at
        ) values (
          public.current_app_user_institution_id(), p_campus_id, p_entity, p_id, now(), auth.uid(), p_reason, now()
        )
        on conflict (campus_id, entity, entity_id) do update
          set deleted_at = now(), deleted_by = auth.uid(), deletion_reason = excluded.deletion_reason, updated_at = now()
        returning deleted_at into v_ts;
        return v_ts;
      end;
      $$;
    `);

    await db.exec(MIGRATION_SQL);

    await db.exec(`
      insert into public.institutions values ('${INST_ID}', 'ISSM');
      insert into public.campuses values
        ('${CAMPUS_ALU}', '${INST_ID}', 'ALU', 'Alagappa Campus', 'ACTIVE'),
        ('${CAMPUS_MUST}', '${INST_ID}', 'MUST', 'Malaysian Campus', 'ACTIVE');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  async function setActor(actorId: string, allowed: string[], visible: string[] = allowed, isAdmin = true) {
    await db.query(
      `update public.test_session_ctx set actor_id = $1, is_admin = $2, allowed_campuses = $3::uuid[], visible_campuses = $4::uuid[]`,
      [actorId, isAdmin, allowed, visible],
    );
  }

  beforeEach(async () => {
    await db.exec(`
      truncate
        public.academic_assessment_marks,
        public.academic_assessments,
        public.timetable_entries,
        public.faculty_assignments,
        public.section_class_teacher_assignments,
        public.student_academic_enrolments,
        public.academic_attendance_sessions,
        public.academic_teaching_materials,
        public.academic_teaching_material_targets,
        public.admission_student_handovers,
        public.academic_setup_campus_removals,
        public.sections,
        public.batches,
        public.subjects,
        public.specializations,
        public.semesters,
        public.academic_years,
        public.programmes
      cascade;

      insert into public.programmes (id, institution_id, code, name) values ('${PROG_TEST}', '${INST_ID}', '12345', 'TEST');
      insert into public.academic_years (id, institution_id, code, name) values ('${AY_2026}', '${INST_ID}', '2026-27', '2026-2027');
      insert into public.semesters (id, institution_id, programme_id, name, sequence_no) values ('${SEM_1}', '${INST_ID}', '${PROG_TEST}', 'Semester 1', 1);
      insert into public.subjects (id, institution_id, programme_id, semester_id, code, name) values ('${SUB_1}', '${INST_ID}', '${PROG_TEST}', '${SEM_1}', 'TST101', 'Test Subject');
      insert into public.specializations (id, institution_id, programme_id, code, name) values ('${SPEC_1}', '${INST_ID}', '${PROG_TEST}', 'SP1', 'Test Spec');

      insert into public.batches (id, institution_id, programme_id, academic_year_id, campus_id, code, name) values
        ('${BATCH_ALU}', '${INST_ID}', '${PROG_TEST}', '${AY_2026}', '${CAMPUS_ALU}', 'ALU-TEST-26', 'ALU TEST Batch'),
        ('${BATCH_MUST}', '${INST_ID}', '${PROG_TEST}', '${AY_2026}', '${CAMPUS_MUST}', 'MUST-TEST-26', 'MUST TEST Batch');

      insert into public.sections (id, institution_id, batch_id, semester_id, campus_id, code, name) values
        ('${SECTION_ALU}', '${INST_ID}', '${BATCH_ALU}', '${SEM_1}', '${CAMPUS_ALU}', 'A', 'Section A'),
        ('${SECTION_MUST}', '${INST_ID}', '${BATCH_MUST}', '${SEM_1}', '${CAMPUS_MUST}', 'A', 'Section A');

      insert into public.academic_attendance_sessions (id, programme_id, batch_id, semester_id, section_id, subject_id, attendance_date) values
        ('${ATT_1}', '${PROG_TEST}', '${BATCH_ALU}', '${SEM_1}', '${SECTION_ALU}', '${SUB_1}', '2026-12-10'),
        ('${ATT_2}', '${PROG_TEST}', '${BATCH_ALU}', '${SEM_1}', '${SECTION_ALU}', '${SUB_1}', '2026-12-11');
    `);
  });

  it("Scenarios 1–6: previews, archives TEST in Alagappa preserving 2 historical attendance sessions, leaves Malaysian untouched, blocks new attendance while archived, and restores full setup", async () => {
    await setActor(ADMIN_ALU_ONLY, [CAMPUS_ALU]);

    // 1. Delete Impact Preview returns exact campus-scoped counts
    const previewRes = await db.query<{ preview: ImpactResult }>(
      `select public.preview_academic_setup_delete_impact('PROGRAMME', $1, $2) as preview`,
      [PROG_TEST, CAMPUS_ALU],
    );
    const preview = previewRes.rows[0]!.preview;
    expect(preview.canDelete).toBe(true);
    expect(preview.campusName).toBe("Alagappa Campus");
    expect(preview.willArchive.programmes).toBe(1);
    expect(preview.willArchive.batches).toBe(1);
    expect(preview.willArchive.sections).toBe(1);
    expect(preview.willArchive.semesters).toBe(1);
    expect(preview.willArchive.subjects).toBe(1);
    expect(preview.willArchive.specializations).toBe(1);
    expect(preview.preserved.attendanceSessions).toBe(2);

    // 2. Archive TEST programme in Alagappa
    const delRes = await db.query<{ res: { ok: boolean; preserved_attendance_sessions: number } }>(
      `select public.soft_delete_academic_setup_record('PROGRAMME', $1, $2, 'Handover cleanup') as res`,
      [PROG_TEST, CAMPUS_ALU],
    );
    expect(delRes.rows[0]!.res.ok).toBe(true);
    expect(delRes.rows[0]!.res.preserved_attendance_sessions).toBe(2);

    // 3. Historical attendance remains preserved & joinable for reports
    const attRows = await db.query<{ id: string; prog: string; batch: string; sec: string }>(
      `select a.id, p.name as prog, b.name as batch, s.name as sec
       from public.academic_attendance_sessions a
       join public.programmes p on p.id = a.programme_id
       join public.batches b on b.id = a.batch_id
       join public.sections s on s.id = a.section_id
       where s.campus_id = $1`,
      [CAMPUS_ALU],
    );
    expect(attRows.rows).toHaveLength(2);

    // 4. ALU batch & section archived; NEW attendance blocked on archived setup
    const aluBatch = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.batches where id = $1`, [BATCH_ALU]);
    const aluSec = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.sections where id = $1`, [SECTION_ALU]);
    expect(aluBatch.rows[0]!.deleted_at).not.toBeNull();
    expect(aluSec.rows[0]!.deleted_at).not.toBeNull();

    await expect(
      db.query(
        `insert into public.academic_attendance_sessions (programme_id, batch_id, semester_id, section_id, subject_id)
         values ($1, $2, $3, $4, $5)`,
        [PROG_TEST, BATCH_ALU, SEM_1, SECTION_ALU, SUB_1],
      ),
    ).rejects.toThrow(/ATTENDANCE_SETUP_ARCHIVED/);

    // 5. Malaysian Campus remains completely untouched
    const mustBatch = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.batches where id = $1`, [BATCH_MUST]);
    const mustSec = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.sections where id = $1`, [SECTION_MUST]);
    const mustHides = await db.query<{ cnt: string }>(`select count(*)::text as cnt from public.academic_setup_campus_removals where campus_id = $1 and deleted_at is not null`, [CAMPUS_MUST]);
    expect(mustBatch.rows[0]!.deleted_at).toBeNull();
    expect(mustSec.rows[0]!.deleted_at).toBeNull();
    expect(mustHides.rows[0]!.cnt).toBe("0");

    // 6. Restore TEST programme in Alagappa -> recovers programme AND related ALU setup
    const restoreRes = await db.query<{ res: { ok: boolean; restored_related: Record<string, number> } }>(
      `select public.restore_academic_setup_record('PROGRAMME', $1, $2) as res`,
      [PROG_TEST, CAMPUS_ALU],
    );
    expect(restoreRes.rows[0]!.res.ok).toBe(true);
    expect(restoreRes.rows[0]!.res.restored_related).toEqual({
      semesters: 1,
      subjects: 1,
      specializations: 1,
      batches: 1,
      sections: 1,
    });

    const aluBatchAfter = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.batches where id = $1`, [BATCH_ALU]);
    const aluSecAfter = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.sections where id = $1`, [SECTION_ALU]);
    expect(aluBatchAfter.rows[0]!.deleted_at).toBeNull();
    expect(aluSecAfter.rows[0]!.deleted_at).toBeNull();

    // Historical attendance still intact AND new attendance allowed again after restore
    const attAfter = await db.query<{ cnt: string }>(`select count(*)::text as cnt from public.academic_attendance_sessions where section_id = $1`, [SECTION_ALU]);
    expect(attAfter.rows[0]!.cnt).toBe("2");
    await expect(
      db.query(
        `insert into public.academic_attendance_sessions (programme_id, batch_id, semester_id, section_id, subject_id)
         values ($1, $2, $3, $4, $5)`,
        [PROG_TEST, BATCH_ALU, SEM_1, SECTION_ALU, SUB_1],
      ),
    ).resolves.toBeDefined();
  });

  it("Scenarios 7–9: enforces single-campus boundary, dual-campus explicit selection, and REAL/TEST isolation", async () => {
    // 7. Single-campus ALU Admin cannot preview or delete MUST
    await setActor(ADMIN_ALU_ONLY, [CAMPUS_ALU]);
    await expect(
      db.query(`select public.preview_academic_setup_delete_impact('PROGRAMME', $1, $2)`, [PROG_TEST, CAMPUS_MUST]),
    ).rejects.toThrow(/SETUP_DELETE_CAMPUS_FORBIDDEN/);
    await expect(
      db.query(`select public.soft_delete_academic_setup_record('PROGRAMME', $1, $2, null)`, [PROG_TEST, CAMPUS_MUST]),
    ).rejects.toThrow(/SETUP_DELETE_CAMPUS_FORBIDDEN/);

    // 8. Dual-campus Admin targeting ALU affects ONLY ALU and leaves MUST untouched
    await setActor(ADMIN_DUAL, [CAMPUS_ALU, CAMPUS_MUST]);
    await db.query(`select public.soft_delete_academic_setup_record('PROGRAMME', $1, $2, null)`, [PROG_TEST, CAMPUS_ALU]);
    const mustBatch = await db.query<{ deleted_at: string | null }>(`select deleted_at from public.batches where id = $1`, [BATCH_MUST]);
    expect(mustBatch.rows[0]!.deleted_at).toBeNull();

    // 9. TEST/REAL isolation: actor with campus membership but operational_row_campus_visible = false is blocked
    await setActor(ADMIN_TEST_ISOLATED, [CAMPUS_MUST], []);
    await expect(
      db.query(`select public.soft_delete_academic_setup_record('BATCH', $1, $2, null)`, [BATCH_MUST, CAMPUS_MUST]),
    ).rejects.toThrow(/SETUP_DELETE_CAMPUS_FORBIDDEN/);
  });

  it("Scenario 10: preserves enrolments, faculty assignments, assessments/marks, and timetable blockers", async () => {
    await setActor(ADMIN_ALU_ONLY, [CAMPUS_ALU]);

    // Insert assessment + 2 marks in ALU
    const aRes = await db.query<{ id: string }>(
      `insert into public.academic_assessments (programme_id, batch_id, semester_id, section_id, subject_id)
       values ($1, $2, $3, $4, $5) returning id`,
      [PROG_TEST, BATCH_ALU, SEM_1, SECTION_ALU, SUB_1],
    );
    await db.query(`insert into public.academic_assessment_marks (assessment_id) values ($1), ($1)`, [aRes.rows[0]!.id]);

    // Insert active faculty assignment + timetable entry + enrolment in ALU
    const fRes = await db.query<{ id: string }>(
      `insert into public.faculty_assignments (programme_id, batch_id, semester_id, section_id, subject_id, status)
       values ($1, $2, $3, $4, $5, 'ACTIVE') returning id`,
      [PROG_TEST, BATCH_ALU, SEM_1, SECTION_ALU, SUB_1],
    );
    await db.query(`insert into public.timetable_entries (faculty_assignment_id, status) values ($1, 'PUBLISHED')`, [fRes.rows[0]!.id]);
    await db.query(
      `insert into public.student_academic_enrolments (programme_id, batch_id, semester_id, section_id)
       values ($1, $2, $3, $4)`,
      [PROG_TEST, BATCH_ALU, SEM_1, SECTION_ALU],
    );

    const previewRes = await db.query<{ preview: ImpactResult }>(
      `select public.preview_academic_setup_delete_impact('PROGRAMME', $1, $2) as preview`,
      [PROG_TEST, CAMPUS_ALU],
    );
    const preview = previewRes.rows[0]!.preview;
    expect(preview.canDelete).toBe(false);
    expect(preview.blockers.studentEnrolments).toBe(1);
    expect(preview.blockers.facultyAssignments).toBe(1);
    expect(preview.blockers.assessments).toBe(1);
    expect(preview.blockers.assessmentMarks).toBe(2);
    expect(preview.blockers.timetableEntries).toBe(1);
    expect(preview.preserved.attendanceSessions).toBe(2);

    await expect(
      db.query(`select public.soft_delete_academic_setup_record('PROGRAMME', $1, $2, null)`, [PROG_TEST, CAMPUS_ALU]),
    ).rejects.toThrow(/SETUP_DELETE_HAS_ENROLMENTS/);
  });
});
