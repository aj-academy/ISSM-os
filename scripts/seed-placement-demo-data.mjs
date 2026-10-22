/**
 * P-DEMO — idempotent DEVELOPMENT-ONLY Placement demo data seed.
 *
 * Usage:
 *   npm run placements:demo-seed
 *
 * Covers Phases 1–7 synthetic demo data:
 *   Companies → Drives → Eligibility → Registrations → Attendance
 *   → Assessments / published results → Selection stages / candidates / decisions
 *
 * Safety:
 *   - Refuses unless NEXT_PUBLIC_SUPABASE_URL host contains ulfpefapjpglqrqbmgxp
 *     OR ISSM_ALLOW_DEV_PROVISION=1
 *   - Uses DEMO_* codes / DEMO display names only
 *   - Does not print passwords
 *
 * Requires: SUPABASE_ACCESS_TOKEN, NEXT_PUBLIC_SUPABASE_URL (from .env.local)
 * Optional: .env.identities.local for Placement Head credentials (Phase 6/7 RPCs)
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertProductionIdentityWriterRefused } from "./lib/refuse-production-migration-writer.mjs";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const IDS_FILE = path.join(ROOT, ".env.identities.local");
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

const DEMO_ASSESSMENT_NAME = "DEMO Technical Assessment";
const DEMO_ASSESSMENT_DRAFT_NAME = "DEMO Aptitude Draft";
const DEMO_STAGE_1 = "DEMO Screening Round";
const DEMO_STAGE_2 = "DEMO Technical Interview";
const DEMO_STAGE_3 = "DEMO HR Interview";
const DEMO_LIVE_CODE = "DEMO_LIVE_2026";

function loadEnvFile(filePath) {
  const map = {};
  if (!existsSync(filePath)) return map;
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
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
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [supabaseUrl, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
}

async function applySql(pat, name, query) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
  assertProductionIdentityWriterRefused(PROJECT_REF);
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

async function querySql(pat, query) {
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
    throw new Error(`query_http_${res.status}:${text.slice(0, 400)}`);
  }
  return JSON.parse(text);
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

  -- IN_PROGRESS drive (attendance + Phase 6/7 demo)
  insert into public.placement_drives (
    institution_id, company_id, drive_code, title, job_role, job_description,
    employment_type, ctc_min, ctc_max, ctc_currency, job_location, work_mode,
    registration_opens_at, registration_deadline, drive_start_at, drive_end_at,
    status, internal_notes, created_by, updated_by
  )
  select inst, c_orbit, 'DEMO_LIVE_2026', 'DEMO In-Progress Drive', 'Data Analyst',
    'Synthetic in-progress drive for attendance, assessment, and selection demonstration.',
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

async function signIn(url, anonKey, email, password) {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  if (!res.ok || !body.access_token) {
    throw new Error(`head_signin_fail status=${res.status}`);
  }
  return body.access_token;
}

async function restGet(url, anonKey, token, table, query) {
  const res = await fetch(`${url}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
    },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`rest_get_${table}_http_${res.status}:${text.slice(0, 240)}`);
  }
  return text ? JSON.parse(text) : [];
}

async function rpc(url, anonKey, token, name, args) {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=representation",
    },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`rpc_${name}_http_${res.status}:${text.slice(0, 320)}`);
  }
  return text ? JSON.parse(text) : null;
}

async function transitionAssessment(url, anon, token, id, from, to) {
  return rpc(url, anon, token, "transition_placement_assessment", {
    p_id: id,
    p_expected_status: from,
    p_next_status: to,
    p_reason: null,
  });
}

async function transitionStage(url, anon, token, id, from, to) {
  return rpc(url, anon, token, "transition_placement_selection_stage", {
    p_id: id,
    p_expected_status: from,
    p_next_status: to,
    p_reason: null,
  });
}

async function ensureAssessmentPublished(url, anon, token, driveId, studentAId, studentBId) {
  const existing = await restGet(
    url,
    anon,
    token,
    "placement_assessments",
    `select=id,status,name&drive_id=eq.${driveId}&name=eq.${encodeURIComponent(DEMO_ASSESSMENT_NAME)}&limit=1`,
  );
  let assessment = existing[0] ?? null;

  if (!assessment) {
    assessment = await rpc(url, anon, token, "create_placement_assessment", {
      p_drive_id: driveId,
      p_name: DEMO_ASSESSMENT_NAME,
      p_assessment_type: "TECHNICAL",
      p_assessment_mode: "OFFLINE",
      p_scoring_mode: "NUMERIC",
      p_scheduled_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
      p_max_marks: 100,
      p_qualifying_marks: 60,
      p_instructions: "P-DEMO synthetic technical assessment for manager demo.",
    });
  }

  const id = assessment.id;
  let status = assessment.status;

  // Participants/results only while COMPLETED or RESULTS_DRAFT — never after publish.
  if (status !== "RESULTS_PUBLISHED") {
    if (status === "DRAFT") {
      const row = await transitionAssessment(url, anon, token, id, "DRAFT", "SCHEDULED");
      status = row.status ?? "SCHEDULED";
    }
    if (status === "SCHEDULED") {
      const row = await transitionAssessment(url, anon, token, id, "SCHEDULED", "COMPLETED");
      status = row.status ?? "COMPLETED";
    }

    await rpc(url, anon, token, "generate_placement_assessment_participants", {
      p_assessment_id: id,
      p_source: "REGISTERED",
    });

    if (studentAId) {
      await rpc(url, anon, token, "upsert_placement_assessment_result", {
        p_assessment_id: id,
        p_student_id: studentAId,
        p_score: 82,
        p_outcome: "QUALIFIED",
        p_reason: null,
      });
    }
    if (studentBId) {
      await rpc(url, anon, token, "upsert_placement_assessment_result", {
        p_assessment_id: id,
        p_student_id: studentBId,
        p_score: 48,
        p_outcome: "NOT_QUALIFIED",
        p_reason: null,
      });
    }

    if (status === "COMPLETED") {
      const row = await transitionAssessment(url, anon, token, id, "COMPLETED", "RESULTS_DRAFT");
      status = row.status ?? "RESULTS_DRAFT";
    }
    if (status === "RESULTS_DRAFT") {
      const row = await transitionAssessment(
        url,
        anon,
        token,
        id,
        "RESULTS_DRAFT",
        "RESULTS_PUBLISHED",
      );
      status = row.status ?? "RESULTS_PUBLISHED";
    }
  }

  // Optional second assessment left in DRAFT for Head UI demo (create-only)
  const draftExisting = await restGet(
    url,
    anon,
    token,
    "placement_assessments",
    `select=id,status&drive_id=eq.${driveId}&name=eq.${encodeURIComponent(DEMO_ASSESSMENT_DRAFT_NAME)}&limit=1`,
  );
  if (!draftExisting[0]) {
    await rpc(url, anon, token, "create_placement_assessment", {
      p_drive_id: driveId,
      p_name: DEMO_ASSESSMENT_DRAFT_NAME,
      p_assessment_type: "APTITUDE",
      p_assessment_mode: "ONLINE",
      p_scoring_mode: "OUTCOME_ONLY",
      p_scheduled_at: null,
      p_max_marks: null,
      p_qualifying_marks: null,
      p_instructions: "P-DEMO draft aptitude assessment (not published).",
    });
  }

  return { id, status };
}

async function ensureStage(url, anon, token, driveId, displayName, stageType, sequenceNo) {
  const existing = await restGet(
    url,
    anon,
    token,
    "placement_selection_stages",
    `select=id,status,display_name,sequence_no,stage_type&drive_id=eq.${driveId}&display_name=eq.${encodeURIComponent(displayName)}&limit=1`,
  );
  if (existing[0]) return existing[0];
  return rpc(url, anon, token, "create_placement_selection_stage", {
    p_drive_id: driveId,
    p_stage_type: stageType,
    p_display_name: displayName,
    p_sequence_no: sequenceNo,
    p_scheduled_at: new Date(Date.now() + sequenceNo * 86400_000).toISOString(),
    p_stage_mode: "OFFLINE",
    p_venue: "P-DEMO Campus Hall",
    p_instructions: `P-DEMO ${displayName}`,
  });
}

async function advanceStageTo(url, anon, token, stage, target) {
  let status = stage.status;
  const id = stage.id;
  const steps = [
    ["DRAFT", "OPEN"],
    ["OPEN", "RESULTS_DRAFT"],
    ["RESULTS_DRAFT", "RESULTS_PUBLISHED"],
  ];
  for (const [from, to] of steps) {
    if (status === target) break;
    if (status === from) {
      // stop before stepping past target
      const order = ["DRAFT", "OPEN", "RESULTS_DRAFT", "RESULTS_PUBLISHED"];
      if (order.indexOf(to) > order.indexOf(target)) break;
      const row = await transitionStage(url, anon, token, id, from, to);
      status = row.status ?? to;
    }
  }
  return status;
}

async function ensureSelectionPipeline(url, anon, token, driveId, assessmentId, studentAId, studentBId) {
  let stage1 = await ensureStage(url, anon, token, driveId, DEMO_STAGE_1, "SHORTLIST", 1);
  let stage2 = await ensureStage(url, anon, token, driveId, DEMO_STAGE_2, "TECHNICAL_ROUND", 2);
  let stage3 = await ensureStage(url, anon, token, driveId, DEMO_STAGE_3, "HR_ROUND", 3);

  // Stage 1 → published with decisions
  if (stage1.status === "DRAFT") {
    stage1 = { ...stage1, status: await advanceStageTo(url, anon, token, stage1, "OPEN") };
  }
  if (stage1.status === "OPEN" || stage1.status === "RESULTS_DRAFT") {
    await rpc(url, anon, token, "generate_placement_selection_candidates", {
      p_stage_id: stage1.id,
      p_source: "ASSESSMENT_QUALIFIED",
      p_source_ref_id: assessmentId,
    });
    // Also add PRESENT pool for richer roster if not already present
    await rpc(url, anon, token, "generate_placement_selection_candidates", {
      p_stage_id: stage1.id,
      p_source: "PRESENT",
      p_source_ref_id: null,
    });
    if (studentAId) {
      await rpc(url, anon, token, "upsert_placement_selection_decision", {
        p_stage_id: stage1.id,
        p_student_id: studentAId,
        p_decision: "PROGRESSED",
        p_remarks: "P-DEMO progressed to technical interview",
        p_reason: null,
        p_gd_group_code: null,
        p_ensure_company_shortlist: false,
      });
    }
    if (studentBId) {
      // May not be candidate if not QUALIFIED/PRESENT — ignore failure for B
      try {
        await rpc(url, anon, token, "upsert_placement_selection_decision", {
          p_stage_id: stage1.id,
          p_student_id: studentBId,
          p_decision: "NOT_PROGRESSED",
          p_remarks: "P-DEMO not progressed",
          p_reason: null,
          p_gd_group_code: null,
          p_ensure_company_shortlist: false,
        });
      } catch {
        /* student B may not be in candidate pool */
      }
    }
    if (stage1.status === "OPEN") {
      stage1 = { ...stage1, status: await advanceStageTo(url, anon, token, stage1, "RESULTS_DRAFT") };
    }
    if (stage1.status === "RESULTS_DRAFT") {
      stage1 = {
        ...stage1,
        status: await advanceStageTo(url, anon, token, stage1, "RESULTS_PUBLISHED"),
      };
    }
  }

  // Stage 2 → OPEN or RESULTS_DRAFT with previous-stage candidates
  if (stage2.status === "DRAFT") {
    stage2 = { ...stage2, status: await advanceStageTo(url, anon, token, stage2, "OPEN") };
  }
  if (stage2.status === "OPEN" || stage2.status === "RESULTS_DRAFT") {
    await rpc(url, anon, token, "generate_placement_selection_candidates", {
      p_stage_id: stage2.id,
      p_source: "PREVIOUS_STAGE",
      p_source_ref_id: null,
    });
    if (studentAId) {
      await rpc(url, anon, token, "upsert_placement_selection_decision", {
        p_stage_id: stage2.id,
        p_student_id: studentAId,
        p_decision: "PENDING",
        p_remarks: "P-DEMO awaiting technical interview outcome",
        p_reason: null,
        p_gd_group_code: null,
        p_ensure_company_shortlist: false,
      });
    }
    if (stage2.status === "OPEN") {
      // Leave active operational stage as RESULTS_DRAFT for manager demo variety
      stage2 = { ...stage2, status: await advanceStageTo(url, anon, token, stage2, "RESULTS_DRAFT") };
    }
  }

  // Stage 3 stays DRAFT (upcoming)
  return { stage1, stage2, stage3 };
}

