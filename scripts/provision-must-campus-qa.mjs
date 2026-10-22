/**
 * Malaysian Campus QA fixtures for the development Supabase project only.
 *
 * Creates separate MUST identities. Does not move or edit ALU QA users.
 * Does not record a migration and does not print passwords.
 *
 *   node --use-system-ca scripts/provision-must-campus-qa.mjs
 *
 * Credentials are written only to gitignored .env.identities.local.
 * Refuses unless NEXT_PUBLIC_SUPABASE_URL is the designated DEV project.
 */
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertProductionIdentityWriterRefused } from "./lib/refuse-production-migration-writer.mjs";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENV_FILE = path.join(ROOT, ".env.local");
const IDENTITIES_ENV_FILE = path.join(ROOT, ".env.identities.local");
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

const ADMIN_EMAIL = "must-academics-admin-ui@issm.test";
const COORD_EMAIL = "must-academics-coordinator-ui@issm.test";
const FACULTY_EMAIL = "must-academics-faculty-ui@issm.test";
const STUDENT_EMAIL = "must-academics-student-ui@issm.test";

const IDENTITIES = [
  {
    label: "admin",
    email: ADMIN_EMAIL,
    name: "DEV UI MUST Academics Admin",
    envEmail: "DEV_MUST_ACADEMICS_ADMIN_EMAIL",
    envPassword: "DEV_MUST_ACADEMICS_ADMIN_PASSWORD",
  },
  {
    label: "coordinator",
    email: COORD_EMAIL,
    name: "DEV UI MUST Academics Coordinator",
    envEmail: "DEV_MUST_ACADEMICS_COORDINATOR_EMAIL",
    envPassword: "DEV_MUST_ACADEMICS_COORDINATOR_PASSWORD",
  },
  {
    label: "faculty",
    email: FACULTY_EMAIL,
    name: "DEV UI MUST Academics Faculty",
    envEmail: "DEV_MUST_ACADEMICS_FACULTY_EMAIL",
    envPassword: "DEV_MUST_ACADEMICS_FACULTY_PASSWORD",
  },
  {
    label: "student",
    email: STUDENT_EMAIL,
    name: "DEV UI MUST Academics Student",
    envEmail: "DEV_MUST_ACADEMICS_STUDENT_EMAIL",
    envPassword: "DEV_MUST_ACADEMICS_STUDENT_PASSWORD",
  },
];

function loadEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function sqlLit(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function redact(text, secrets) {
  let out = String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/sb_publishable_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED]");
  for (const secret of secrets) {
    if (secret && secret.length > 3) out = out.split(secret).join("[REDACTED]");
  }
  return out;
}

function assertDevProject(supabaseUrl) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [supabaseUrl, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
}

function upsertIdentityKeys(updates) {
  let text = existsSync(IDENTITIES_ENV_FILE) ? readFileSync(IDENTITIES_ENV_FILE, "utf8") : "";
  if (!text.includes("# MALAYSIAN CAMPUS QA")) {
    if (text.length > 0 && !text.endsWith("\n")) text += "\n";
    text += [
      "",
      "# -----------------------------------------------------------------------------",
      "# MALAYSIAN CAMPUS QA (DEV_MUST_*) — separate from ALU identities",
      "# -----------------------------------------------------------------------------",
      "",
    ].join("\n");
  }
  for (const [key, value] of Object.entries(updates)) {
    const pattern = new RegExp(`^${key}=.*$`, "m");
    if (pattern.test(text)) text = text.replace(pattern, `${key}=${value}`);
    else text += `${key}=${value}\n`;
  }
  if (!text.endsWith("\n")) text += "\n";
  writeFileSync(IDENTITIES_ENV_FILE, text, "utf8");
}

function stripIdentityKeysFromRuntimeEnv(keys) {
  if (!existsSync(ENV_FILE)) return;
  const next = readFileSync(ENV_FILE, "utf8")
    .split(/\r?\n/)
    .filter((line) => {
      const key = line.split("=", 1)[0]?.trim();
      return key && !keys.includes(key);
    })
    .join("\n");
  writeFileSync(ENV_FILE, next.endsWith("\n") ? next : `${next}\n`, "utf8");
}

