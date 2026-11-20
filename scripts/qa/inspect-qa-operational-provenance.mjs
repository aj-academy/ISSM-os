/**
 * Fail-closed, read-only 39-table operational provenance & NULL-scope backfill planner
 * for QA Supabase (`wfjfqrhrvfxhtehipnwv`).
 *
 * Refuses Production (`ulfpefapjpglqrqbmgxp`), ignores `.env.local`, refuses any mutating flags,
 * executes strictly with `read_only: true`, and never prints tokens or secrets.
 */
import fs from "node:fs";
import path from "node:path";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  parseEnvContent,
} from "../lib/qa-runtime-guard.mjs";

const PROVISION_MANIFEST_TEST_EMAILS = [
  "gsa-ui@issm.test",
  "academics-admin-ui@issm.test",
  "academics-coordinator-ui@issm.test",
  "academics-faculty-ui@issm.test",
  "academics-student-ui@issm.test",
  "admissions-admin-ui@issm.test",
  "admissions-officer-ui@issm.test",
  "placements-admin-ui@issm.test",
  "placements-coordinator-ui@issm.test",
  "placements-student-ui@issm.test",
  "security-gsa@issm.test",
  "security-coordinator-a@issm.test",
  "security-coordinator-b@issm.test",
  "security-faculty-a@issm.test",
  "security-faculty-b@issm.test",
  "security-student-a@issm.test",
  "security-student-b@issm.test",
  "security-inactive-student@issm.test",
  "admissions-counsellor-ui@issm.test",
  "admissions-manager-ui@issm.test",
  "admissions-reviewer-ui@issm.test",
  "admissions-panel-ui@issm.test",
  "must-academics-admin-ui@issm.test",
  "must-academics-coordinator-ui@issm.test",
  "must-academics-faculty-ui@issm.test",
  "must-academics-student-ui@issm.test",
];

const SEED_SCRIPT_TEST_EMAILS = [
  "ananya.krishnan.demo@issm.example",
  "rahul.menon.demo@issm.example",
  "sneha.nair.demo@issm.example",
  "vikram.iyer.demo@issm.example",
  "meera.joseph.demo@issm.example",
  "arjun.pillai.demo@issm.example",
  "divya.thomas.demo@issm.example",
  "karthik.ramesh.demo@issm.example",
  "lakshmi.devi.demo@issm.example",
  "nikhil.george.demo@issm.example",
  "priya.sebastian.demo@issm.example",
  "sanjay.varma.demo@issm.example",
];

const FORBIDDEN_FLAGS = ["--execute", "--apply", "--write", "--mutate", "--commit"];
for (const flag of FORBIDDEN_FLAGS) {
  if (process.argv.includes(flag)) {
    console.error(`REFUSED: inspect-qa-operational-provenance.mjs is strictly read-only (flag ${flag} rejected).`);
    process.exit(2);
  }
}

const ROOT = process.cwd();
const qaEnv = fs.existsSync(path.join(ROOT, ".env.qa.local"))
  ? parseEnvContent(fs.readFileSync(path.join(ROOT, ".env.qa.local"), "utf8"))
  : {};
const storageEnv = fs.existsSync(path.join(ROOT, ".env.storage-qa.local"))
  ? parseEnvContent(fs.readFileSync(path.join(ROOT, ".env.storage-qa.local"), "utf8"))
  : {};

const url = String(storageEnv.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const pat = String(storageEnv.SUPABASE_ACCESS_TOKEN || "").trim();

if (
  !url.includes(QA_PROJECT_REF) ||
  url.includes(PRODUCTION_PROJECT_REF) ||
  !pat
) {
  console.error("REFUSED: Missing QA credentials or non-QA target.");
  process.exit(2);
}

async function mgmtReadOnly(sql) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/query`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${pat}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ query: sql, read_only: true }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`QA read-only SQL failed HTTP ${res.status}: ${text}`);
  }
  return JSON.parse(text);
}

async function mgmtGet(endpoint) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}${endpoint}`, {
    headers: { Authorization: `Bearer ${pat}` },
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`QA read-only GET ${endpoint} failed HTTP ${res.status}: ${text}`);
  }
  return JSON.parse(text);
}