async function repairIncompleteDemoSelection(pat, driveId, studentAId) {
  const rows = await querySql(
    pat,
    `
    select s.id, s.display_name, s.status,
      (select count(*)::int from public.placement_selection_decisions d
        where d.stage_id = s.id and d.student_id = '${studentAId}'::uuid) as demo_decisions
    from public.placement_selection_stages s
    where s.drive_id = '${driveId}'::uuid
      and s.display_name in ('${DEMO_STAGE_1}', '${DEMO_STAGE_2}', '${DEMO_STAGE_3}')
    `,
  );
  const stage1 = (rows ?? []).find((r) => r.display_name === DEMO_STAGE_1);
  if (!stage1) return;
  if (Number(stage1.demo_decisions) > 0) return;

  // DEMO-scoped rebuild only — incomplete prior seed left published stage without decisions.
  await applySql(
    pat,
    `pdemo_selection_incomplete_repair_${Date.now()}`,
    `
    delete from public.placement_selection_decisions d
    using public.placement_selection_stages s
    where d.stage_id = s.id
      and s.drive_id = '${driveId}'::uuid
      and s.display_name in ('${DEMO_STAGE_1}', '${DEMO_STAGE_2}', '${DEMO_STAGE_3}');

    delete from public.placement_selection_candidates c
    using public.placement_selection_stages s
    where c.stage_id = s.id
      and s.drive_id = '${driveId}'::uuid
      and s.display_name in ('${DEMO_STAGE_1}', '${DEMO_STAGE_2}', '${DEMO_STAGE_3}');

    delete from public.placement_selection_stages s
    where s.drive_id = '${driveId}'::uuid
      and s.display_name in ('${DEMO_STAGE_1}', '${DEMO_STAGE_2}', '${DEMO_STAGE_3}');
    `,
  );
  console.log("phase67_selection_rebuild=DEMO_INCOMPLETE_REPAIR");
}

