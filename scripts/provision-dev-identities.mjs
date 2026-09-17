import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

function loadEnvFile() {
  const map = {};
  if (!existsSync(ENV_FILE)) return map;
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1);
  }
  return map;
}

function applyEnv(map) {
  for (const [key, value] of Object.entries(map)) {
    if (process.env[key] === undefined && typeof value === "string") {
      process.env[key] = value.replace(/^['"]|['"]$/g, "");
    }
  }
}

function upsertEnv(map, updates) {
  const next = { ...map, ...updates };
  writeFileSync(
    ENV_FILE,
    `${Object.keys(next)
      .map((key) => `${key}=${next[key]}`)
      .join("\n")}\n`,
    "utf8",
  );
}

function redact(text) {
  return String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/sb_publishable_[A-Za-z0-9_]+/g, "[REDACTED]");
}

function required(name) {
  const value = (process.env[name] ?? "").replace(/^['"]|['"]$/g, "");
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

function passwordFor(envMap, key) {
  if (process.env.ROTATE_E2E_PASSWORDS === "1") {
    return `Issm8b!${randomBytes(18).toString("base64url")}`;
  }
  const existing = (process.env[key] || envMap[key] || "").replace(/^['"]|['"]$/g, "");
  if (existing.length >= 16) return existing;
  return `Issm8b!${randomBytes(18).toString("base64url")}`;
}

function sqlLit(value) {
  if (value == null) return "null";
  return `'${String(value).replace(/'/g, "''")}'`;
}

const IDENTITIES = [
  {
    label: "superAdmin",
    email: "super-admin@issm.test",
    name: "TEST Global Super Admin",
    role: "GLOBAL_SUPER_ADMIN",
    modules: ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"],
    envEmail: "E2E_SUPER_ADMIN_EMAIL",
    envPassword: "E2E_SUPER_ADMIN_PASSWORD",
    aliasEnvEmail: "E2E_GLOBAL_SUPER_ADMIN_EMAIL",
    aliasEnvPassword: "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
  },
  {
    label: "academicsAdmin",
    email: "academics-admin@issm.test",
    name: "TEST Academics Admin",
    role: "MODULE_ADMIN",
    modules: ["ACADEMICS"],
    envEmail: "E2E_ACADEMICS_ADMIN_EMAIL",
    envPassword: "E2E_ACADEMICS_ADMIN_PASSWORD",
  },
  {
    label: "admissionsAdmin",
    email: "admissions-admin@issm.test",
    name: "TEST Admissions Admin",
    role: "MODULE_ADMIN",
    modules: ["ADMISSIONS"],
    envEmail: "E2E_ADMISSIONS_ADMIN_EMAIL",
    envPassword: "E2E_ADMISSIONS_ADMIN_PASSWORD",
  },
  {
    label: "placementsAdmin",
    email: "placements-admin@issm.test",
    name: "TEST Placements Admin",
    role: "MODULE_ADMIN",
    modules: ["PLACEMENTS"],
    envEmail: "E2E_PLACEMENTS_ADMIN_EMAIL",
    envPassword: "E2E_PLACEMENTS_ADMIN_PASSWORD",
  },
  { label: "coordinatorProgrammeA", email: "coordinator-a@issm.test", name: "TEST Coordinator A", role: "FACULTY_COORDINATOR", modules: ["ACADEMICS"], envEmail: "E2E_COORDINATOR_A_EMAIL", envPassword: "E2E_COORDINATOR_A_PASSWORD" },
  { label: "coordinatorProgrammeB", email: "coordinator-b@issm.test", name: "TEST Coordinator B", role: "FACULTY_COORDINATOR", modules: ["ACADEMICS"], envEmail: "E2E_COORDINATOR_B_EMAIL", envPassword: "E2E_COORDINATOR_B_PASSWORD" },
  { label: "facultyA", email: "faculty-a@issm.test", name: "TEST Faculty A", role: "FACULTY", modules: ["ACADEMICS", "PLACEMENTS"], envEmail: "E2E_FACULTY_A_EMAIL", envPassword: "E2E_FACULTY_A_PASSWORD" },
  { label: "facultyB", email: "faculty-b@issm.test", name: "TEST Faculty B", role: "FACULTY", modules: ["ACADEMICS", "PLACEMENTS"], envEmail: "E2E_FACULTY_B_EMAIL", envPassword: "E2E_FACULTY_B_PASSWORD" },
  { label: "studentA", email: "student-a@issm.test", name: "TEST Student A", role: "STUDENT", modules: ["ACADEMICS", "PLACEMENTS"], envEmail: "E2E_STUDENT_A_EMAIL", envPassword: "E2E_STUDENT_A_PASSWORD" },
  { label: "studentB", email: "student-b@issm.test", name: "TEST Student B", role: "STUDENT", modules: ["ACADEMICS", "PLACEMENTS"], envEmail: "E2E_STUDENT_B_EMAIL", envPassword: "E2E_STUDENT_B_PASSWORD" },
  { label: "inactiveStudent", email: "inactive-student@issm.test", name: "TEST Inactive Student", role: "STUDENT", modules: ["ACADEMICS"], envEmail: "E2E_INACTIVE_STUDENT_EMAIL", envPassword: "E2E_INACTIVE_STUDENT_PASSWORD" },
];

async function applySql(pat, name, query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/migrations`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name, query }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`sql_http_${res.status}:${redact(text).slice(0, 400)}`);
  }
}

function buildSql(identities) {
  const userBlocks = identities
    .map(
      (identity) => `
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password,
  email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
  created_at, updated_at, confirmation_token, email_change,
  email_change_token_new, recovery_token, is_sso_user, is_anonymous
)
select
  '00000000-0000-0000-0000-000000000000',
  gen_random_uuid(),
  'authenticated',
  'authenticated',
  ${sqlLit(identity.email)},
  extensions.crypt(${sqlLit(identity.password)}, extensions.gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('full_name', ${sqlLit(identity.name)}),
  now(), now(), '', '', '', '', false, false
where not exists (
  select 1 from auth.users where lower(email) = lower(${sqlLit(identity.email)})
);

update auth.users
set
  encrypted_password = extensions.crypt(${sqlLit(identity.password)}, extensions.gen_salt('bf')),
  email_confirmed_at = coalesce(email_confirmed_at, now()),
  raw_user_meta_data = jsonb_build_object('full_name', ${sqlLit(identity.name)}),
  updated_at = now()
where lower(email) = lower(${sqlLit(identity.email)});

insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email),
  'email', u.email, now(), now(), now()
from auth.users u
where lower(u.email) = lower(${sqlLit(identity.email)})
  and not exists (
    select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email'
  );

update public.users u
set
  full_name = ${sqlLit(identity.name)},
  status = ${sqlLit(identity.label === "inactiveStudent" ? "INACTIVE" : "ACTIVE")},
  disabled_at = ${identity.label === "inactiveStudent" ? "now()" : "null"}
from auth.users a
where a.id = u.id and lower(a.email) = lower(${sqlLit(identity.email)});
`,
    )
    .join("\n");

  return `
do $$
declare
  inst uuid;
  role_super uuid;
  role_coord uuid;
  role_fac uuid;
  role_stu uuid;
  year_id uuid;
  prog_a uuid;
  prog_b uuid;
  batch_a uuid;
  batch_b uuid;
  sem_a uuid;
  sem_b uuid;
  sec_a uuid;
  sec_b uuid;
  sub_a uuid;
  sub_b uuid;
  super_id uuid;
  coord_a uuid;
  coord_b uuid;
  fac_a uuid;
  fac_b uuid;
  stu_a uuid;
  stu_b uuid;
  stu_inact uuid;
  sp_a uuid;
  sp_b uuid;
  fp_a uuid;
  fp_b uuid;
  ur uuid;
begin
  select id into inst from public.institutions where short_name = 'ISSM' order by created_at asc limit 1;
  if inst is null then
    raise exception 'ISSM institution missing';
  end if;
  select id into role_super from public.roles where code = 'SUPER_ADMIN';
  select id into role_coord from public.roles where code = 'FACULTY_COORDINATOR';
  select id into role_fac from public.roles where code = 'FACULTY';
  select id into role_stu from public.roles where code = 'STUDENT';
end $$;

${userBlocks}

do $$
declare
  inst uuid;
  role_gsa uuid;
  role_mod uuid;
  role_coord uuid;
  role_fac uuid;
  role_stu uuid;
  year_id uuid;
  prog_a uuid;
  prog_b uuid;
  batch_a uuid;
  batch_b uuid;
  sem_a uuid;
  sem_b uuid;
  sec_a uuid;
  sec_b uuid;
  sub_a uuid;
  sub_b uuid;
  super_id uuid;
  acad_admin uuid;
  adm_admin uuid;
  plc_admin uuid;
  coord_a uuid;
  coord_b uuid;
  fac_a uuid;
  fac_b uuid;
  stu_a uuid;
  stu_b uuid;
  stu_inact uuid;
  sp_a uuid;
  sp_b uuid;
  fp_a uuid;
  fp_b uuid;
  ur uuid;
  mod_academics uuid;
  mod_admissions uuid;
  mod_placements uuid;
begin
  select id into inst from public.institutions where short_name = 'ISSM' order by created_at asc limit 1;
  select id into role_gsa from public.roles where code = 'GLOBAL_SUPER_ADMIN';
  if role_gsa is null then
    select id into role_gsa from public.roles where code = 'SUPER_ADMIN';
  end if;
  select id into role_mod from public.roles where code = 'MODULE_ADMIN';
  select id into role_coord from public.roles where code = 'FACULTY_COORDINATOR';
  select id into role_fac from public.roles where code = 'FACULTY';
  select id into role_stu from public.roles where code = 'STUDENT';
  select id into mod_academics from public.modules where code = 'ACADEMICS';
  select id into mod_admissions from public.modules where code = 'ADMISSIONS';
  select id into mod_placements from public.modules where code = 'PLACEMENTS';
  select id into super_id from auth.users where lower(email) = 'super-admin@issm.test';
  select id into acad_admin from auth.users where lower(email) = 'academics-admin@issm.test';
  select id into adm_admin from auth.users where lower(email) = 'admissions-admin@issm.test';
  select id into plc_admin from auth.users where lower(email) = 'placements-admin@issm.test';
  select id into coord_a from auth.users where lower(email) = 'coordinator-a@issm.test';
  select id into coord_b from auth.users where lower(email) = 'coordinator-b@issm.test';
  select id into fac_a from auth.users where lower(email) = 'faculty-a@issm.test';
  select id into fac_b from auth.users where lower(email) = 'faculty-b@issm.test';
  select id into stu_a from auth.users where lower(email) = 'student-a@issm.test';
  select id into stu_b from auth.users where lower(email) = 'student-b@issm.test';
  select id into stu_inact from auth.users where lower(email) = 'inactive-student@issm.test';

  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select super_id, role_gsa, 'ACTIVE', super_id
  where role_gsa is not null
    and not exists (select 1 from public.user_roles where user_id = super_id and role_id = role_gsa);
  -- Keep legacy SUPER_ADMIN inactive if present; GSA is the active platform role.
  update public.user_roles ur
  set status = 'INACTIVE', updated_at = now()
  from public.roles r
  where ur.user_id = super_id and ur.role_id = r.id and r.code = 'SUPER_ADMIN' and ur.status = 'ACTIVE';

  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select coord_a, role_coord, 'ACTIVE', super_id
  where not exists (select 1 from public.user_roles where user_id = coord_a and role_id = role_coord);
  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select coord_b, role_coord, 'ACTIVE', super_id
  where not exists (select 1 from public.user_roles where user_id = coord_b and role_id = role_coord);
  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select fac_a, role_fac, 'ACTIVE', super_id
  where not exists (select 1 from public.user_roles where user_id = fac_a and role_id = role_fac);
  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select fac_b, role_fac, 'ACTIVE', super_id
  where not exists (select 1 from public.user_roles where user_id = fac_b and role_id = role_fac);
  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select stu_a, role_stu, 'ACTIVE', super_id
  where not exists (select 1 from public.user_roles where user_id = stu_a and role_id = role_stu);
  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select stu_b, role_stu, 'ACTIVE', super_id
  where not exists (select 1 from public.user_roles where user_id = stu_b and role_id = role_stu);
  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select stu_inact, role_stu, 'ACTIVE', super_id
  where not exists (select 1 from public.user_roles where user_id = stu_inact and role_id = role_stu);

  -- Module access + module admin grants
  insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
  select inst, u.id, m.module, 'ACTIVE', super_id
  from (values
    ('super-admin@issm.test', 'ACADEMICS'),
    ('super-admin@issm.test', 'ADMISSIONS'),
    ('super-admin@issm.test', 'PLACEMENTS'),
    ('academics-admin@issm.test', 'ACADEMICS'),
    ('admissions-admin@issm.test', 'ADMISSIONS'),
    ('placements-admin@issm.test', 'PLACEMENTS'),
    ('coordinator-a@issm.test', 'ACADEMICS'),
    ('coordinator-b@issm.test', 'ACADEMICS'),
    ('faculty-a@issm.test', 'ACADEMICS'),
    ('faculty-a@issm.test', 'PLACEMENTS'),
    ('faculty-b@issm.test', 'ACADEMICS'),
    ('faculty-b@issm.test', 'PLACEMENTS'),
    ('student-a@issm.test', 'ACADEMICS'),
    ('student-a@issm.test', 'PLACEMENTS'),
    ('student-b@issm.test', 'ACADEMICS'),
    ('student-b@issm.test', 'PLACEMENTS'),
    ('inactive-student@issm.test', 'ACADEMICS')
  ) as m(email, module)
  join auth.users u on lower(u.email) = lower(m.email)
  on conflict (user_id, module) do update set status = 'ACTIVE', updated_at = now();

  if role_mod is not null and mod_academics is not null then
    insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
    select inst, acad_admin, mod_academics, role_mod, 'ACTIVE', super_id
    where acad_admin is not null
    on conflict (user_id, module_id, role_id) do update set status = 'ACTIVE', updated_at = now();
  end if;
  if role_mod is not null and mod_admissions is not null then
    insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
    select inst, adm_admin, mod_admissions, role_mod, 'ACTIVE', super_id
    where adm_admin is not null
    on conflict (user_id, module_id, role_id) do update set status = 'ACTIVE', updated_at = now();
  end if;
  if role_mod is not null and mod_placements is not null then
    insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
    select inst, plc_admin, mod_placements, role_mod, 'ACTIVE', super_id
    where plc_admin is not null
    on conflict (user_id, module_id, role_id) do update set status = 'ACTIVE', updated_at = now();
  end if;

  insert into public.academic_years (institution_id, code, name, starts_on, ends_on, status, created_by, updated_by)
  select inst, 'TEST_YEAR_2026', 'TEST Academic Year 2026', '2026-01-01', '2026-12-31', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.academic_years where code = 'TEST_YEAR_2026');
  select id into year_id from public.academic_years where code = 'TEST_YEAR_2026';

  insert into public.programmes (institution_id, code, name, description, status, created_by, updated_by)
  select inst, 'TEST_PA', 'TEST_PROGRAMME_A', 'DEVELOPMENT TEST DATA ONLY', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.programmes where code = 'TEST_PA');
  insert into public.programmes (institution_id, code, name, description, status, created_by, updated_by)
  select inst, 'TEST_PB', 'TEST_PROGRAMME_B', 'DEVELOPMENT TEST DATA ONLY', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.programmes where code = 'TEST_PB');
  select id into prog_a from public.programmes where code = 'TEST_PA';
  select id into prog_b from public.programmes where code = 'TEST_PB';

  insert into public.batches (institution_id, programme_id, academic_year_id, name, code, status, created_by, updated_by)
  select inst, prog_a, year_id, 'TEST_BATCH_A', 'TEST_BA', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.batches where programme_id = prog_a and name = 'TEST_BATCH_A');
  insert into public.batches (institution_id, programme_id, academic_year_id, name, code, status, created_by, updated_by)
  select inst, prog_b, year_id, 'TEST_BATCH_B', 'TEST_BB', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.batches where programme_id = prog_b and name = 'TEST_BATCH_B');
  select id into batch_a from public.batches where programme_id = prog_a and name = 'TEST_BATCH_A';
  select id into batch_b from public.batches where programme_id = prog_b and name = 'TEST_BATCH_B';

  insert into public.semesters (institution_id, programme_id, name, sequence_no, status, created_by, updated_by)
  select inst, prog_a, 'TEST_SEMESTER_1', 1, 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.semesters where programme_id = prog_a and name = 'TEST_SEMESTER_1');
  insert into public.semesters (institution_id, programme_id, name, sequence_no, status, created_by, updated_by)
  select inst, prog_b, 'TEST_SEMESTER_1', 1, 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.semesters where programme_id = prog_b and name = 'TEST_SEMESTER_1');
  select id into sem_a from public.semesters where programme_id = prog_a and name = 'TEST_SEMESTER_1';
  select id into sem_b from public.semesters where programme_id = prog_b and name = 'TEST_SEMESTER_1';

  insert into public.sections (institution_id, batch_id, semester_id, name, code, status, created_by, updated_by)
  select inst, batch_a, sem_a, 'TEST_SECTION_A', 'TEST_SA', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.sections where batch_id = batch_a and name = 'TEST_SECTION_A');
  insert into public.sections (institution_id, batch_id, semester_id, name, code, status, created_by, updated_by)
  select inst, batch_b, sem_b, 'TEST_SECTION_B', 'TEST_SB', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.sections where batch_id = batch_b and name = 'TEST_SECTION_B');
  select id into sec_a from public.sections where batch_id = batch_a and name = 'TEST_SECTION_A';
  select id into sec_b from public.sections where batch_id = batch_b and name = 'TEST_SECTION_B';

  insert into public.subjects (institution_id, programme_id, semester_id, code, name, status, created_by, updated_by)
  select inst, prog_a, sem_a, 'TEST_SUBJECT_A', 'TEST Subject A', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.subjects where programme_id = prog_a and code = 'TEST_SUBJECT_A');
  insert into public.subjects (institution_id, programme_id, semester_id, code, name, status, created_by, updated_by)
  select inst, prog_b, sem_b, 'TEST_SUBJECT_B', 'TEST Subject B', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.subjects where programme_id = prog_b and code = 'TEST_SUBJECT_B');
  select id into sub_a from public.subjects where programme_id = prog_a and code = 'TEST_SUBJECT_A';
  select id into sub_b from public.subjects where programme_id = prog_b and code = 'TEST_SUBJECT_B';

  insert into public.student_profiles (institution_id, user_id, register_number, full_name, official_email, status, created_by, updated_by)
  select inst, stu_a, 'TEST-STU-A', 'TEST Student A', 'student-a@issm.test', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.student_profiles where user_id = stu_a);
  insert into public.student_profiles (institution_id, user_id, register_number, full_name, official_email, status, created_by, updated_by)
  select inst, stu_b, 'TEST-STU-B', 'TEST Student B', 'student-b@issm.test', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.student_profiles where user_id = stu_b);
  insert into public.student_profiles (institution_id, user_id, register_number, full_name, official_email, status, created_by, updated_by)
  select inst, stu_inact, 'TEST-STU-INACT', 'TEST Inactive Student', 'inactive-student@issm.test', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.student_profiles where user_id = stu_inact);
  insert into public.faculty_profiles (institution_id, user_id, employee_id, full_name, official_email, department, designation, status, created_by, updated_by)
  select inst, fac_a, 'TEST-FAC-A', 'TEST Faculty A', 'faculty-a@issm.test', 'TEST', 'TEST Faculty', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.faculty_profiles where user_id = fac_a);
  insert into public.faculty_profiles (institution_id, user_id, employee_id, full_name, official_email, department, designation, status, created_by, updated_by)
  select inst, fac_b, 'TEST-FAC-B', 'TEST Faculty B', 'faculty-b@issm.test', 'TEST', 'TEST Faculty', 'ACTIVE', super_id, super_id
  where not exists (select 1 from public.faculty_profiles where user_id = fac_b);

  select id into sp_a from public.student_profiles where user_id = stu_a;
  select id into sp_b from public.student_profiles where user_id = stu_b;
  select id into fp_a from public.faculty_profiles where user_id = fac_a;
  select id into fp_b from public.faculty_profiles where user_id = fac_b;

  insert into public.student_academic_enrolments (
    institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
  )
  select inst, sp_a, prog_a, batch_a, sem_a, sec_a, 'ACTIVE', '2026-01-01', super_id
  where not exists (select 1 from public.student_academic_enrolments where student_profile_id = sp_a and status = 'ACTIVE');
  insert into public.student_academic_enrolments (
    institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
  )
  select inst, sp_b, prog_b, batch_b, sem_b, sec_b, 'ACTIVE', '2026-01-01', super_id
  where not exists (select 1 from public.student_academic_enrolments where student_profile_id = sp_b and status = 'ACTIVE');

  insert into public.faculty_assignments (
    institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
  )
  select inst, fp_a, sub_a, prog_a, batch_a, sem_a, sec_a, 'ACTIVE', '2026-01-01', super_id
  where not exists (select 1 from public.faculty_assignments where faculty_profile_id = fp_a and subject_id = sub_a and section_id = sec_a and status = 'ACTIVE');
  insert into public.faculty_assignments (
    institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
  )
  select inst, fp_b, sub_b, prog_b, batch_b, sem_b, sec_b, 'ACTIVE', '2026-01-01', super_id
  where not exists (select 1 from public.faculty_assignments where faculty_profile_id = fp_b and subject_id = sub_b and section_id = sec_b and status = 'ACTIVE');

  select ur.id into ur from public.user_roles ur where ur.user_id = coord_a and ur.role_id = role_coord;
  insert into public.user_role_scopes (user_role_id, programme_id)
  select ur, prog_a
  where ur is not null and not exists (select 1 from public.user_role_scopes where user_role_id = ur and programme_id = prog_a);
  select ur.id into ur from public.user_roles ur where ur.user_id = coord_b and ur.role_id = role_coord;
  insert into public.user_role_scopes (user_role_id, programme_id)
  select ur, prog_b
  where ur is not null and not exists (select 1 from public.user_role_scopes where user_role_id = ur and programme_id = prog_b);