const NON_EMPTY_39_TABLES = [
  "admission_domain_events",
  "admission_leads",
  "academic_houses",
  "admission_crm_tasks",
  "hr_attendance_source_rows",
  "academic_attendance_entries",
  "admission_met_attempts",
  "hr_attendance_raw_events",
  "hr_employees",
  "hr_attendance_daily_summaries",
  "admission_applicants",
  "admission_vendors",
  "academic_attendance_sessions",
  "admission_applications",
  "admission_communication_jobs",
  "admission_lead_followups",
  "admission_vendor_memberships",
  "placement_eligibility_snapshots",
  "placement_student_identities",
  "student_academic_enrolments",
  "hr_attendance_import_batches",
  "admission_confirmations",
  "admission_offers",
  "admission_selection_decisions",
  "student_house_assignments",
  "admission_eligibility_reviews",
  "admission_student_handovers",
  "admission_whatsapp_conversations",
  "admission_whatsapp_messages",
  "placement_companies",
  "placement_drives",
  "academic_assessment_marks",
  "academic_assessments",
  "academic_attendance_correction_requests",
  "faculty_assignments",
  "placement_eligibility_generations",
  "placement_eligibility_rules",
  "placement_registrations",
  "section_class_teacher_assignments",
];

const manifestSqlList = PROVISION_MANIFEST_TEST_EMAILS.map((e) => `'${e.toLowerCase()}'`).join(", ");
const seedSqlList = SEED_SCRIPT_TEST_EMAILS.map((e) => `'${e.toLowerCase()}'`).join(", ");