async function seedPhase67(env) {
  const url = required("NEXT_PUBLIC_SUPABASE_URL", env);
  const anon =
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!anon) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY (or publishable key) is missing");

  const headEmail =
    env.DEV_PLACEMENTS_HEAD_EMAIL || env.DEV_PLACEMENTS_ADMIN_EMAIL || "placements-admin-ui@issm.test";
  const headPassword = env.DEV_PLACEMENTS_HEAD_PASSWORD || env.DEV_PLACEMENTS_ADMIN_PASSWORD;
  if (!headPassword) {
    throw new Error("DEV_PLACEMENTS_HEAD_PASSWORD missing (load .env.identities.local)");
  }

  const token = await signIn(url, anon, headEmail, headPassword);

  const drives = await restGet(
    url,
    anon,
    token,
    "placement_drives",
    `select=id,drive_code,status&drive_code=eq.${DEMO_LIVE_CODE}&limit=1`,
  );
  if (!drives[0]) throw new Error(`${DEMO_LIVE_CODE} drive missing after base seed`);
  const driveId = drives[0].id;

  const pat = required("SUPABASE_ACCESS_TOKEN", env);
  const studentRows = await querySql(
    pat,
    `
    select lower(au.email) as email, sp.id
    from public.student_profiles sp
    join auth.users au on au.id = sp.user_id
    where lower(au.email) in ('placements-student-ui@issm.test', 'security-student-a@issm.test')
    `,
  );
  const byEmail = Object.fromEntries((studentRows ?? []).map((r) => [r.email, r.id]));
  const studentA = byEmail["placements-student-ui@issm.test"] ?? null;
  const studentB = byEmail["security-student-a@issm.test"] ?? null;
  if (!studentA) throw new Error("demo student profile missing for placements-student-ui@issm.test");

  await repairIncompleteDemoSelection(pat, driveId, studentA);

  const assessment = await ensureAssessmentPublished(
    url,
    anon,
    token,
    driveId,
    studentA,
    studentB,
  );
  await ensureSelectionPipeline(url, anon, token, driveId, assessment.id, studentA, studentB);
  console.log(`phase67_drive=${DEMO_LIVE_CODE}`);
  console.log(`phase67_assessment=${DEMO_ASSESSMENT_NAME} status=${assessment.status}`);
  console.log(`phase67_stages=${DEMO_STAGE_1}|${DEMO_STAGE_2}|${DEMO_STAGE_3}`);
}

