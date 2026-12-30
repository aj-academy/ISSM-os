import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const BASE_MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261221170000_academic_setup_preserve_attendance_on_archive.sql",
);
const NEW_MIGRATION_PATH = path.resolve(
  process.cwd(),
  "supabase/migrations/20261223120000_faculty_assignment_close_and_delete_preview_details.sql",
);
const BASE_MIGRATION_SQL = readFileSync(BASE_MIGRATION_PATH, "utf8");
const NEW_MIGRATION_SQL = readFileSync(NEW_MIGRATION_PATH, "utf8");

function readSource(relPath: string): string {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

const INST_ID = "11111111-1111-4111-8111-111111111111";
const CAMPUS_ALU = "22222222-2222-4222-8222-222222222201";
const CAMPUS_MUST = "22222222-2222-4222-8222-222222222202";

const ADMIN_ALU_ONLY = "33333333-3333-4333-8333-333333333301";
const ADMIN_TEST_ISOLATED = "33333333-3333-4333-8333-333333333303";

const FACULTY_USER_REAL = "33333333-3333-4333-8333-333333333310";
const FACULTY_PROFILE_REAL = "33333333-3333-4333-8333-333333333311";
const FACULTY_USER_TEST = "33333333-3333-4333-8333-333333333320";
const FACULTY_PROFILE_TEST = "33333333-3333-4333-8333-333333333321";

const PROG_TEST = "44444444-4444-4444-8444-444444444401";
const AY_2026 = "44444444-4444-4444-8444-444444444402";
const SEM_3 = "44444444-4444-4444-8444-444444444403";
const SUB_A = "44444444-4444-4444-8444-444444444404";
const SUB_B = "44444444-4444-4444-8444-444444444405";
const SPEC_1 = "44444444-4444-4444-8444-444444444406";

const BATCH_ALU = "55555555-5555-4555-8555-555555555501";
const SECTION_ALU = "55555555-5555-4555-8555-555555555502";
const BATCH_MUST = "55555555-5555-4555-8555-555555555503";
const SECTION_MUST = "55555555-5555-4555-8555-555555555504";
const HOUSE_ALU = "55555555-5555-4555-8555-555555555510";

const FA_1 = "66666666-6666-4666-8666-666666666601";
const FA_2 = "66666666-6666-4666-8666-666666666602";
const CT_ALU = "66666666-6666-4666-8666-666666666610";
const CT_MUST = "66666666-6666-4666-8666-666666666611";
const MENTOR_ALU = "66666666-6666-4666-8666-666666666620";

type PreviewPayload = {
  entity: string;
  id: string;
  name: string;
  campusName: string;
  canDelete: boolean;
  preserved: { attendanceSessions: number };
  blockers: Record<string, number>;
  blockerDetails: {
    facultyAssignments: Array<{
      id: string;
      facultyName: string;
      employeeId: string | null;
      programmeName: string;
      academicYearName: string | null;
      semesterName: string;
      sectionName: string;
      subjectName: string;
    }>;
    classTeacherAssignments: Array<{
      id: string;
      facultyName: string;
      semesterName: string;
      sectionName: string;
    }>;
    assessments: Array<{
      id: string;
      title: string;
      subjectName: string;
      marksCount: number;
    }>;
    timetableEntries: Array<{
      id: string;
      dayOrDate: string;
      startTime: string;
      endTime: string;
      facultyName: string;
      subjectName: string;
    }>;
    houseMentors: Array<{ id: string; facultyName: string }>;
  };
};

describe("Faculty assignment independence & Delete Impact Preview details (PGlite runtime)", () => {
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
        is_super_admin boolean default false,
        allowed_campuses uuid[] default '{}',
        visible_campuses uuid[] default '{}',
        visible_users uuid[] default '{}'
      );
      insert into public.test_session_ctx values (null, '${INST_ID}', true, false, '{}', '{}', '{}');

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
      create or replace function public.is_global_super_admin() returns boolean language sql stable as $$
        select is_super_admin from public.test_session_ctx limit 1;
      $$;
      create or replace function public.current_app_user_has_campus_access(p_campus uuid) returns boolean language sql stable as $$
        select p_campus = any(allowed_campuses) from public.test_session_ctx limit 1;
      $$;
      create or replace function public.assert_current_app_user_campus_access(p_campus uuid) returns void language plpgsql stable as $$
      begin
        if not public.current_app_user_has_campus_access(p_campus) then
          raise exception 'CAMPUS_FORBIDDEN';
        end if;
      end;
      $$;
      create or replace function public.assert_academic_setup_target_campus(p_campus_id uuid) returns uuid language plpgsql stable as $$
      begin
        if p_campus_id is null then raise exception 'SETUP_DELETE_CAMPUS_REQUIRED'; end if;
        if not public.current_app_user_has_campus_access(p_campus_id) then
          raise exception 'SETUP_DELETE_CAMPUS_FORBIDDEN';
        end if;
        return p_campus_id;
      end;
      $$;
      create or replace function public.operational_row_campus_visible(p_campus uuid) returns boolean language sql stable as $$
        select p_campus = any(visible_campuses) from public.test_session_ctx limit 1;
      $$;
      create or replace function public.user_id_data_class_visible(target_user_id uuid) returns boolean language sql stable as $$
        select target_user_id = any(visible_users) from public.test_session_ctx limit 1;
      $$;

      create table public.institutions (id uuid primary key, name text not null);
      create table public.users (id uuid primary key, full_name text, status text not null default 'ACTIVE');
      create table public.faculty_profiles (
        id uuid primary key,
        institution_id uuid not null,
        user_id uuid not null references public.users(id),
        employee_id text not null,
        full_name text not null,
        status text not null default 'ACTIVE'
      );
      create table public.student_profiles (
        id uuid primary key,
        institution_id uuid not null,
        register_number text not null,
        full_name text not null
      );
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
        institution_id uuid not null, campus_id uuid not null, entity text not null, entity_id uuid not null,
        deleted_at timestamptz, deleted_by uuid, deletion_reason text,
        created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
        constraint academic_setup_campus_removals_unique unique (campus_id, entity, entity_id)
      );
      create table public.audit_logs (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null, actor_user_id uuid, actor_role text, action text not null,
        entity_type text not null, entity_id uuid, before_json jsonb, after_json jsonb, reason text,
        created_at timestamptz not null default now()
      );
      create table public.faculty_assignments (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null,
        faculty_profile_id uuid not null references public.faculty_profiles(id),
        programme_id uuid not null,
        batch_id uuid not null,
        semester_id uuid not null,
        section_id uuid not null,
        subject_id uuid not null,
        status text not null default 'ACTIVE',
        effective_from date not null default current_date,
        effective_to date,
        change_reason text,
        ended_by uuid
      );
      create table public.section_class_teacher_assignments (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null,
        section_id uuid not null references public.sections(id),
        faculty_user_id uuid not null references public.users(id),
        effective_from timestamptz not null default now(),
        effective_to timestamptz,
        status text not null default 'ACTIVE',
        updated_at timestamptz not null default now()
      );
      create table public.academic_house_mentor_assignments (
        id uuid primary key default gen_random_uuid(),
        institution_id uuid not null,
        house_id uuid not null references public.academic_houses(id),
        faculty_user_id uuid not null references public.users(id),
        effective_from timestamptz not null default now(),
        effective_to timestamptz,
        status text not null default 'ACTIVE',
        updated_at timestamptz not null default now()
      );
      create table public.student_house_assignments (
        id uuid primary key default gen_random_uuid(),
        house_id uuid, student_profile_id uuid
      );
      create table public.student_academic_enrolments (
        id uuid primary key default gen_random_uuid(),
        student_profile_id uuid, programme_id uuid, batch_id uuid, semester_id uuid,
        section_id uuid, specialization_id uuid, status text not null default 'ACTIVE'
      );
      create table public.academic_assessments (
        id uuid primary key default gen_random_uuid(),
        programme_id uuid, batch_id uuid, semester_id uuid, section_id uuid, subject_id uuid,
        title text not null, status text not null default 'SCHEDULED', created_at timestamptz not null default now()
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
        programme_id uuid, batch_id uuid, semester_id uuid, subject_id uuid,
        title text not null default 'Notes', status text not null default 'PUBLISHED',
        created_at timestamptz not null default now()
      );
      create table public.academic_teaching_material_targets (
        id uuid primary key default gen_random_uuid(),
        material_id uuid, section_id uuid
      );
      create table public.timetable_entries (
        id uuid primary key default gen_random_uuid(),
        faculty_assignment_id uuid not null references public.faculty_assignments(id),
        day_of_week smallint, specific_date date,
        start_time time not null default '09:00', end_time time not null default '10:00',
        status text not null default 'PUBLISHED'
      );
      create table public.admission_student_handovers (
        id uuid primary key default gen_random_uuid(),
        academic_batch_id uuid, academic_section_id uuid
      );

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

    await db.exec(BASE_MIGRATION_SQL);
    await db.exec(NEW_MIGRATION_SQL);

    await db.exec(`
      insert into public.institutions values ('${INST_ID}', 'ISSM');
      insert into public.campuses values
        ('${CAMPUS_ALU}', '${INST_ID}', 'ALU', 'Alagappa Campus', 'ACTIVE'),
        ('${CAMPUS_MUST}', '${INST_ID}', 'MUST', 'Malaysian Campus', 'ACTIVE');
      insert into public.users values
        ('${ADMIN_ALU_ONLY}', 'ALU Admin', 'ACTIVE'),
        ('${FACULTY_USER_REAL}', 'Dr. Real Faculty', 'ACTIVE'),
        ('${FACULTY_USER_TEST}', 'Dr. Test Faculty', 'ACTIVE');
      insert into public.faculty_profiles values
        ('${FACULTY_PROFILE_REAL}', '${INST_ID}', '${FACULTY_USER_REAL}', 'EMP-101', 'Dr. Real Faculty', 'ACTIVE'),
        ('${FACULTY_PROFILE_TEST}', '${INST_ID}', '${FACULTY_USER_TEST}', 'EMP-901', 'Dr. Test Faculty', 'ACTIVE');
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  async function setActor(
    actorId: string,
    allowed: string[],
    visibleUsers: string[] = [FACULTY_USER_REAL, FACULTY_USER_TEST],
    visibleCampuses: string[] = allowed,
  ) {
    await db.query(
      `update public.test_session_ctx
       set actor_id = $1, allowed_campuses = $2::uuid[], visible_campuses = $3::uuid[], visible_users = $4::uuid[]`,
      [actorId, allowed, visibleCampuses, visibleUsers],
    );
  }

  beforeEach(async () => {
    await db.exec(`
      truncate
        public.audit_logs,
        public.academic_assessment_marks,
        public.academic_assessments,
        public.timetable_entries,
        public.faculty_assignments,
        public.section_class_teacher_assignments,
        public.academic_house_mentor_assignments,
        public.academic_attendance_sessions,
        public.academic_setup_campus_removals,
        public.academic_houses,
        public.sections,
        public.batches,
        public.subjects,
        public.specializations,
        public.semesters,
        public.academic_years,
        public.programmes
      cascade;

      update public.faculty_profiles set status = 'ACTIVE';
      update public.users set status = 'ACTIVE';

      insert into public.programmes (id, institution_id, code, name) values ('${PROG_TEST}', '${INST_ID}', '12345', 'MBA');
      insert into public.academic_years (id, institution_id, code, name) values ('${AY_2026}', '${INST_ID}', '2026-27', '2026-2027');
      insert into public.semesters (id, institution_id, programme_id, name, sequence_no) values ('${SEM_3}', '${INST_ID}', '${PROG_TEST}', 'Semester 3', 3);
      insert into public.subjects (id, institution_id, programme_id, semester_id, code, name) values
        ('${SUB_A}', '${INST_ID}', '${PROG_TEST}', '${SEM_3}', 'FIN301', 'Corporate Finance'),
        ('${SUB_B}', '${INST_ID}', '${PROG_TEST}', '${SEM_3}', 'MKT302', 'Brand Strategy');
      insert into public.specializations (id, institution_id, programme_id, code, name) values ('${SPEC_1}', '${INST_ID}', '${PROG_TEST}', 'FIN', 'Finance');

      insert into public.batches (id, institution_id, programme_id, academic_year_id, campus_id, code, name) values
        ('${BATCH_ALU}', '${INST_ID}', '${PROG_TEST}', '${AY_2026}', '${CAMPUS_ALU}', 'ALU-26', 'ALU 2026'),
        ('${BATCH_MUST}', '${INST_ID}', '${PROG_TEST}', '${AY_2026}', '${CAMPUS_MUST}', 'MUST-26', 'MUST 2026');

      insert into public.sections (id, institution_id, batch_id, semester_id, campus_id, code, name) values
        ('${SECTION_ALU}', '${INST_ID}', '${BATCH_ALU}', '${SEM_3}', '${CAMPUS_ALU}', 'A', 'Section A'),
        ('${SECTION_MUST}', '${INST_ID}', '${BATCH_MUST}', '${SEM_3}', '${CAMPUS_MUST}', 'A', 'Section A');

      insert into public.academic_houses (id, institution_id, campus_id, code, name) values
        ('${HOUSE_ALU}', '${INST_ID}', '${CAMPUS_ALU}', 'H1', 'Agni House');

      insert into public.faculty_assignments (id, institution_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id, subject_id, specialization_id, status) values
        ('${FA_1}', '${INST_ID}', '${FACULTY_PROFILE_REAL}', '${PROG_TEST}', '${BATCH_ALU}', '${SEM_3}', '${SECTION_ALU}', '${SUB_A}', '${SPEC_1}', 'ACTIVE'),
        ('${FA_2}', '${INST_ID}', '${FACULTY_PROFILE_REAL}', '${PROG_TEST}', '${BATCH_ALU}', '${SEM_3}', '${SECTION_ALU}', '${SUB_B}', null, 'ACTIVE');

      insert into public.section_class_teacher_assignments (id, institution_id, section_id, faculty_user_id, status) values
        ('${CT_ALU}', '${INST_ID}', '${SECTION_ALU}', '${FACULTY_USER_REAL}', 'ACTIVE'),
        ('${CT_MUST}', '${INST_ID}', '${SECTION_MUST}', '${FACULTY_USER_REAL}', 'ACTIVE');

      insert into public.academic_house_mentor_assignments (id, institution_id, house_id, faculty_user_id, status) values
        ('${MENTOR_ALU}', '${INST_ID}', '${HOUSE_ALU}', '${FACULTY_USER_REAL}', 'ACTIVE');

      insert into public.academic_attendance_sessions (programme_id, batch_id, semester_id, section_id, subject_id) values
        ('${PROG_TEST}', '${BATCH_ALU}', '${SEM_3}', '${SECTION_ALU}', '${SUB_A}');
    `);
  });

  it("Scenarios 1–5: keeps faculty profile & login ACTIVE and preserves other assignments when ending subject, class teacher, and mentorship independently", async () => {
    await setActor(ADMIN_ALU_ONLY, [CAMPUS_ALU]);

    // Scenario 1 & 3: End one subject assignment; second subject assignment + faculty stay ACTIVE
    await db.query(
      `update public.faculty_assignments
       set status = 'ENDED', effective_to = current_date, change_reason = 'Reassigned'
       where id = $1`,
      [FA_1],
    );

    const faRows = await db.query<{ id: string; status: string }>(
      `select id, status from public.faculty_assignments where faculty_profile_id = $1 order by id`,
      [FACULTY_PROFILE_REAL],
    );
    expect(faRows.rows).toEqual([
      { id: FA_1, status: "ENDED" },
      { id: FA_2, status: "ACTIVE" },
    ]);

    // Scenario 4: Close class teacher independently via RPC (idempotent + audit log)
    const ctRes = await db.query<{ res: { ok: boolean; status: string; already_closed: boolean } }>(
      `select public.close_section_class_teacher($1, $2, now(), 'Rotation complete') as res`,
      [CT_ALU, CAMPUS_ALU],
    );
    expect(ctRes.rows[0]!.res).toMatchObject({ ok: true, status: "CLOSED", already_closed: false });

    // Idempotent second call
    const ctRepeat = await db.query<{ res: { ok: boolean; already_closed: boolean } }>(
      `select public.close_section_class_teacher($1, $2, now(), 'Retry') as res`,
      [CT_ALU, CAMPUS_ALU],
    );
    expect(ctRepeat.rows[0]!.res.already_closed).toBe(true);

    // Other campus class teacher untouched
    const ctMust = await db.query<{ status: string }>(
      `select status from public.section_class_teacher_assignments where id = $1`,
      [CT_MUST],
    );
    expect(ctMust.rows[0]!.status).toBe("ACTIVE");

    // Scenario 5: End mentorship independently via RPC (idempotent + audit log)
    const mRes = await db.query<{ res: { ok: boolean; status: string; already_closed: boolean } }>(
      `select public.close_academic_house_mentor($1, $2, now(), 'House rotation') as res`,
      [MENTOR_ALU, CAMPUS_ALU],
    );
    expect(mRes.rows[0]!.res).toMatchObject({ ok: true, status: "CLOSED", already_closed: false });

    // Faculty profile & user login remain ACTIVE throughout
    const fp = await db.query<{ status: string }>(`select status from public.faculty_profiles where id = $1`, [FACULTY_PROFILE_REAL]);
    const usr = await db.query<{ status: string }>(`select status from public.users where id = $1`, [FACULTY_USER_REAL]);
    expect(fp.rows[0]!.status).toBe("ACTIVE");
    expect(usr.rows[0]!.status).toBe("ACTIVE");

    // Audit entries recorded for both closes
    const audits = await db.query<{ action: string }>(`select action from public.audit_logs order by created_at`);
    expect(audits.rows.map((r) => r.action)).toContain("SECTION_CLASS_TEACHER_CLOSED");
    expect(audits.rows.map((r) => r.action)).toContain("ACADEMIC_HOUSE_MENTOR_CLOSED");
  });

  it("Scenarios 6, 7 & 10: Delete Impact Preview shows exact blockerDetails, updates when assignments close, preserves history, and never auto-reactivates ended assignments on setup restore", async () => {
    await setActor(ADMIN_ALU_ONLY, [CAMPUS_ALU]);

    // Add assessment + 2 marks + timetable slot referencing FA_2
    const aRes = await db.query<{ id: string }>(
      `insert into public.academic_assessments (programme_id, batch_id, semester_id, section_id, subject_id, title, status)
       values ($1, $2, $3, $4, $5, 'Midterm Exam', 'COMPLETED') returning id`,
      [PROG_TEST, BATCH_ALU, SEM_3, SECTION_ALU, SUB_B],
    );
    await db.query(`insert into public.academic_assessment_marks (assessment_id) values ($1), ($1)`, [aRes.rows[0]!.id]);
    await db.query(
      `insert into public.timetable_entries (faculty_assignment_id, specific_date, start_time, end_time, status)
       values ($1, '2026-12-20', '10:00', '11:00', 'PUBLISHED')`,
      [FA_2],
    );

    // Before closing assignments: preview lists exact faculty, subject, assessment, marks, timetable
    const beforeRes = await db.query<{ preview: PreviewPayload }>(
      `select public.preview_academic_setup_delete_impact('SEMESTER', $1, $2) as preview`,
      [SEM_3, CAMPUS_ALU],
    );
    const before = beforeRes.rows[0]!.preview;
    expect(before.canDelete).toBe(false);
    expect(before.preserved.attendanceSessions).toBe(1);
    expect(before.blockers.facultyAssignments).toBe(2);
    expect(before.blockers.classTeacherAssignments).toBe(1);
    expect(before.blockers.assessments).toBe(1);
    expect(before.blockers.assessmentMarks).toBe(2);
    expect(before.blockers.timetableEntries).toBe(1);
    expect(before.blockerDetails.facultyAssignments).toHaveLength(2);
    expect(before.blockerDetails.facultyAssignments[0]).toMatchObject({
      facultyName: "Dr. Real Faculty",
      employeeId: "EMP-101",
      programmeName: "MBA",
      academicYearName: "2026-2027",
      semesterName: "Semester 3",
      sectionName: "Section A",
    });
    expect(before.blockerDetails.classTeacherAssignments[0]).toMatchObject({
      facultyName: "Dr. Real Faculty",
      semesterName: "Semester 3",
      sectionName: "Section A",
    });
    expect(before.blockerDetails.assessments[0]).toMatchObject({
      title: "Midterm Exam",
      subjectName: "Brand Strategy",
      marksCount: 2,
    });
    expect(before.blockerDetails.timetableEntries[0]).toMatchObject({
      dayOrDate: "2026-12-20",
      facultyName: "Dr. Real Faculty",
      subjectName: "Brand Strategy",
    });

    // Close class teacher + end FA_1 -> blockers drop immediately
    await db.query(`select public.close_section_class_teacher($1, $2, now(), 'Cleared')`, [CT_ALU, CAMPUS_ALU]);
    await db.query(`update public.faculty_assignments set status = 'ENDED', effective_to = current_date where id = $1`, [FA_1]);

    const afterCloseRes = await db.query<{ preview: PreviewPayload }>(
      `select public.preview_academic_setup_delete_impact('SEMESTER', $1, $2) as preview`,
      [SEM_3, CAMPUS_ALU],
    );
    expect(afterCloseRes.rows[0]!.preview.blockers.facultyAssignments).toBe(1);
    expect(afterCloseRes.rows[0]!.preview.blockers.classTeacherAssignments).toBe(0);
    expect(afterCloseRes.rows[0]!.preview.blockerDetails.facultyAssignments).toHaveLength(1);
    expect(afterCloseRes.rows[0]!.preview.blockerDetails.classTeacherAssignments).toHaveLength(0);

    // Archive and restore house after ending mentorship -> ended mentor MUST NOT auto-reactivate
    await db.query(`select public.close_academic_house_mentor($1, $2, now(), 'Cleared')`, [MENTOR_ALU, CAMPUS_ALU]);
    await db.query(`select public.soft_delete_academic_setup_record('HOUSE', $1, $2, 'Archive house')`, [HOUSE_ALU, CAMPUS_ALU]);
    await db.query(`select public.restore_academic_setup_record('HOUSE', $1, $2)`, [HOUSE_ALU, CAMPUS_ALU]);

    const mentorAfterRestore = await db.query<{ status: string }>(
      `select status from public.academic_house_mentor_assignments where id = $1`,
      [MENTOR_ALU],
    );
    expect(mentorAfterRestore.rows[0]!.status).toBe("CLOSED");

    // Historical attendance, assessments, marks remain intact
    const marksCnt = await db.query<{ cnt: string }>(`select count(*)::text as cnt from public.academic_assessment_marks`);
    const attCnt = await db.query<{ cnt: string }>(`select count(*)::text as cnt from public.academic_attendance_sessions`);
    expect(marksCnt.rows[0]!.cnt).toBe("2");
    expect(attCnt.rows[0]!.cnt).toBe("1");
  });

  it("Scenarios 8 & 9: blocks cross-campus writes for single-campus Admin and blocks TEST actor from closing REAL faculty assignments", async () => {
    // Scenario 8: ALU-only Admin cannot close MUST class teacher or preview MUST
    await setActor(ADMIN_ALU_ONLY, [CAMPUS_ALU]);
    await expect(
      db.query(`select public.close_section_class_teacher($1, $2, now(), 'Unauthorized')`, [CT_MUST, CAMPUS_MUST]),
    ).rejects.toThrow(/CAMPUS_FORBIDDEN/);
    await expect(
      db.query(`select public.close_section_class_teacher($1, $2, now(), 'Mismatch')`, [CT_MUST, CAMPUS_ALU]),
    ).rejects.toThrow(/CAMPUS_MISMATCH/);

    // Scenario 9: TEST-isolated actor cannot close REAL faculty class teacher or mentor assignment
    await setActor(ADMIN_TEST_ISOLATED, [CAMPUS_ALU], [FACULTY_USER_TEST]);
    await expect(
      db.query(`select public.close_section_class_teacher($1, $2, now(), 'Cross class')`, [CT_ALU, CAMPUS_ALU]),
    ).rejects.toThrow(/DATA_CLASS_FORBIDDEN/);
    await expect(
      db.query(`select public.close_academic_house_mentor($1, $2, now(), 'Cross class')`, [MENTOR_ALU, CAMPUS_ALU]),
    ).rejects.toThrow(/DATA_CLASS_FORBIDDEN/);
  });

  it("UI contracts: independent Edit Assignments action, safe deactivate prompt, independent close actions, and actionable Delete Impact Preview", () => {
    const peopleTable = readSource("src/components/academics/desk/people-desk-data-table.tsx");
    const peopleWorkspace = readSource("src/components/people/people-workspace.tsx");
    const editorModal = readSource("src/components/academic/faculty-assignments-editor-modal.tsx");
    const ctPanel = readSource("src/components/academic/section-class-teacher-panel.tsx");
    const mentorsPanel = readSource("src/components/academic/mentors-panel.tsx");
    const previewDetails = readSource("src/components/academic/delete-impact-preview-details.tsx");
    const facultyDetail = readSource("src/app/(protected)/academics/admin/faculty/[id]/page.tsx");

    // Scenario 2 & independent workflow UI
    expect(peopleTable).toContain('data-action="EDIT_ASSIGNMENTS"');
    expect(peopleWorkspace).toContain("Edit Assignments Instead");
    expect(peopleWorkspace).toContain("FacultyAssignmentsEditorModal");
    expect(editorModal).toContain("Subject Teaching");
    expect(editorModal).toContain("Class Teacher");
    expect(editorModal).toContain("Mentorship");
    expect(editorModal).toContain("closeSectionClassTeacherAction");
    expect(editorModal).toContain("closeAcademicHouseMentorAction");
    expect(ctPanel).toContain("Close Assignment");
    expect(mentorsPanel).toContain('data-action="END_MENTOR"');
    expect(mentorsPanel).toContain("closeAcademicHouseMentorAction");
    expect(facultyDetail).toContain("FacultyAssignmentsEditorTrigger");

    // Scenario 10: plain-English blockers + navigation links + no destructive one-click removal
    expect(previewDetails).toContain("Review Assignments");
    expect(previewDetails).toContain("Review Records");
    expect(previewDetails).toContain("preserved");
    expect(previewDetails).toContain("never reactivated automatically");
  });

  it("Edit Assignments buttons call the matching server actions with the 20261223120000 RPC contract", () => {
    const editorModal = readSource("src/components/academic/faculty-assignments-editor-modal.tsx");
    const campusSetup = readSource("src/server/services/academic-mapping/campus-setup.ts");
    const actions = readSource("src/server/actions/academic-mapping.ts");
    const trigger = readSource("src/components/academic/faculty-assignments-editor-trigger.tsx");

    // Subject Teaching: add / edit / end / reactivate
    expect(editorModal).toMatch(/createAssignmentAction\(fd\)/);
    expect(editorModal).toMatch(/updateAssignmentAction\(fd\)/);
    expect(editorModal).toMatch(/endAssignmentAction\(fd\)/);
    expect(editorModal).toMatch(/reactivateAssignmentAction\(fd\)/);
    // Class Teacher + Mentorship: assign / close
    expect(editorModal).toMatch(/assignSectionClassTeacherAction\(fd\)/);
    expect(editorModal).toMatch(/closeSectionClassTeacherAction\(fd\)/);
    expect(editorModal).toMatch(/assignAcademicHouseMentorAction\(fd\)/);
    expect(editorModal).toMatch(/closeAcademicHouseMentorAction\(fd\)/);

    // Reactivate is confirmed and keeps the original start date (history preserved)
    expect(editorModal).toContain("Reactivate teaching assignment?");
    const reactivateFn = editorModal.slice(
      editorModal.indexOf("function submitReactivateSubject"),
      editorModal.indexOf("function requestAssignClassTeacher"),
    );
    expect(reactivateFn).not.toContain('fd.set("effectiveFrom"');

    // Replacing another faculty member's class teacher / mentor slot needs confirmation
    expect(editorModal).toContain("Replace current class teacher?");
    expect(editorModal).toContain("Replace current house mentor?");
    expect(editorModal).toContain("onClick={requestAssignClassTeacher}");
    expect(editorModal).toContain("onClick={requestAssignMentor}");

    // Default dates are the IST civil day, and end dates cannot precede the start date
    expect(editorModal).toContain("todayCivilDate()");
    expect(editorModal).not.toContain("new Date().toISOString().slice(0, 10)");
    expect(editorModal).toContain("min={confirmClose.minDate || undefined}");

    // Close RPCs match close_*(uuid, uuid, timestamptz, text) from 20261223120000
    for (const fn of ["close_section_class_teacher", "close_academic_house_mentor"]) {
      expect(NEW_MIGRATION_SQL).toContain(
        `grant execute on function public.${fn}(uuid, uuid, timestamptz, text) to authenticated;`,
      );
      const call = campusSetup.slice(campusSetup.indexOf(`rpc("${fn}"`));
      expect(call).toMatch(
        /p_assignment_id: input\.assignmentId\.trim\(\),\s*p_campus_id: campus\.id,\s*p_effective_to: effectiveToIso,\s*p_reason:/,
      );
      const body = NEW_MIGRATION_SQL.slice(
        NEW_MIGRATION_SQL.indexOf(`create or replace function public.${fn}(`),
        NEW_MIGRATION_SQL.indexOf(`grant execute on function public.${fn}(`),
      );
      expect(body).not.toMatch(/update\s+public\.(faculty_profiles|users)\b/i);
      expect(body).toContain("user_id_data_class_visible");
      expect(body).toContain("CAMPUS_MISMATCH");
    }
    expect(campusSetup).toContain("T23:59:59.000+05:30");
    expect(campusSetup).not.toContain("T23:59:59.000Z");

    // UI refresh after changes
    expect(actions).toMatch(/ASSIGNMENT_REVALIDATE_PATHS = \[[^\]]*"\/academics\/admin\/faculty"/);
    expect(editorModal.match(/await loadContext\(\);/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
    expect(trigger).toContain("router.refresh()");
  });
});