const provenanceSql = `
with user_map as (
  select
    u.id,
    lower(btrim(coalesce(u.email, ''))) as email,
    u.institution_id,
    u.data_class,
    case
      when u.data_class = 'REAL' then 'REAL'
      when u.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when lower(btrim(coalesce(u.email, ''))) in (${manifestSqlList}) then 'COHORT12_MANIFEST'
      when lower(btrim(coalesce(u.email, ''))) = 'academics-class-teacher-ui@issm.test' then 'COHORT13_EXT'
      when lower(btrim(coalesce(u.email, ''))) in (${seedSqlList}) then 'OTHER_QA_ISSM'
      when lower(btrim(coalesce(u.email, ''))) ~ '@(issm\\.test|issm-qa\\.test|issm-dev\\.test|issm\\.dev|issm\\.example|example\\.test)$' then 'OTHER_QA_ISSM'
      else 'NON_SYNTHETIC'
    end as bucket
  from public.users u
),
student_map as (
  select sp.id, sp.institution_id, sp.user_id, coalesce(um.bucket, 'UNRESOLVED') as bucket
  from public.student_profiles sp
  left join user_map um on um.id = sp.user_id
),
faculty_map as (
  select fp.id, fp.institution_id, fp.user_id, coalesce(um.bucket, 'UNRESOLVED') as bucket
  from public.faculty_profiles fp
  left join user_map um on um.id = fp.user_id
),
place_identity_map as (
  select psi.id, psi.institution_id, coalesce(sm.bucket, 'UNRESOLVED') as bucket
  from public.placement_student_identities psi
  left join student_map sm on sm.id = psi.student_profile_id
),
lead_map as (
  select
    l.id,
    l.institution_id,
    coalesce(l.created_by, l.assigned_to_user_id, l.updated_by) as owner_user_id,
    case
      when l.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.admission_leads l
  left join user_map um on um.id = coalesce(l.created_by, l.assigned_to_user_id, l.updated_by)
),
applicant_map as (
  select
    a.id,
    a.institution_id,
    case
      when a.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.admission_applicants a
  left join user_map um on um.id = coalesce(a.user_id, a.created_by, a.updated_by)
),
application_map as (
  select
    ap.id,
    ap.institution_id,
    case
      when ap.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when am.bucket is not null and am.bucket <> 'UNRESOLVED' then am.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.admission_applications ap
  left join user_map um on um.id = coalesce(ap.created_by, ap.updated_by)
  left join applicant_map am on am.id = ap.applicant_id
),
vendor_map as (
  select
    v.id,
    v.institution_id,
    case
      when v.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.admission_vendors v
  left join user_map um on um.id = coalesce(v.created_by, v.updated_by)
),
wa_conv_map as (
  select
    wc.id,
    wc.institution_id,
    case
      when wc.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when lm.bucket is not null and lm.bucket <> 'UNRESOLVED' then lm.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.admission_whatsapp_conversations wc
  left join user_map um on um.id = wc.assigned_counsellor_user_id
  left join lead_map lm on lm.id = wc.lead_id
),
fac_assign_map as (
  select
    fa.id,
    case
      when fa.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when fm.bucket is not null and fm.bucket <> 'UNRESOLVED' then fm.bucket
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.faculty_assignments fa
  left join faculty_map fm on fm.id = fa.faculty_profile_id
  left join user_map um on um.id = coalesce(fa.created_by, fa.ended_by)
),
ct_assign_map as (
  select
    sct.id,
    case
      when sct.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when uf.bucket is not null then uf.bucket
      when ua.bucket is not null then ua.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.section_class_teacher_assignments sct
  left join user_map uf on uf.id = sct.faculty_user_id
  left join user_map ua on ua.id = sct.assigned_by
),
att_session_map as (
  select
    s.id,
    case
      when s.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when fam.bucket is not null and fam.bucket <> 'UNRESOLVED' then fam.bucket
      when ctm.bucket is not null and ctm.bucket <> 'UNRESOLVED' then ctm.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.academic_attendance_sessions s
  left join user_map um on um.id = coalesce(s.created_by, s.submitted_by, s.conduct_marked_by)
  left join fac_assign_map fam on fam.id = s.faculty_assignment_id
  left join ct_assign_map ctm on ctm.id = s.class_teacher_assignment_id
),
att_entry_map as (
  select
    e.id,
    case
      when e.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when sm.bucket is not null and sm.bucket <> 'UNRESOLVED' then sm.bucket
      when um.bucket is not null then um.bucket
      when asm.bucket is not null and asm.bucket <> 'UNRESOLVED' then asm.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.academic_attendance_entries e
  left join student_map sm on sm.id = e.student_profile_id
  left join user_map um on um.id = coalesce(e.marked_by, e.updated_by)
  left join att_session_map asm on asm.id = e.attendance_session_id
),
assessment_map as (
  select
    a.id,
    case
      when a.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.academic_assessments a
  left join user_map um on um.id = coalesce(a.created_by, a.updated_by, a.marks_submitted_by, a.marks_locked_by, a.results_published_by)
),
house_map as (
  select
    h.id,
    case
      when h.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.academic_houses h
  left join user_map um on um.id = coalesce(h.created_by, h.updated_by)
),
company_map as (
  select
    c.id,
    case
      when c.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when c.company_code like 'DEMO\\_%' escape '\\' then 'OTHER_QA_ISSM'
      else 'UNRESOLVED'
    end as bucket
  from public.placement_companies c
  left join user_map um on um.id = coalesce(c.created_by, c.updated_by)
),
drive_map as (
  select
    d.id,
    case
      when d.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when cm.bucket is not null and cm.bucket <> 'UNRESOLVED' then cm.bucket
      when d.drive_code like 'DEMO\\_%' escape '\\' then 'OTHER_QA_ISSM'
      else 'UNRESOLVED'
    end as bucket
  from public.placement_drives d
  left join user_map um on um.id = coalesce(d.created_by, d.updated_by, d.cancelled_by)
  left join company_map cm on cm.id = d.company_id
),
hr_emp_map as (
  select
    he.id,
    case
      when he.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when fm.bucket is not null and fm.bucket <> 'UNRESOLVED' then fm.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.hr_employees he
  left join user_map um on um.id = he.user_id
  left join faculty_map fm on fm.id = he.faculty_profile_id
),
hr_batch_map as (
  select
    hb.id,
    case
      when hb.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.hr_attendance_import_batches hb
  left join user_map um on um.id = hb.committed_by
),
classified_rows as (
  select 'admission_domain_events'::text as tbl,
    case
      when e.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when lm.bucket is not null and lm.bucket <> 'UNRESOLVED' then lm.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      else 'UNRESOLVED'
    end as bucket
  from public.admission_domain_events e
  left join lead_map lm on lm.id = e.aggregate_id
  left join application_map apm on apm.id = e.aggregate_id

  union all select 'admission_leads', bucket from lead_map
  union all select 'academic_houses', bucket from house_map
  union all select 'admission_crm_tasks',
    case
      when t.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when lm.bucket is not null and lm.bucket <> 'UNRESOLVED' then lm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_crm_tasks t
  left join user_map um on um.id = coalesce(t.created_by, t.assigned_to_user_id, t.completed_by, t.updated_by)
  left join lead_map lm on lm.id = t.lead_id

  union all select 'hr_attendance_source_rows',
    case
      when r.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when hb.bucket is not null and hb.bucket <> 'UNRESOLVED' then hb.bucket
      else 'UNRESOLVED'
    end
  from public.hr_attendance_source_rows r
  left join hr_batch_map hb on hb.id = r.import_batch_id

  union all select 'academic_attendance_entries', bucket from att_entry_map
  union all select 'admission_met_attempts',
    case
      when m.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      when am.bucket is not null and am.bucket <> 'UNRESOLVED' then am.bucket
      else 'UNRESOLVED'
    end
  from public.admission_met_attempts m
  left join user_map um on um.id = coalesce(m.created_by, m.evaluation_finalized_by)
  left join application_map apm on apm.id = m.application_id
  left join applicant_map am on am.id = m.applicant_id

  union all select 'hr_attendance_raw_events',
    case
      when r.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when he.bucket is not null and he.bucket <> 'UNRESOLVED' then he.bucket
      when hb.bucket is not null and hb.bucket <> 'UNRESOLVED' then hb.bucket
      else 'UNRESOLVED'
    end
  from public.hr_attendance_raw_events r
  left join hr_emp_map he on he.id = r.hr_employee_id
  left join hr_batch_map hb on hb.id = r.import_batch_id

  union all select 'hr_employees', bucket from hr_emp_map
  union all select 'hr_attendance_daily_summaries',
    case
      when r.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when he.bucket is not null and he.bucket <> 'UNRESOLVED' then he.bucket
      when hb.bucket is not null and hb.bucket <> 'UNRESOLVED' then hb.bucket
      else 'UNRESOLVED'
    end
  from public.hr_attendance_daily_summaries r
  left join hr_emp_map he on he.id = r.hr_employee_id
  left join hr_batch_map hb on hb.id = r.import_batch_id

  union all select 'admission_applicants', bucket from applicant_map
  union all select 'admission_vendors', bucket from vendor_map
  union all select 'academic_attendance_sessions', bucket from att_session_map
  union all select 'admission_applications', bucket from application_map
  union all select 'admission_communication_jobs',
    case
      when j.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when lm.bucket is not null and lm.bucket <> 'UNRESOLVED' then lm.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_communication_jobs j
  left join user_map um on um.id = coalesce(j.created_by_user_id, j.student_user_id)
  left join lead_map lm on lm.id = j.lead_id
  left join application_map apm on apm.id = j.application_id

  union all select 'admission_lead_followups',
    case
      when f.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when lm.bucket is not null and lm.bucket <> 'UNRESOLVED' then lm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_lead_followups f
  left join user_map um on um.id = coalesce(f.created_by, f.completed_by, f.cancelled_by, f.updated_by)
  left join lead_map lm on lm.id = f.lead_id

  union all select 'admission_vendor_memberships',
    case
      when vm.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when v.bucket is not null and v.bucket <> 'UNRESOLVED' then v.bucket
      else 'UNRESOLVED'
    end
  from public.admission_vendor_memberships vm
  left join user_map um on um.id = coalesce(vm.user_id, vm.created_by, vm.updated_by)
  left join vendor_map v on v.id = vm.vendor_id

  union all select 'placement_eligibility_snapshots',
    case
      when s.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when pim.bucket is not null and pim.bucket <> 'UNRESOLVED' then pim.bucket
      when dm.bucket is not null and dm.bucket <> 'UNRESOLVED' then dm.bucket
      else 'UNRESOLVED'
    end
  from public.placement_eligibility_snapshots s
  left join place_identity_map pim on pim.id = s.student_id
  left join drive_map dm on dm.id = s.drive_id

  union all select 'placement_student_identities', bucket from place_identity_map
  union all select 'student_academic_enrolments',
    case
      when e.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when sm.bucket is not null and sm.bucket <> 'UNRESOLVED' then sm.bucket
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end
  from public.student_academic_enrolments e
  left join student_map sm on sm.id = e.student_profile_id
  left join user_map um on um.id = coalesce(e.created_by, e.closed_by)

  union all select 'hr_attendance_import_batches', bucket from hr_batch_map
  union all select 'admission_confirmations',
    case
      when c.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_confirmations c
  left join user_map um on um.id = coalesce(c.created_by, c.confirmed_by, c.cancelled_by, c.updated_by)
  left join application_map apm on apm.id = c.application_id

  union all select 'admission_offers',
    case
      when o.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_offers o
  left join user_map um on um.id = coalesce(o.created_by, o.issued_by, o.accepted_by, o.declined_by, o.withdrawn_by, o.updated_by)
  left join application_map apm on apm.id = o.application_id

  union all select 'admission_selection_decisions',
    case
      when d.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_selection_decisions d
  left join user_map um on um.id = coalesce(d.created_by, d.decided_by, d.updated_by)
  left join application_map apm on apm.id = d.application_id

  union all select 'student_house_assignments',
    case
      when sha.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when sm.bucket is not null and sm.bucket <> 'UNRESOLVED' then sm.bucket
      when um.bucket is not null then um.bucket
      else 'UNRESOLVED'
    end
  from public.student_house_assignments sha
  left join student_map sm on sm.id = sha.student_profile_id
  left join user_map um on um.id = sha.assigned_by

  union all select 'admission_eligibility_reviews',
    case
      when r.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_eligibility_reviews r
  left join user_map um on um.id = coalesce(r.created_by, r.reviewed_by, r.updated_by)
  left join application_map apm on apm.id = r.application_id

  union all select 'admission_student_handovers',
    case
      when h.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when sm.bucket is not null and sm.bucket <> 'UNRESOLVED' then sm.bucket
      when um.bucket is not null then um.bucket
      when apm.bucket is not null and apm.bucket <> 'UNRESOLVED' then apm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_student_handovers h
  left join student_map sm on sm.id = h.student_profile_id
  left join user_map um on um.id = coalesce(h.resolved_user_id, h.user_id, h.created_by, h.updated_by)
  left join application_map apm on apm.id = h.application_id

  union all select 'admission_whatsapp_conversations', bucket from wa_conv_map
  union all select 'admission_whatsapp_messages',
    case
      when m.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when wcm.bucket is not null and wcm.bucket <> 'UNRESOLVED' then wcm.bucket
      when lm.bucket is not null and lm.bucket <> 'UNRESOLVED' then lm.bucket
      else 'UNRESOLVED'
    end
  from public.admission_whatsapp_messages m
  left join user_map um on um.id = m.sent_by_user_id
  left join wa_conv_map wcm on wcm.id = m.conversation_id
  left join lead_map lm on lm.id = m.lead_id

  union all select 'placement_companies', bucket from company_map
  union all select 'placement_drives', bucket from drive_map
  union all select 'academic_assessment_marks',
    case
      when m.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when sm.bucket is not null and sm.bucket <> 'UNRESOLVED' then sm.bucket
      when um.bucket is not null then um.bucket
      when am.bucket is not null and am.bucket <> 'UNRESOLVED' then am.bucket
      else 'UNRESOLVED'
    end
  from public.academic_assessment_marks m
  left join student_map sm on sm.id = m.student_profile_id
  left join user_map um on um.id = coalesce(m.created_by, m.updated_by)
  left join assessment_map am on am.id = m.assessment_id

  union all select 'academic_assessments', bucket from assessment_map
  union all select 'academic_attendance_correction_requests',
    case
      when r.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when aem.bucket is not null and aem.bucket <> 'UNRESOLVED' then aem.bucket
      else 'UNRESOLVED'
    end
  from public.academic_attendance_correction_requests r
  left join user_map um on um.id = coalesce(r.requested_by, r.reviewed_by)
  left join att_entry_map aem on aem.id = r.attendance_entry_id

  union all select 'faculty_assignments', bucket from fac_assign_map
  union all select 'placement_eligibility_generations',
    case
      when g.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when dm.bucket is not null and dm.bucket <> 'UNRESOLVED' then dm.bucket
      else 'UNRESOLVED'
    end
  from public.placement_eligibility_generations g
  left join user_map um on um.id = g.created_by
  left join drive_map dm on dm.id = g.drive_id

  union all select 'placement_eligibility_rules',
    case
      when r.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when um.bucket is not null then um.bucket
      when dm.bucket is not null and dm.bucket <> 'UNRESOLVED' then dm.bucket
      else 'UNRESOLVED'
    end
  from public.placement_eligibility_rules r
  left join user_map um on um.id = r.created_by
  left join drive_map dm on dm.id = r.drive_id

  union all select 'placement_registrations',
    case
      when r.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
      when pim.bucket is not null and pim.bucket <> 'UNRESOLVED' then pim.bucket
      when dm.bucket is not null and dm.bucket <> 'UNRESOLVED' then dm.bucket
      else 'UNRESOLVED'
    end
  from public.placement_registrations r
  left join place_identity_map pim on pim.id = r.student_id
  left join drive_map dm on dm.id = r.drive_id

  union all select 'section_class_teacher_assignments', bucket from ct_assign_map
)
select
  tbl,
  count(*)::int as total_rows,
  count(*) filter (where bucket = 'COHORT12_MANIFEST')::int as cohort12_manifest,
  count(*) filter (where bucket = 'COHORT13_EXT')::int as cohort13_ext,
  count(*) filter (where bucket = 'OTHER_QA_ISSM')::int as other_qa_issm,
  count(*) filter (where bucket = 'XINST_B')::int as xinst_b,
  count(*) filter (where bucket = 'REAL')::int as verified_real,
  count(*) filter (where bucket = 'UNRESOLVED')::int as unresolved_keep_null
from classified_rows
group by tbl
order by total_rows desc, tbl asc;
`;

