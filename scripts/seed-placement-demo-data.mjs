/**
 * P-DEMO — idempotent DEVELOPMENT-ONLY Placement demo data seed.
 *
 * Usage:
 *   npm run placements:demo-seed
 *
 * Safety:
 *   - Refuses unless NEXT_PUBLIC_SUPABASE_URL host contains ulfpefapjpglqrqbmgxp
 *     OR ISSM_ALLOW_DEV_PROVISION=1
 *   - Uses DEMO_* codes only; does not touch production-looking masters
 *   - Does not print passwords
 *
 * Requires: SUPABASE_ACCESS_TOKEN, NEXT_PUBLIC_SUPABASE_URL (from .env.local)
 */

import { existsSync, readFileSync } from "node:fs";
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
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function required(name, map) {
  const value = process.env[name] ?? map[name];
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

function assertDevProjectAllowed(supabaseUrl) {
  let host = "";
  try {
    host = new URL(supabaseUrl).hostname;
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL is not a valid URL");
  }
  if (host.includes(PROJECT_REF)) return;
  if (process.env.ISSM_ALLOW_DEV_PROVISION === "1") return;
  throw new Error(
    `refused: NEXT_PUBLIC_SUPABASE_URL host must contain ${PROJECT_REF} (or set ISSM_ALLOW_DEV_PROVISION=1)`,
  );
}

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
    throw new Error(`sql_http_${res.status}:${text.slice(0, 400)}`);
  }
}