async function reportCounts(pat) {
  const rows = await querySql(
    pat,
    `
    with inst as (
      select id from public.institutions where short_name = 'ISSM' order by created_at asc limit 1
    ),
    live as (
      select d.id
      from public.placement_drives d
      join inst i on i.id = d.institution_id
      where d.drive_code = 'DEMO_LIVE_2026'
    )
    select
      (select count(*)::int from public.placement_companies c join inst i on i.id = c.institution_id where c.company_code like 'DEMO_%') as companies,
      (select count(*)::int from public.placement_drives d join inst i on i.id = d.institution_id where d.drive_code like 'DEMO_%') as drives,
      (select count(*)::int from public.placement_eligibility_snapshots s join live l on l.id = s.drive_id) as eligibility_snapshots,
      (select count(*)::int from public.placement_registrations r join live l on l.id = r.drive_id) as registrations,
      (select count(*)::int from public.placement_drive_attendance a join live l on l.id = a.drive_id) as attendance,
      (select count(*)::int from public.placement_assessments a join live l on l.id = a.drive_id) as assessments,
      (select count(*)::int from public.placement_assessment_participants p join live l on l.id = p.drive_id) as assessment_participants,
      (select count(*)::int from public.placement_assessment_results r
         join public.placement_assessments a on a.id = r.assessment_id
         join live l on l.id = a.drive_id) as assessment_results,
      (select count(*)::int from public.placement_selection_stages s join live l on l.id = s.drive_id) as selection_stages,
      (select count(*)::int from public.placement_selection_candidates c join live l on l.id = c.drive_id) as selection_candidates,
      (select count(*)::int from public.placement_selection_decisions d
         join public.placement_selection_stages s on s.id = d.stage_id
         join live l on l.id = s.drive_id) as selection_decisions
    `,
  );
  return rows[0] ?? {};
}