const [
  tableBreakdown,
  userSummary,
  unresolvedDetails,
  storageBuckets,
  backups,
] = await Promise.all([
  mgmtReadOnly(provenanceSql),
  mgmtReadOnly(`
    with um as (
      select
        u.id,
        u.email,
        u.institution_id,
        u.data_class,
        case
          when u.data_class = 'REAL' then 'REAL'
          when u.institution_id = '667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba'::uuid then 'XINST_B'
          when lower(btrim(coalesce(u.email, ''))) in (${manifestSqlList}) then 'COHORT12_MANIFEST'
          when lower(btrim(coalesce(u.email, ''))) = 'academics-class-teacher-ui@issm.test' then 'COHORT13_EXT'
          when lower(btrim(coalesce(u.email, ''))) in (${seedSqlList}) then 'OTHER_QA_ISSM'
          when lower(btrim(coalesce(u.email, ''))) ~ '@(issm\\.test|issm-qa\\.test|issm-dev\\.test|issm\\.dev|issm\\.example|example\\.test)$' then 'OTHER_QA_ISSM'
          else 'NON_SYNTHETIC'
        end as bucket
      from public.users u
    )
    select bucket, count(*)::int as user_count, array_agg(email order by email) as emails
    from um
    group by bucket
    order by user_count desc, bucket asc;
  `),
  mgmtReadOnly(`
    select
      (select count(*)::int from public.admission_domain_events e where not exists (select 1 from public.admission_leads l where l.id = e.aggregate_id) and not exists (select 1 from public.admission_applications a where a.id = e.aggregate_id)) as orphaned_domain_events,
      (select count(*)::int from public.academic_houses where created_by is null and updated_by is null) as null_creator_houses,
      (select count(*)::int from public.hr_employees where user_id is null and faculty_profile_id is null) as unlinked_hr_employees,
      (select array_agg(employee_code order by employee_code) from public.hr_employees where user_id is null and faculty_profile_id is null) as unlinked_hr_codes,
      (select array_agg(source_system || ':' || coalesce(original_filename, '') order by created_at) from public.hr_attendance_import_batches) as hr_batches,
      (select count(*)::int from public.admission_leads where created_by is null and assigned_to_user_id is null and updated_by is null) as null_creator_leads,
      (select count(*)::int from public.placement_companies where created_by is null and updated_by is null) as null_creator_companies,
      (select count(*)::int from public.placement_drives where created_by is null and updated_by is null) as null_creator_drives,
      (select count(*)::int from public.academic_assessments where created_by is null and updated_by is null) as null_creator_assessments,
      (select count(*)::int from public.admission_integration_intake_events where is_test is true) as intake_is_test_events,
      (select count(*)::int from public.admission_integration_intake_events) as total_intake_events;
  `),
  mgmtReadOnly(`select bucket_id, count(*)::int as obj_count from storage.objects group by bucket_id order by bucket_id;`),
  mgmtGet("/database/backups"),
]);