function buildDemoSql() {
  return `
-- P-DEMO Placement synthetic data (idempotent). Codes prefixed DEMO_.
do $$
declare
  inst uuid;
  actor uuid;
  prog_a uuid;
  batch_a uuid;
  sem_a uuid;
  sec_a uuid;
  stu_user uuid;
  stu_profile uuid;
  stu_b_user uuid;
  stu_b_profile uuid;
  c_nova uuid;
  c_orbit uuid;
  c_helix uuid;
  d_open uuid;
  d_progress uuid;
  d_done uuid;
  rule_open uuid;
  rule_progress uuid;
  rule_done uuid;
  gen_open uuid;
  gen_progress uuid;
  gen_done uuid;
  reg_progress uuid;
begin
  select id into inst from public.institutions where short_name = 'ISSM' order by created_at asc limit 1;
  if inst is null then
    raise exception 'ISSM institution missing';
  end if;

  update public.institutions
  set timezone = coalesce(nullif(btrim(timezone), ''), 'Asia/Kolkata')
  where id = inst;

  select u.id into actor
  from auth.users au
  join public.users u on u.id = au.id
  where lower(au.email) in ('placements-admin-ui@issm.test', 'gsa-ui@issm.test', 'security-gsa@issm.test')
  order by case lower(au.email)
    when 'placements-admin-ui@issm.test' then 1
    when 'gsa-ui@issm.test' then 2
    else 3
  end
  limit 1;

  select id into prog_a from public.programmes where code = 'TEST_PA' and institution_id = inst;
  select id into batch_a from public.batches where programme_id = prog_a and name = 'TEST_BATCH_A';
  select id into sem_a from public.semesters where programme_id = prog_a and name = 'TEST_SEMESTER_1';
  select id into sec_a from public.sections where batch_id = batch_a and name = 'TEST_SECTION_A';

  -- Demo Placement Student profile + enrolment
  select id into stu_user from auth.users where lower(email) = 'placements-student-ui@issm.test';
  if stu_user is not null then
    insert into public.student_profiles (
      institution_id, user_id, register_number, full_name, official_email, status, created_by, updated_by
    )
    select inst, stu_user, 'DEMO-PL-STU-01', 'DEMO Placement Student', 'placements-student-ui@issm.test', 'ACTIVE', actor, actor
    where not exists (select 1 from public.student_profiles where user_id = stu_user);
    select id into stu_profile from public.student_profiles where user_id = stu_user;

    if stu_profile is not null and prog_a is not null and batch_a is not null and sem_a is not null and sec_a is not null then
      insert into public.student_academic_enrolments (
        institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id,
        status, effective_from, created_by
      )
      select inst, stu_profile, prog_a, batch_a, sem_a, sec_a, 'ACTIVE', '2026-01-01', actor
      where not exists (
        select 1 from public.student_academic_enrolments
        where student_profile_id = stu_profile and status = 'ACTIVE'
      );
    end if;
  end if;

  -- Secondary demo student from security fixture (for multi-row eligibility/attendance)
  select id into stu_b_user from auth.users where lower(email) = 'security-student-a@issm.test';
  if stu_b_user is not null then
    select id into stu_b_profile from public.student_profiles where user_id = stu_b_user;
  end if;

  -- Companies
  insert into public.placement_companies (
    institution_id, company_code, company_name, industry, website, status,
    contact_person_name, contact_person_email, internal_notes, created_by, updated_by
  )
  select inst, 'DEMO_NOVA', 'DEMO Nova Systems', 'Information Technology', 'https://demo.nova.example', 'ACTIVE',
    'Demo Contact Nova', 'demo.nova@example.test', 'P-DEMO synthetic company', actor, actor
  where not exists (
    select 1 from public.placement_companies
    where institution_id = inst and lower(btrim(company_code)) = 'demo_nova'
  );

  insert into public.placement_companies (
    institution_id, company_code, company_name, industry, website, status,
    contact_person_name, contact_person_email, internal_notes, created_by, updated_by
  )
  select inst, 'DEMO_ORBIT', 'DEMO Orbit Analytics', 'Analytics', 'https://demo.orbit.example', 'ACTIVE',
    'Demo Contact Orbit', 'demo.orbit@example.test', 'P-DEMO synthetic company', actor, actor
  where not exists (
    select 1 from public.placement_companies
    where institution_id = inst and lower(btrim(company_code)) = 'demo_orbit'
  );

  insert into public.placement_companies (
    institution_id, company_code, company_name, industry, website, status,
    contact_person_name, contact_person_email, internal_notes, created_by, updated_by
  )
  select inst, 'DEMO_HELIX', 'DEMO Helix Labs', 'Biotechnology', 'https://demo.helix.example', 'INACTIVE',
    'Demo Contact Helix', 'demo.helix@example.test', 'P-DEMO archived-style company', actor, actor
  where not exists (
    select 1 from public.placement_companies
    where institution_id = inst and lower(btrim(company_code)) = 'demo_helix'
  );

  select id into c_nova from public.placement_companies where institution_id = inst and company_code = 'DEMO_NOVA';
  select id into c_orbit from public.placement_companies where institution_id = inst and company_code = 'DEMO_ORBIT';
  select id into c_helix from public.placement_companies where institution_id = inst and company_code = 'DEMO_HELIX';

  -- OPEN drive (student-visible)
  insert into public.placement_drives (
    institution_id, company_id, drive_code, title, job_role, job_description,
    employment_type, ctc_min, ctc_max, ctc_currency, job_location, work_mode,
    registration_opens_at, registration_deadline, drive_start_at, drive_end_at,
    status, internal_notes, created_by, updated_by
  )
  select inst, c_nova, 'DEMO_OPEN_2026', 'DEMO Open Campus Drive', 'Software Engineer',
    'Synthetic open drive for manager demo. Eligible students can register.',
    'FULL_TIME', 600000, 900000, 'INR', 'Bengaluru', 'HYBRID',
    now() - interval '2 days', now() + interval '14 days',
    now() + interval '21 days', now() + interval '22 days',
    'OPEN', 'P-DEMO open drive', actor, actor
  where c_nova is not null
    and not exists (
      select 1 from public.placement_drives
      where institution_id = inst and lower(btrim(drive_code)) = 'demo_open_2026'
    );

  -- IN_PROGRESS drive (attendance demo)
  insert into public.placement_drives (
    institution_id, company_id, drive_code, title, job_role, job_description,
    employment_type, ctc_min, ctc_max, ctc_currency, job_location, work_mode,
    registration_opens_at, registration_deadline, drive_start_at, drive_end_at,
    status, internal_notes, created_by, updated_by
  )
  select inst, c_orbit, 'DEMO_LIVE_2026', 'DEMO In-Progress Drive', 'Data Analyst',
    'Synthetic in-progress drive for attendance demonstration.',
    'FULL_TIME', 500000, 750000, 'INR', 'Hyderabad', 'ONSITE',
    now() - interval '20 days', now() - interval '5 days',
    now() - interval '1 day', now() + interval '1 day',
    'IN_PROGRESS', 'P-DEMO in-progress drive', actor, actor
  where c_orbit is not null
    and not exists (
      select 1 from public.placement_drives
      where institution_id = inst and lower(btrim(drive_code)) = 'demo_live_2026'
    );

  -- COMPLETED drive
  insert into public.placement_drives (
    institution_id, company_id, drive_code, title, job_role, job_description,
    employment_type, ctc_min, ctc_max, ctc_currency, job_location, work_mode,
    registration_opens_at, registration_deadline, drive_start_at, drive_end_at,
    status, internal_notes, created_by, updated_by
  )
  select inst, c_orbit, 'DEMO_DONE_2025', 'DEMO Completed Drive', 'Graduate Trainee',
    'Synthetic completed drive for historical list visibility.',
    'FULL_TIME', 400000, 550000, 'INR', 'Chennai', 'ONSITE',
    now() - interval '90 days', now() - interval '60 days',
    now() - interval '45 days', now() - interval '44 days',
    'COMPLETED', 'P-DEMO completed drive', actor, actor
  where c_orbit is not null
    and not exists (
      select 1 from public.placement_drives
      where institution_id = inst and lower(btrim(drive_code)) = 'demo_done_2025'
    );

  select id into d_open from public.placement_drives where institution_id = inst and drive_code = 'DEMO_OPEN_2026';
  select id into d_progress from public.placement_drives where institution_id = inst and drive_code = 'DEMO_LIVE_2026';
  select id into d_done from public.placement_drives where institution_id = inst and drive_code = 'DEMO_DONE_2025';

  -- Eligibility (unrestricted empty arrays) + generation + snapshots for demo students
  if d_open is not null then
    insert into public.placement_eligibility_rules (
      institution_id, drive_id, rule_version, programme_ids, batch_ids, semester_ids, section_ids, specialization_ids, created_by
    )
    select inst, d_open, 1, '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], actor
    where not exists (
      select 1 from public.placement_eligibility_rules where drive_id = d_open and rule_version = 1
    );
    select id into rule_open from public.placement_eligibility_rules where drive_id = d_open and rule_version = 1;

    insert into public.placement_eligibility_generations (
      institution_id, drive_id, rule_id, rule_version, evaluated_at,
      total_evaluated, eligible_count, not_eligible_count, created_by
    )
    select inst, d_open, rule_open, 1, now(),
      (case when stu_profile is not null then 1 else 0 end) + (case when stu_b_profile is not null then 1 else 0 end),
      (case when stu_profile is not null then 1 else 0 end) + (case when stu_b_profile is not null then 1 else 0 end),
      0, actor
    where rule_open is not null
      and not exists (
        select 1 from public.placement_eligibility_generations where drive_id = d_open and rule_version = 1
      );
    select id into gen_open from public.placement_eligibility_generations where drive_id = d_open and rule_version = 1;

    if stu_profile is not null and gen_open is not null then
      insert into public.placement_eligibility_snapshots (
        institution_id, drive_id, student_id, rule_version, eligible, reason_codes,
        criteria_snapshot, academic_snapshot, evaluated_at
      )
      select inst, d_open, stu_profile, 1, true, array['DEMO_ELIGIBLE'],
        '{"source":"P-DEMO"}'::jsonb, '{"source":"P-DEMO"}'::jsonb, now()
      where not exists (
        select 1 from public.placement_eligibility_snapshots
        where drive_id = d_open and student_id = stu_profile and rule_version = 1
      );
    end if;
    if stu_b_profile is not null and gen_open is not null then
      insert into public.placement_eligibility_snapshots (
        institution_id, drive_id, student_id, rule_version, eligible, reason_codes,
        criteria_snapshot, academic_snapshot, evaluated_at
      )
      select inst, d_open, stu_b_profile, 1, true, array['DEMO_ELIGIBLE'],
        '{"source":"P-DEMO"}'::jsonb, '{"source":"P-DEMO"}'::jsonb, now()
      where not exists (
        select 1 from public.placement_eligibility_snapshots
        where drive_id = d_open and student_id = stu_b_profile and rule_version = 1
      );
    end if;
  end if;

  if d_progress is not null then
    insert into public.placement_eligibility_rules (
      institution_id, drive_id, rule_version, programme_ids, batch_ids, semester_ids, section_ids, specialization_ids, created_by
    )
    select inst, d_progress, 1, '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], actor
    where not exists (
      select 1 from public.placement_eligibility_rules where drive_id = d_progress and rule_version = 1
    );
    select id into rule_progress from public.placement_eligibility_rules where drive_id = d_progress and rule_version = 1;

    insert into public.placement_eligibility_generations (
      institution_id, drive_id, rule_id, rule_version, evaluated_at,
      total_evaluated, eligible_count, not_eligible_count, created_by
    )
    select inst, d_progress, rule_progress, 1, now() - interval '10 days',
      (case when stu_profile is not null then 1 else 0 end) + (case when stu_b_profile is not null then 1 else 0 end),
      (case when stu_profile is not null then 1 else 0 end) + (case when stu_b_profile is not null then 1 else 0 end),
      0, actor
    where rule_progress is not null
      and not exists (
        select 1 from public.placement_eligibility_generations where drive_id = d_progress and rule_version = 1
      );
    select id into gen_progress from public.placement_eligibility_generations where drive_id = d_progress and rule_version = 1;

    if stu_profile is not null then
      insert into public.placement_eligibility_snapshots (
        institution_id, drive_id, student_id, rule_version, eligible, reason_codes,
        criteria_snapshot, academic_snapshot, evaluated_at
      )
      select inst, d_progress, stu_profile, 1, true, array['DEMO_ELIGIBLE'],
        '{"source":"P-DEMO"}'::jsonb, '{"source":"P-DEMO"}'::jsonb, now() - interval '10 days'
      where not exists (
        select 1 from public.placement_eligibility_snapshots
        where drive_id = d_progress and student_id = stu_profile and rule_version = 1
      );
    end if;
    if stu_b_profile is not null then
      insert into public.placement_eligibility_snapshots (
        institution_id, drive_id, student_id, rule_version, eligible, reason_codes,
        criteria_snapshot, academic_snapshot, evaluated_at
      )
      select inst, d_progress, stu_b_profile, 1, true, array['DEMO_ELIGIBLE'],
        '{"source":"P-DEMO"}'::jsonb, '{"source":"P-DEMO"}'::jsonb, now() - interval '10 days'
      where not exists (
        select 1 from public.placement_eligibility_snapshots
        where drive_id = d_progress and student_id = stu_b_profile and rule_version = 1
      );
    end if;
  end if;

  if d_done is not null then
    insert into public.placement_eligibility_rules (
      institution_id, drive_id, rule_version, programme_ids, batch_ids, semester_ids, section_ids, specialization_ids, created_by
    )
    select inst, d_done, 1, '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], '{}'::uuid[], actor
    where not exists (
      select 1 from public.placement_eligibility_rules where drive_id = d_done and rule_version = 1
    );
    select id into rule_done from public.placement_eligibility_rules where drive_id = d_done and rule_version = 1;

    insert into public.placement_eligibility_generations (
      institution_id, drive_id, rule_id, rule_version, evaluated_at,
      total_evaluated, eligible_count, not_eligible_count, created_by
    )
    select inst, d_done, rule_done, 1, now() - interval '70 days',
      (case when stu_profile is not null then 1 else 0 end),
      (case when stu_profile is not null then 1 else 0 end),
      0, actor
    where rule_done is not null
      and stu_profile is not null
      and not exists (
        select 1 from public.placement_eligibility_generations where drive_id = d_done and rule_version = 1
      );
    select id into gen_done from public.placement_eligibility_generations where drive_id = d_done and rule_version = 1;

    if stu_profile is not null then
      insert into public.placement_eligibility_snapshots (
        institution_id, drive_id, student_id, rule_version, eligible, reason_codes,
        criteria_snapshot, academic_snapshot, evaluated_at
      )
      select inst, d_done, stu_profile, 1, true, array['DEMO_ELIGIBLE'],
        '{"source":"P-DEMO"}'::jsonb, '{"source":"P-DEMO"}'::jsonb, now() - interval '70 days'
      where not exists (
        select 1 from public.placement_eligibility_snapshots
        where drive_id = d_done and student_id = stu_profile and rule_version = 1
      );
    end if;
  end if;

  -- Registrations
  select id into gen_open from public.placement_eligibility_generations where drive_id = d_open and rule_version = 1;
  select id into gen_progress from public.placement_eligibility_generations where drive_id = d_progress and rule_version = 1;
  select id into gen_done from public.placement_eligibility_generations where drive_id = d_done and rule_version = 1;

  if stu_profile is not null and d_progress is not null and gen_progress is not null then
    insert into public.placement_registrations (
      institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
    )
    select inst, d_progress, stu_profile, gen_progress, 'REGISTERED', now() - interval '8 days'
    where not exists (
      select 1 from public.placement_registrations where drive_id = d_progress and student_id = stu_profile
    );
  end if;

  if stu_b_profile is not null and d_progress is not null and gen_progress is not null then
    insert into public.placement_registrations (
      institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
    )
    select inst, d_progress, stu_b_profile, gen_progress, 'REGISTERED', now() - interval '8 days'
    where not exists (
      select 1 from public.placement_registrations where drive_id = d_progress and student_id = stu_b_profile
    );
  end if;

  if stu_profile is not null and d_done is not null and gen_done is not null then
    insert into public.placement_registrations (
      institution_id, drive_id, student_id, eligibility_generation_id, status, responded_at
    )
    select inst, d_done, stu_profile, gen_done, 'REGISTERED', now() - interval '50 days'
    where not exists (
      select 1 from public.placement_registrations where drive_id = d_done and student_id = stu_profile
    );
  end if;

  -- Leave OPEN drive without registration so student can respond live in demo

  -- Attendance on IN_PROGRESS drive
  select id into reg_progress
  from public.placement_registrations
  where drive_id = d_progress and student_id = stu_profile;

  if reg_progress is not null and actor is not null then
    insert into public.placement_drive_attendance (
      institution_id, drive_id, student_id, registration_id, status, marked_at, marked_by_user_id, remarks
    )
    select inst, d_progress, stu_profile, reg_progress, 'PRESENT', now() - interval '2 hours', actor, 'P-DEMO attendance'
    where not exists (
      select 1 from public.placement_drive_attendance where drive_id = d_progress and student_id = stu_profile
    );
  end if;

  select id into reg_progress
  from public.placement_registrations
  where drive_id = d_progress and student_id = stu_b_profile;

  if reg_progress is not null and actor is not null then
    insert into public.placement_drive_attendance (
      institution_id, drive_id, student_id, registration_id, status, marked_at, marked_by_user_id, remarks
    )
    select inst, d_progress, stu_b_profile, reg_progress, 'ABSENT', now() - interval '1 hour', actor, 'P-DEMO attendance'
    where not exists (
      select 1 from public.placement_drive_attendance where drive_id = d_progress and student_id = stu_b_profile
    );
  end if;

  raise notice 'pdemo_seed_ok companies=% drives_open=% drives_live=% drives_done=% student=%',
    (select count(*) from public.placement_companies where institution_id = inst and company_code like 'DEMO_%'),
    (select count(*) from public.placement_drives where institution_id = inst and drive_code = 'DEMO_OPEN_2026'),
    (select count(*) from public.placement_drives where institution_id = inst and drive_code = 'DEMO_LIVE_2026'),
    (select count(*) from public.placement_drives where institution_id = inst and drive_code = 'DEMO_DONE_2025'),
    (stu_profile is not null);
end $$;
`;
}

async function main() {
  const envMap = loadEnvFile();
  for (const [k, v] of Object.entries(envMap)) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
  const pat = required("SUPABASE_ACCESS_TOKEN", envMap);
  const url = required("NEXT_PUBLIC_SUPABASE_URL", envMap);
  assertDevProjectAllowed(url);

  await applySql(pat, `pdemo_placement_demo_seed_${Date.now()}`, buildDemoSql());
  console.log("placements_demo_seed=OK");
  console.log("phase=P-DEMO");
  console.log("companies=DEMO_NOVA,DEMO_ORBIT,DEMO_HELIX");
  console.log("drives=DEMO_OPEN_2026(OPEN),DEMO_LIVE_2026(IN_PROGRESS),DEMO_DONE_2025(COMPLETED)");
  console.log("student=placements-student-ui@issm.test");
  console.log("passwords=[NOT PRINTED]");
}

main().catch((err) => {
  console.error("placements_demo_seed=FAIL");
  console.error(String(err?.message ?? err));
  process.exit(1);
});