function buildFixtureSql(identities) {
  const authBlocks = identities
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

  insert into auth.identities (
    id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
  )
  select gen_random_uuid(), u.id,
    jsonb_build_object('sub', u.id::text, 'email', u.email),
    'email', u.email, now(), now(), now()
  from auth.users u
  where lower(u.email) = lower(${sqlLit(identity.email)})
    and not exists (
      select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email'
    );

  update public.users u
  set full_name = ${sqlLit(identity.name)}, status = 'ACTIVE', disabled_at = null, updated_at = now()
  from auth.users a
  where a.id = u.id and lower(a.email) = lower(${sqlLit(identity.email)});
`,
    )
    .join("\n");

  return `
do $$
declare
  inst uuid;
  must_id uuid;
  alu_id uuid;
  gsa_id uuid;
  admin_id uuid;
  coord_id uuid;
  fac_id uuid;
  stu_id uuid;
  role_mod uuid;
  role_coord uuid;
  role_fac uuid;
  role_stu uuid;
  mod_academics uuid;
  prog_id uuid;
  year_id uuid;
  sem_id uuid;
  sub_id uuid;
  batch_id uuid;
  sec_id uuid;
  v_house_id uuid;
  fp_id uuid;
  sp_id uuid;
  ur_id uuid;
  grant_campus uuid;
begin
  select id into inst
  from public.institutions
  where short_name = 'ISSM' and status = 'ACTIVE'
  order by created_at asc
  limit 1;
  if inst is null then
    raise exception 'MUST_QA_INSTITUTION_MISSING';
  end if;

  select id into must_id from public.campuses
  where institution_id = inst and code = 'MUST' and status = 'ACTIVE';
  select id into alu_id from public.campuses
  where institution_id = inst and code = 'ALU' and status = 'ACTIVE';
  if must_id is null or alu_id is null then
    raise exception 'MUST_QA_CAMPUS_MISSING';
  end if;

  select id into gsa_id from auth.users where lower(email) = 'gsa-ui@issm.test';
  if gsa_id is null then
    raise exception 'MUST_QA_GSA_MISSING';
  end if;

  select id into role_mod from public.roles where code = 'MODULE_ADMIN';
  select id into role_coord from public.roles where code = 'FACULTY_COORDINATOR';
  select id into role_fac from public.roles where code = 'FACULTY';
  select id into role_stu from public.roles where code = 'STUDENT';
  select id into mod_academics from public.modules where code = 'ACADEMICS';
  if role_mod is null or role_coord is null or role_fac is null or role_stu is null or mod_academics is null then
    raise exception 'MUST_QA_ROLE_MISSING';
  end if;

${authBlocks}

  select id into admin_id from auth.users where lower(email) = ${sqlLit(ADMIN_EMAIL)};
  select id into coord_id from auth.users where lower(email) = ${sqlLit(COORD_EMAIL)};
  select id into fac_id from auth.users where lower(email) = ${sqlLit(FACULTY_EMAIL)};
  select id into stu_id from auth.users where lower(email) = ${sqlLit(STUDENT_EMAIL)};
  if admin_id is null or coord_id is null or fac_id is null or stu_id is null then
    raise exception 'MUST_QA_AUTH_USER_MISSING';
  end if;
  if (select count(*) from public.users where id in (admin_id, coord_id, fac_id, stu_id)) <> 4 then
    raise exception 'MUST_QA_APP_USER_MISSING';
  end if;
  if exists (
    select 1 from public.users
    where id in (admin_id, coord_id, fac_id, stu_id)
      and institution_id is distinct from inst
  ) then
    raise exception 'MUST_QA_INSTITUTION_MISMATCH';
  end if;

  if exists (
    select 1
    from public.user_campus_access access_row
    join public.campuses campus on campus.id = access_row.campus_id
    where access_row.user_id in (admin_id, coord_id, fac_id, stu_id)
      and access_row.status = 'ACTIVE'
      and campus.code = 'ALU'
  ) then
    raise exception 'MUST_QA_WOULD_TOUCH_ALU_GRANT';
  end if;

  insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
  select inst, admin_id, mod_academics, role_mod, 'ACTIVE', gsa_id
  on conflict (user_id, module_id, role_id) do update
    set status = 'ACTIVE', updated_at = now();

  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select coord_id, role_coord, 'ACTIVE', gsa_id
  where not exists (
    select 1 from public.user_roles where user_id = coord_id and role_id = role_coord
  );
  update public.user_roles set status = 'ACTIVE', updated_at = now()
  where user_id = coord_id and role_id = role_coord;

  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select fac_id, role_fac, 'ACTIVE', gsa_id
  where not exists (
    select 1 from public.user_roles where user_id = fac_id and role_id = role_fac
  );
  update public.user_roles set status = 'ACTIVE', updated_at = now()
  where user_id = fac_id and role_id = role_fac;

  insert into public.user_roles (user_id, role_id, status, assigned_by)
  select stu_id, role_stu, 'ACTIVE', gsa_id
  where not exists (
    select 1 from public.user_roles where user_id = stu_id and role_id = role_stu
  );
  update public.user_roles set status = 'ACTIVE', updated_at = now()
  where user_id = stu_id and role_id = role_stu;

  insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
  select inst, uid, 'ACADEMICS', 'ACTIVE', gsa_id
  from (values (admin_id), (coord_id), (fac_id), (stu_id)) as ids(uid)
  on conflict (user_id, module) do update
    set status = 'ACTIVE', updated_at = now(), granted_by = excluded.granted_by;

  insert into public.user_campus_access (
    institution_id, user_id, campus_id, status, assigned_by
  )
  select inst, uid, must_id, 'ACTIVE', gsa_id
  from (values (admin_id), (coord_id), (fac_id)) as ids(uid)
  where not exists (
    select 1 from public.user_campus_access access_row
    where access_row.user_id = uid and access_row.status = 'ACTIVE'
  );

  if exists (
    select 1 from public.user_campus_access access_row
    where access_row.user_id in (admin_id, coord_id, fac_id)
      and access_row.status = 'ACTIVE'
      and access_row.campus_id is distinct from must_id
  ) or (
    select count(*) from public.user_campus_access access_row
    where access_row.user_id in (admin_id, coord_id, fac_id)
      and access_row.status = 'ACTIVE'
  ) <> 3 then
    raise exception 'MUST_QA_CAMPUS_GRANT_CONFLICT';
  end if;

  delete from public.user_campus_access where user_id = stu_id;

  select p.id into prog_id
  from public.programmes p
  where p.institution_id = inst and p.status = 'ACTIVE' and p.code = 'MBA'
  limit 1;
  if prog_id is null then
    select p.id into prog_id
    from public.programmes p
    where p.institution_id = inst and p.status = 'ACTIVE'
    order by p.created_at
    limit 1;
  end if;
  if prog_id is null then
    raise exception 'MUST_QA_PROGRAMME_MISSING';
  end if;

  select s.id into sem_id
  from public.semesters s
  where s.programme_id = prog_id and s.institution_id = inst and s.status = 'ACTIVE'
  order by s.sequence_no
  limit 1;
  if sem_id is null then
    raise exception 'MUST_QA_SEMESTER_MISSING';
  end if;

  select sub.id into sub_id
  from public.subjects sub
  where sub.programme_id = prog_id
    and sub.institution_id = inst
    and sub.status = 'ACTIVE'
    and sub.semester_id = sem_id
  order by sub.code
  limit 1;
  if sub_id is null then
    select sub.id into sub_id
    from public.subjects sub
    where sub.programme_id = prog_id and sub.institution_id = inst and sub.status = 'ACTIVE'
    order by sub.code
    limit 1;
  end if;
  if sub_id is null then
    raise exception 'MUST_QA_SUBJECT_MISSING';
  end if;

  select ay.id into year_id
  from public.academic_years ay
  where ay.institution_id = inst and ay.status = 'ACTIVE'
  order by ay.starts_on desc
  limit 1;

  insert into public.batches (
    institution_id, programme_id, academic_year_id, campus_id, name, code, status, created_by, updated_by
  )
  select inst, prog_id, year_id, must_id, 'MUST QA Batch', 'MUST_QA_BATCH', 'ACTIVE', gsa_id, gsa_id
  where not exists (
    select 1 from public.batches
    where institution_id = inst and programme_id = prog_id and code = 'MUST_QA_BATCH'
  );
  select id into batch_id
  from public.batches
  where institution_id = inst and programme_id = prog_id and code = 'MUST_QA_BATCH' and status = 'ACTIVE';
  if batch_id is null or (select campus_id from public.batches where id = batch_id) is distinct from must_id then
    raise exception 'MUST_QA_BATCH_CONFLICT';
  end if;

  insert into public.sections (
    institution_id, batch_id, semester_id, campus_id, name, code, status, created_by, updated_by
  )
  select inst, batch_id, sem_id, must_id, 'MUST QA Section', 'MUST_QA_SEC', 'ACTIVE', gsa_id, gsa_id
  where not exists (
    select 1 from public.sections
    where institution_id = inst and campus_id = must_id and code = 'MUST_QA_SEC'
  );
  select id into sec_id
  from public.sections
  where institution_id = inst and campus_id = must_id and code = 'MUST_QA_SEC' and status = 'ACTIVE';
  if sec_id is null then
    raise exception 'MUST_QA_SECTION_MISSING';
  end if;

  if exists (
    select 1 from public.faculty_profiles
    where institution_id = inst
      and lower(btrim(employee_id)) = 'must-qa-fac-1'
      and user_id is distinct from fac_id
  ) then
    raise exception 'MUST_QA_FACULTY_IDENTITY_CONFLICT';
  end if;

  insert into public.faculty_profiles (
    institution_id, user_id, employee_id, full_name, official_email, department, designation, status, created_by, updated_by
  )
  select inst, fac_id, 'MUST-QA-FAC-1', 'DEV UI MUST Academics Faculty', ${sqlLit(FACULTY_EMAIL)},
    'Academics', 'Faculty', 'ACTIVE', gsa_id, gsa_id
  where not exists (select 1 from public.faculty_profiles where user_id = fac_id);
  update public.faculty_profiles
  set status = 'ACTIVE', full_name = 'DEV UI MUST Academics Faculty', updated_by = gsa_id, updated_at = now()
  where user_id = fac_id;
  select id into fp_id from public.faculty_profiles where user_id = fac_id and status = 'ACTIVE';
  if fp_id is null then
    raise exception 'MUST_QA_FACULTY_PROFILE_MISSING';
  end if;
  if (select count(*) from public.faculty_profiles where user_id = fac_id) <> 1 then
    raise exception 'MUST_QA_FACULTY_PROFILE_COUNT';
  end if;

  if exists (
    select 1 from public.faculty_assignments
    where faculty_profile_id = fp_id
      and status = 'ACTIVE'
      and (section_id is distinct from sec_id or subject_id is distinct from sub_id)
  ) then
    raise exception 'MUST_QA_MAPPING_CONFLICT';
  end if;
  insert into public.faculty_assignments (
    institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id,
    status, effective_from, created_by
  )
  select inst, fp_id, sub_id, prog_id, batch_id, sem_id, sec_id, 'ACTIVE', current_date, gsa_id
  where not exists (
    select 1 from public.faculty_assignments
    where faculty_profile_id = fp_id and section_id = sec_id and subject_id = sub_id and status = 'ACTIVE'
  );

  select ur.id into ur_id
  from public.user_roles ur
  where ur.user_id = coord_id and ur.role_id = role_coord and ur.status = 'ACTIVE';
  if ur_id is null then
    raise exception 'MUST_QA_COORDINATOR_ROLE_MISSING';
  end if;
  if exists (
    select 1 from public.user_role_scopes
    where user_role_id = ur_id and section_id is distinct from sec_id
  ) then
    raise exception 'MUST_QA_SCOPE_CONFLICT';
  end if;
  insert into public.user_role_scopes (user_role_id, programme_id, batch_id, semester_id, section_id)
  select ur_id, prog_id, batch_id, sem_id, sec_id
  where not exists (
    select 1 from public.user_role_scopes where user_role_id = ur_id and section_id = sec_id
  );

  if exists (
    select 1 from public.student_profiles
    where institution_id = inst
      and lower(btrim(register_number)) = 'must-qa-stu-1'
      and user_id is distinct from stu_id
  ) then
    raise exception 'MUST_QA_STUDENT_IDENTITY_CONFLICT';
  end if;

  insert into public.student_profiles (
    institution_id, user_id, register_number, full_name, official_email, status, current_campus_id, created_by, updated_by
  )
  select inst, stu_id, 'MUST-QA-STU-1', 'DEV UI MUST Academics Student', ${sqlLit(STUDENT_EMAIL)},
    'ACTIVE', must_id, gsa_id, gsa_id
  where not exists (select 1 from public.student_profiles where user_id = stu_id);
  select id, current_campus_id into sp_id, grant_campus
  from public.student_profiles
  where user_id = stu_id;
  if sp_id is null then
    raise exception 'MUST_QA_STUDENT_PROFILE_MISSING';
  end if;
  if grant_campus is distinct from must_id then
    raise exception 'MUST_QA_STUDENT_CAMPUS_CONFLICT';
  end if;
  if (select count(*) from public.student_profiles where user_id = stu_id) <> 1 then
    raise exception 'MUST_QA_STUDENT_PROFILE_COUNT';
  end if;
  update public.student_profiles
  set status = 'ACTIVE', full_name = 'DEV UI MUST Academics Student', updated_by = gsa_id, updated_at = now()
  where id = sp_id and current_campus_id = must_id;

  if exists (
    select 1 from public.student_academic_enrolments
    where student_profile_id = sp_id and status = 'ACTIVE' and section_id is distinct from sec_id
  ) then
    raise exception 'MUST_QA_ENROLMENT_CONFLICT';
  end if;
  insert into public.student_academic_enrolments (
    institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id,
    status, effective_from, created_by
  )
  select inst, sp_id, prog_id, batch_id, sem_id, sec_id, 'ACTIVE', current_date, gsa_id
  where not exists (
    select 1 from public.student_academic_enrolments
    where student_profile_id = sp_id and status = 'ACTIVE'
  );

  select h.id into v_house_id
  from public.academic_houses h
  where h.institution_id = inst
    and h.campus_id = must_id
    and h.status = 'ACTIVE'
    and not exists (
      select 1 from public.academic_house_mentor_assignments mentor
      where mentor.house_id = h.id
        and mentor.status = 'ACTIVE'
        and mentor.faculty_user_id is distinct from fac_id
    )
  order by h.display_order, h.code
  limit 1;
  if v_house_id is null then
    select assignment.house_id into v_house_id
    from public.student_house_assignments assignment
    join public.academic_houses house on house.id = assignment.house_id
    where assignment.student_profile_id = sp_id
      and assignment.status = 'ACTIVE'
      and house.campus_id = must_id;
  end if;
  if v_house_id is null then
    raise exception 'MUST_QA_HOUSE_UNAVAILABLE';
  end if;

  if exists (
    select 1 from public.student_house_assignments assignment
    where assignment.student_profile_id = sp_id
      and assignment.status = 'ACTIVE'
      and assignment.house_id is distinct from v_house_id
  ) then
    raise exception 'MUST_QA_HOUSE_CONFLICT';
  end if;
  insert into public.student_house_assignments (
    institution_id, student_profile_id, house_id, status, assigned_by
  )
  select inst, sp_id, v_house_id, 'ACTIVE', gsa_id
  where not exists (
    select 1 from public.student_house_assignments assignment
    where assignment.student_profile_id = sp_id and assignment.status = 'ACTIVE'
  );

  if exists (
    select 1 from public.section_class_teacher_assignments
    where section_id = sec_id and status = 'ACTIVE' and faculty_user_id is distinct from fac_id
  ) then
    raise exception 'MUST_QA_CLASS_TEACHER_CONFLICT';
  end if;
  insert into public.section_class_teacher_assignments (
    institution_id, section_id, faculty_user_id, status, assigned_by
  )
  select inst, sec_id, fac_id, 'ACTIVE', gsa_id
  where not exists (
    select 1 from public.section_class_teacher_assignments
    where section_id = sec_id and status = 'ACTIVE'
  );

  if exists (
    select 1 from public.academic_house_mentor_assignments mentor
    where mentor.house_id = v_house_id
      and mentor.status = 'ACTIVE'
      and mentor.faculty_user_id is distinct from fac_id
  ) then
    raise exception 'MUST_QA_MENTOR_CONFLICT';
  end if;
  insert into public.academic_house_mentor_assignments (
    institution_id, house_id, faculty_user_id, status, assigned_by
  )
  select inst, v_house_id, fac_id, 'ACTIVE', gsa_id
  where not exists (
    select 1 from public.academic_house_mentor_assignments mentor
    where mentor.house_id = v_house_id and mentor.status = 'ACTIVE'
  );

  if exists (
    select 1 from public.placement_student_qualifications
    where institution_id = inst
      and student_id = sp_id
      and campus_id is not null
      and campus_id is distinct from must_id
  ) then
    raise exception 'MUST_QA_PLACEMENT_CAMPUS_CONFLICT';
  end if;
  insert into public.placement_student_qualifications (
    institution_id, student_id, campus, campus_id, provenance, created_by, updated_by
  )
  select inst, sp_id, 'MUST', must_id, 'ACADEMICS_FETCH', gsa_id, gsa_id
  where not exists (
    select 1 from public.placement_student_qualifications
    where institution_id = inst and student_id = sp_id
  );
  update public.placement_student_qualifications
  set campus = 'MUST', campus_id = must_id, updated_by = gsa_id, updated_at = now()
  where institution_id = inst and student_id = sp_id and (campus_id is null or campus_id = must_id);
  perform public.resolve_placement_journey_identity(inst, sp_id);

  if (select count(*) from auth.users where id in (admin_id, coord_id, fac_id, stu_id)) <> 4 then
    raise exception 'MUST_QA_AUTH_USER_COUNT';
  end if;
  if (select count(*) from public.users where id in (admin_id, coord_id, fac_id, stu_id)) <> 4 then
    raise exception 'MUST_QA_APP_USER_COUNT';
  end if;
  if (select count(*) from public.student_profiles where id = sp_id) <> 1 then
    raise exception 'MUST_QA_STUDENT_PROFILE_COUNT';
  end if;
  if (select count(*) from public.user_campus_access where user_id = stu_id) <> 0 then
    raise exception 'MUST_QA_STUDENT_GRANT';
  end if;
  if (
    select count(*) from public.placement_student_identities
    where institution_id = inst and (id = sp_id or student_profile_id = sp_id)
  ) <> 1 then
    raise exception 'MUST_QA_IDENTITY_COUNT';
  end if;
  if (
    select count(*) from public.placement_student_qualifications
    where institution_id = inst and student_id = sp_id
  ) <> 1 then
    raise exception 'MUST_QA_QUALIFICATION_COUNT';
  end if;

  if exists (
    select 1
    from public.user_campus_access access_row
    join auth.users account on account.id = access_row.user_id
    join public.campuses campus on campus.id = access_row.campus_id
    where lower(account.email) in (
      'academics-admin-ui@issm.test',
      'academics-coordinator-ui@issm.test',
      'academics-faculty-ui@issm.test'
    )
      and access_row.status = 'ACTIVE'
      and campus.code is distinct from 'ALU'
  ) then
    raise exception 'ALU_CAMPUS_GRANT_CHANGED';
  end if;
  if exists (
    select 1
    from public.student_profiles profile
    join auth.users account on account.id = profile.user_id
    left join public.campuses campus on campus.id = profile.current_campus_id
    where lower(account.email) = 'academics-student-ui@issm.test'
      and campus.code is distinct from 'ALU'
  ) then
    raise exception 'ALU_STUDENT_CAMPUS_CHANGED';
  end if;
end $$;
`;
}

function summarySql() {
  return `
select jsonb_build_object(
  'must_id', must_campus.id,
  'alu_id', alu_campus.id,
  'programme_code', programme.code,
  'semester_name', semester.name,
  'subject_code', subject.code,
  'batch_id', batch.id,
  'batch_code', batch.code,
  'section_id', section.id,
  'section_code', section.code,
  'house_id', house.id,
  'house_code', house.code,
  'student_campus_code', student_campus.code,
  'auth_users', (
    select count(*) from auth.users
    where lower(email) in (
      ${sqlLit(ADMIN_EMAIL)}, ${sqlLit(COORD_EMAIL)}, ${sqlLit(FACULTY_EMAIL)}, ${sqlLit(STUDENT_EMAIL)}
    )
  ),
  'app_users', (
    select count(*) from public.users users
    join auth.users account on account.id = users.id
    where lower(account.email) in (
      ${sqlLit(ADMIN_EMAIL)}, ${sqlLit(COORD_EMAIL)}, ${sqlLit(FACULTY_EMAIL)}, ${sqlLit(STUDENT_EMAIL)}
    )
  ),
  'student_profiles', (
    select count(*) from public.student_profiles profile
    join auth.users account on account.id = profile.user_id
    where lower(account.email) = ${sqlLit(STUDENT_EMAIL)}
  ),
  'student_grants', (
    select count(*) from public.user_campus_access access_row
    join auth.users account on account.id = access_row.user_id
    where lower(account.email) = ${sqlLit(STUDENT_EMAIL)}
  ),
  'staff_must_grants', (
    select count(*) from public.user_campus_access access_row
    join auth.users account on account.id = access_row.user_id
    join public.campuses campus on campus.id = access_row.campus_id
    where lower(account.email) in (${sqlLit(ADMIN_EMAIL)}, ${sqlLit(COORD_EMAIL)}, ${sqlLit(FACULTY_EMAIL)})
      and access_row.status = 'ACTIVE'
      and campus.code = 'MUST'
  ),
  'faculty_profiles', (
    select count(*) from public.faculty_profiles profile
    join auth.users account on account.id = profile.user_id
    where lower(account.email) = ${sqlLit(FACULTY_EMAIL)}
  ),
  'faculty_mappings', (
    select count(*) from public.faculty_assignments assignment
    join public.faculty_profiles profile on profile.id = assignment.faculty_profile_id
    join public.sections section_row on section_row.id = assignment.section_id
    where profile.user_id = (select id from auth.users where lower(email) = ${sqlLit(FACULTY_EMAIL)})
      and assignment.status = 'ACTIVE'
      and section_row.code = 'MUST_QA_SEC'
  ),
  'enrolments', (
    select count(*) from public.student_academic_enrolments enrolment
    join public.student_profiles profile on profile.id = enrolment.student_profile_id
    join public.sections section_row on section_row.id = enrolment.section_id
    where profile.user_id = (select id from auth.users where lower(email) = ${sqlLit(STUDENT_EMAIL)})
      and enrolment.status = 'ACTIVE'
      and section_row.code = 'MUST_QA_SEC'
  ),
  'house_assignments', (
    select count(*) from public.student_house_assignments assignment
    join public.student_profiles profile on profile.id = assignment.student_profile_id
    where profile.user_id = (select id from auth.users where lower(email) = ${sqlLit(STUDENT_EMAIL)})
      and assignment.status = 'ACTIVE'
      and assignment.house_id = house.id
  ),
  'class_teacher', exists (
    select 1 from public.section_class_teacher_assignments teacher
    where teacher.section_id = section.id
      and teacher.status = 'ACTIVE'
      and teacher.faculty_user_id = (select id from auth.users where lower(email) = ${sqlLit(FACULTY_EMAIL)})
  ),
  'house_mentor', exists (
    select 1 from public.academic_house_mentor_assignments mentor
    where mentor.house_id = house.id
      and mentor.status = 'ACTIVE'
      and mentor.faculty_user_id = (select id from auth.users where lower(email) = ${sqlLit(FACULTY_EMAIL)})
  ),
  'coordinator_scope', exists (
    select 1
    from public.user_role_scopes scope
    join public.user_roles user_role on user_role.id = scope.user_role_id
    join public.roles role on role.id = user_role.role_id
    where user_role.user_id = (select id from auth.users where lower(email) = ${sqlLit(COORD_EMAIL)})
      and user_role.status = 'ACTIVE'
      and role.code = 'FACULTY_COORDINATOR'
      and scope.section_id = section.id
      and scope.batch_id = batch.id
      and scope.programme_id = programme.id
      and scope.semester_id = semester.id
  ),
  'placement_identities', (
    select count(*) from public.placement_student_identities journey
    join public.student_profiles profile on profile.id = journey.student_profile_id
    where profile.user_id = (select id from auth.users where lower(email) = ${sqlLit(STUDENT_EMAIL)})
  ),
  'placement_qualifications', (
    select count(*) from public.placement_student_qualifications qualification
    join public.student_profiles profile on profile.id = qualification.student_id
    where profile.user_id = (select id from auth.users where lower(email) = ${sqlLit(STUDENT_EMAIL)})
  ),
  'enrolment_batch_id', enrolment.batch_id,
  'enrolment_semester_id', enrolment.semester_id,
  'enrolment_section_id', enrolment.section_id,
  'alu_section_id', (
    select alu_section.id from public.sections alu_section
    where alu_section.campus_id = alu_campus.id and alu_section.status = 'ACTIVE'
    order by alu_section.created_at
    limit 1
  ),
  'alu_staff_still_alu', (
    select count(*) from public.user_campus_access access_row
    join auth.users account on account.id = access_row.user_id
    join public.campuses campus on campus.id = access_row.campus_id
    where lower(account.email) in (
      'academics-admin-ui@issm.test',
      'academics-coordinator-ui@issm.test',
      'academics-faculty-ui@issm.test'
    )
      and access_row.status = 'ACTIVE'
      and campus.code = 'ALU'
  ),
  'alu_student_still_alu', exists (
    select 1
    from public.student_profiles profile
    join auth.users account on account.id = profile.user_id
    join public.campuses campus on campus.id = profile.current_campus_id
    where lower(account.email) = 'academics-student-ui@issm.test'
      and campus.code = 'ALU'
  )
) as summary
from public.campuses must_campus
join public.campuses alu_campus on alu_campus.code = 'ALU' and alu_campus.status = 'ACTIVE'
join public.sections section on section.code = 'MUST_QA_SEC' and section.campus_id = must_campus.id and section.status = 'ACTIVE'
join public.batches batch on batch.id = section.batch_id
join public.programmes programme on programme.id = batch.programme_id
join public.semesters semester on semester.id = section.semester_id
join public.student_profiles student_profile
  on student_profile.user_id = (select id from auth.users where lower(email) = ${sqlLit(STUDENT_EMAIL)})
join public.campuses student_campus on student_campus.id = student_profile.current_campus_id
join public.student_academic_enrolments enrolment
  on enrolment.student_profile_id = student_profile.id and enrolment.status = 'ACTIVE'
join public.student_house_assignments house_assignment
  on house_assignment.student_profile_id = student_profile.id and house_assignment.status = 'ACTIVE'
join public.academic_houses house on house.id = house_assignment.house_id
join public.faculty_assignments mapping
  on mapping.section_id = section.id and mapping.status = 'ACTIVE'
join public.subjects subject on subject.id = mapping.subject_id
where must_campus.code = 'MUST' and must_campus.status = 'ACTIVE';
`;
}

async function querySql(pat, query, secrets) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`query_http_${res.status}:${redact(text, secrets).slice(0, 500)}`);
  }
  return JSON.parse(text);
}

async function signIn(url, apiKey, email, password) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) {
    return { ok: false, status: res.status };
  }
  const body = await res.json();
  if (!body.access_token) return { ok: false, status: res.status };
  return { ok: true, token: body.access_token };
}

async function rest(url, apiKey, token, method, resource, body) {
  const res = await fetch(`${url}/rest/v1/${resource}`, {
    method,
    headers: {
      apikey: apiKey,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
      Prefer: "count=exact",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  return { status: res.status, body: parsed };
}

function rowsOf(result) {
  return Array.isArray(result.body) ? result.body : [];
}

function campusOnly(rows, campusId) {
  return rows.length > 0 && rows.every((row) => row.current_campus_id === campusId || row.campus_id === campusId);
}

async function verifySession(url, apiKey, token, summary, role) {
  const checks = [];
  const students = await rest(
    url,
    apiKey,
    token,
    "GET",
    "student_profiles?select=register_number,current_campus_id&status=eq.ACTIVE",
  );
  const sections = await rest(url, apiKey, token, "GET", "sections?select=code,campus_id&status=eq.ACTIVE");
  const houses = await rest(url, apiKey, token, "GET", "academic_houses?select=code,campus_id&status=eq.ACTIVE");
  const faculty = await rest(url, apiKey, token, "GET", "faculty_profiles?select=employee_id&status=eq.ACTIVE");
  const aluStudents = await rest(
    url,
    apiKey,
    token,
    "GET",
    `student_profiles?select=id&current_campus_id=eq.${summary.alu_id}`,
  );
  const aluSection = summary.alu_section_id
    ? await rest(url, apiKey, token, "GET", `sections?select=id&id=eq.${summary.alu_section_id}`)
    : { status: 200, body: [] };
  const rpcMust = await rest(url, apiKey, token, "POST", "rpc/list_faculty_mapping_options", {
    p_campus_id: summary.must_id,
  });
  const rpcAlu = await rest(url, apiKey, token, "POST", "rpc/list_faculty_mapping_options", {
    p_campus_id: summary.alu_id,
  });

  const studentRows = rowsOf(students);
  const sectionRows = rowsOf(sections);
  const houseRows = rowsOf(houses);
  const facultyRows = rowsOf(faculty);
  const deniedAlu =
    students.status === 200 &&
    aluStudents.status === 200 &&
    rowsOf(aluStudents).length === 0 &&
    aluSection.status === 200 &&
    rowsOf(aluSection).length === 0 &&
    studentRows.every((row) => row.current_campus_id !== summary.alu_id);
  const rpcDenied = rpcAlu.status === 200 && Array.isArray(rpcAlu.body) && rpcAlu.body.length === 0;

  if (role === "admin") {
    checks.push(["admin_login", true]);
    checks.push(["admin_students_must", students.status === 200 && campusOnly(studentRows, summary.must_id) && studentRows.some((row) => row.register_number === "MUST-QA-STU-1")]);
    checks.push(["admin_section_must", sections.status === 200 && sectionRows.some((row) => row.code === "MUST_QA_SEC" && row.campus_id === summary.must_id) && sectionRows.every((row) => row.campus_id === summary.must_id)]);
    checks.push(["admin_houses_must", houses.status === 200 && houseRows.some((row) => row.code === summary.house_code && row.campus_id === summary.must_id) && houseRows.every((row) => row.campus_id === summary.must_id)]);
    checks.push(["admin_faculty_must", faculty.status === 200 && facultyRows.some((row) => row.employee_id === "MUST-QA-FAC-1")]);
    checks.push(["admin_alu_denied", deniedAlu]);
    checks.push(["admin_rpc_must", rpcMust.status === 200 && Array.isArray(rpcMust.body) && rpcMust.body.some((row) => row.employee_id === "MUST-QA-FAC-1")]);
    checks.push(["admin_rpc_alu_denied", rpcDenied]);
  }

  if (role === "coordinator") {
    checks.push(["coordinator_login", true]);
    checks.push(["coordinator_students_must", students.status === 200 && campusOnly(studentRows, summary.must_id) && studentRows.some((row) => row.register_number === "MUST-QA-STU-1")]);
    checks.push(["coordinator_section_must", sections.status === 200 && sectionRows.some((row) => row.code === "MUST_QA_SEC" && row.campus_id === summary.must_id) && sectionRows.every((row) => row.campus_id === summary.must_id)]);
    checks.push(["coordinator_alu_denied", deniedAlu]);
    checks.push(["coordinator_rpc_must", rpcMust.status === 200 && Array.isArray(rpcMust.body) && rpcMust.body.some((row) => row.employee_id === "MUST-QA-FAC-1")]);
    checks.push(["coordinator_rpc_alu_denied", rpcDenied]);
  }

  if (role === "faculty") {
    checks.push(["faculty_login", true]);
    checks.push(["faculty_student_must", students.status === 200 && campusOnly(studentRows, summary.must_id) && studentRows.some((row) => row.register_number === "MUST-QA-STU-1")]);
    checks.push(["faculty_alu_denied", deniedAlu]);
    checks.push(["faculty_rpc_alu_denied", rpcDenied]);
  }

  if (role === "student") {
    const enrolments = await rest(
      url,
      apiKey,
      token,
      "GET",
      "student_academic_enrolments?select=batch_id,semester_id,section_id,status&status=eq.ACTIVE",
    );
    const houseAssignments = await rest(
      url,
      apiKey,
      token,
      "GET",
      "student_house_assignments?select=house_id,status&status=eq.ACTIVE",
    );
    const grants = await rest(url, apiKey, token, "GET", "user_campus_access?select=id");
    const enrolmentRows = rowsOf(enrolments);
    const houseAssignmentRows = rowsOf(houseAssignments);
    checks.push(["student_login", true]);
    checks.push(["student_profile_must", students.status === 200 && studentRows.length === 1 && studentRows[0].register_number === "MUST-QA-STU-1" && studentRows[0].current_campus_id === summary.must_id]);
    checks.push(["student_enrolment", enrolments.status === 200 && enrolmentRows.length === 1 && enrolmentRows[0].batch_id === summary.enrolment_batch_id && enrolmentRows[0].semester_id === summary.enrolment_semester_id && enrolmentRows[0].section_id === summary.enrolment_section_id]);
    checks.push(["student_house", houseAssignments.status === 200 && houseAssignmentRows.length === 1 && houseAssignmentRows[0].house_id === summary.house_id]);
    checks.push(["student_no_grant", grants.status !== 200 || rowsOf(grants).length === 0]);
    checks.push(["student_alu_denied", deniedAlu]);
  }

  return checks;
}

async function main() {
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const env = { ...loadEnvFile(ENV_FILE), ...loadEnvFile(IDENTITIES_ENV_FILE) };
  const pat = env.SUPABASE_ACCESS_TOKEN;
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const apiKey =
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY;
  if (!pat) throw new Error("SUPABASE_ACCESS_TOKEN is missing");
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is missing");
  if (!apiKey) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing");
  assertDevProject(url);

  const identities = IDENTITIES.map((identity) => {
    const existing = env[identity.envPassword];
    const password = existing && existing.length >= 16 ? existing : randomBytes(24).toString("base64url");
    return { ...identity, password };
  });
  const secrets = [pat, apiKey, ...identities.map((identity) => identity.password)];
  const updates = {};
  for (const identity of identities) {
    updates[identity.envEmail] = identity.email;
    updates[identity.envPassword] = identity.password;
  }
  upsertIdentityKeys(updates);
  stripIdentityKeysFromRuntimeEnv(Object.keys(updates));

  await querySql(pat, buildFixtureSql(identities), secrets);
  const summaryRows = await querySql(pat, summarySql(), secrets);
  const summary = summaryRows?.[0]?.summary;
  if (!summary) throw new Error("MUST_QA_SUMMARY_MISSING");

  const structural = [
    ["one_auth_user_set", Number(summary.auth_users) === 4],
    ["one_app_user_set", Number(summary.app_users) === 4],
    ["one_student_profile", Number(summary.student_profiles) === 1],
    ["student_grants", Number(summary.student_grants) === 0],
    ["staff_must_grants", Number(summary.staff_must_grants) === 3],
    ["one_faculty_profile", Number(summary.faculty_profiles) === 1],
    ["faculty_mapping", Number(summary.faculty_mappings) === 1],
    ["student_enrolment", Number(summary.enrolments) === 1],
    ["house_assignment", Number(summary.house_assignments) === 1],
    ["class_teacher", summary.class_teacher === true],
    ["house_mentor", summary.house_mentor === true],
    ["coordinator_scope", summary.coordinator_scope === true],
    ["one_placement_identity", Number(summary.placement_identities) === 1 && Number(summary.placement_qualifications) === 1],
    ["student_campus", summary.student_campus_code === "MUST"],
    ["batch", summary.batch_code === "MUST_QA_BATCH"],
    ["section", summary.section_code === "MUST_QA_SEC"],
    ["alu_staff_unchanged", Number(summary.alu_staff_still_alu) === 3],
    ["alu_student_unchanged", summary.alu_student_still_alu === true],
  ];

  const headerSource = readFileSync(path.join(ROOT, "src/lib/campus/view-context.ts"), "utf8");
  structural.push(["header_contract", headerSource.includes('if (code === "MUST") return "MALAYSIAN CAMPUS";')]);

  const failed = [];
  console.log(`reused_programme=${summary.programme_code}`);
  console.log(`reused_semester=${summary.semester_name}`);
  console.log(`reused_subject=${summary.subject_code}`);
  console.log(`must_batch=${summary.batch_code}`);
  console.log(`must_section=${summary.section_code}`);
  console.log(`must_house=${summary.house_code}`);
  for (const [name, ok] of structural) {
    console.log(`${name}=${ok ? "PASS" : "FAIL"}`);
    if (!ok) failed.push(name);
  }

  for (const identity of identities) {
    const session = await signIn(url, apiKey, identity.email, identity.password);
    if (!session.ok) {
      console.log(`${identity.label}_login=FAIL`);
      failed.push(`${identity.label}_login`);
      continue;
    }
    const checks = await verifySession(url, apiKey, session.token, summary, identity.label);
    for (const [name, ok] of checks) {
      console.log(`${name}=${ok ? "PASS" : "FAIL"}`);
      if (!ok) failed.push(name);
    }
  }

  if (failed.length > 0) {
    throw new Error(`MUST_QA_CHECKS_FAILED:${failed.join(",")}`);
  }
  console.log("must_qa_fixture=PASS");
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : "MUST_QA_FAILED";
  console.error(message.split("\n")[0].slice(0, 500));
  process.exit(1);
});