const totals = tableBreakdown.reduce(
  (acc, row) => {
    acc.tableCount += 1;
    acc.totalRows += row.total_rows;
    acc.cohort12Manifest += row.cohort12_manifest;
    acc.cohort13Ext += row.cohort13_ext;
    acc.otherQaIssm += row.other_qa_issm;
    acc.xinstB += row.xinst_b;
    acc.verifiedReal += row.verified_real;
    acc.unresolvedKeepNull += row.unresolved_keep_null;
    if (
      row.cohort12_manifest +
        row.cohort13_ext +
        row.other_qa_issm +
        row.xinst_b +
        row.verified_real +
        row.unresolved_keep_null !==
      row.total_rows
    ) {
      throw new Error(`Bucket invariant mismatch on table ${row.tbl}`);
    }
    return acc;
  },
  {
    tableCount: 0,
    totalRows: 0,
    cohort12Manifest: 0,
    cohort13Ext: 0,
    otherQaIssm: 0,
    xinstB: 0,
    verifiedReal: 0,
    unresolvedKeepNull: 0,
  },
);

if (totals.tableCount !== NON_EMPTY_39_TABLES.length) {
  throw new Error(`Expected ${NON_EMPTY_39_TABLES.length} tables, got ${totals.tableCount}`);
}

const completedBackups = Array.isArray(backups?.backups) ? backups.backups : [];

console.log(
  JSON.stringify(
    {
      mode: "READ_ONLY_39_TABLE_PROVENANCE",
      qaRef: QA_PROJECT_REF,
      totals,
      deterministicTestTotalIfCohort13:
        totals.cohort12Manifest + totals.cohort13Ext,
      deterministicTestTotalAllVerifiedSynthetic:
        totals.cohort12Manifest +
        totals.cohort13Ext +
        totals.otherQaIssm +
        totals.xinstB,
      userSummary,
      tableBreakdown,
      unresolvedDetails: unresolvedDetails[0],
      storageBuckets,
      backupSummary: {
        region: backups?.region ?? null,
        walgEnabled: Boolean(backups?.walg_enabled),
        pitrEnabled: Boolean(backups?.pitr_enabled),
        completedPhysicalBackups: completedBackups.length,
        latestPhysicalBackup: completedBackups[0] ?? null,
      },
    },
    null,
    2,
  ),
);