end $$;
`;
}

async function main() {
  const envMap = loadEnvFile();
  applyEnv(envMap);
  const pat = required("SUPABASE_ACCESS_TOKEN");
  required("NEXT_PUBLIC_SUPABASE_URL");

  const envUpdates = {
    NEXT_PUBLIC_APP_URL: envMap.NEXT_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000",
  };
  const withPasswords = IDENTITIES.map((identity) => {
    const password = passwordFor(envMap, identity.envPassword);
    envUpdates[identity.envEmail] = identity.email;
    envUpdates[identity.envPassword] = password;
    if (identity.aliasEnvEmail) envUpdates[identity.aliasEnvEmail] = identity.email;
    if (identity.aliasEnvPassword) envUpdates[identity.aliasEnvPassword] = password;
    return { ...identity, password };
  });

  await applySql(pat, `phase08b_dev_identities_${Date.now()}`, buildSql(withPasswords));
  upsertEnv(envMap, envUpdates);
  console.log("provision_status=OK");
  console.log("identities=" + IDENTITIES.map((item) => item.label).join(","));
  console.log("passwords=[REDACTED]");
  console.log("email_policy=DISABLED");
  console.log("wrote_e2e_env=YES");
}

main().catch((error) => {
  console.error("provision_status=FAIL");
  console.error(redact(error instanceof Error ? error.message : JSON.stringify(error)).slice(0, 500));
  process.exit(1);
});