async function main() {
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const envMap = { ...loadEnvFile(ENV_FILE), ...loadEnvFile(IDS_FILE) };
  for (const [k, v] of Object.entries(envMap)) {
    if (process.env[k] === undefined) process.env[k] = v;
  }
  const pat = required("SUPABASE_ACCESS_TOKEN", envMap);
  const url = required("NEXT_PUBLIC_SUPABASE_URL", envMap);
  assertDevProjectAllowed(url);

  await applySql(pat, `pdemo_placement_demo_seed_${Date.now()}`, buildDemoSql());
  console.log("placements_demo_seed_base=OK");

  await seedPhase67(envMap);
  console.log("placements_demo_seed_phase67=OK");

  const counts = await reportCounts(pat);
  console.log("placements_demo_seed=OK");
  console.log("phase=P-DEMO-6-7");
  console.log(`companies=${counts.companies}`);
  console.log(`drives=${counts.drives}`);
  console.log(`eligibility_snapshots_live=${counts.eligibility_snapshots}`);
  console.log(`registrations_live=${counts.registrations}`);
  console.log(`attendance_live=${counts.attendance}`);
  console.log(`assessments_live=${counts.assessments}`);
  console.log(`assessment_participants_live=${counts.assessment_participants}`);
  console.log(`assessment_results_live=${counts.assessment_results}`);
  console.log(`selection_stages_live=${counts.selection_stages}`);
  console.log(`selection_candidates_live=${counts.selection_candidates}`);
  console.log(`selection_decisions_live=${counts.selection_decisions}`);
  console.log("student=placements-student-ui@issm.test");
  console.log("passwords=[NOT PRINTED]");
}

main().catch((err) => {
  console.error("placements_demo_seed=FAIL");
  console.error(String(err?.message ?? err));
  process.exit(1);
});
