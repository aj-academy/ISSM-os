/**
 * Resolve UI Academics student ACTIVE enrolment scope for scoped E4 demo requirements.
 * Writes .tmp-e4-demo-scope.json (gitignored locally). Does not print secrets.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { resolveSqlTarget } from "./lib/sql-writer-guard.mjs";

const OUT = path.join(process.cwd(), ".tmp-e4-demo-scope.json");

function load(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['']$/g, "");
  }
  return map;
}

const env = { ...load(".env.local"), ...load(".env.identities.local") };
let PROJECT_REF = "";
try {
  const decision = resolveSqlTarget(
    {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL,
      SUPABASE_URL: process.env.SUPABASE_URL || env.SUPABASE_URL,
      DATABASE_URL: process.env.DATABASE_URL || env.DATABASE_URL,
      ISSM_QA_DATABASE_URL: process.env.ISSM_QA_DATABASE_URL || env.ISSM_QA_DATABASE_URL,
    },
    { mode: "demo-write", root: process.cwd() },
  );
  PROJECT_REF = decision.projectRef;
} catch (error) {
  console.error(error instanceof Error ? error.message : "refused");
  process.exit(1);
}
const pat = process.env.SUPABASE_ACCESS_TOKEN || env.SUPABASE_ACCESS_TOKEN;
const email = process.env.DEV_ACADEMICS_STUDENT_EMAIL || env.DEV_ACADEMICS_STUDENT_EMAIL;
if (!pat || !email) {
  console.error("MISSING_PAT_OR_STUDENT_EMAIL");
  process.exit(1);
}

async function q(query) {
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
    console.error(`QUERY_FAIL ${res.status}`);
    console.error(text.slice(0, 400));
    process.exit(1);
  }
  return JSON.parse(text);
}

const profile = (
  await q(`
  select sp.id, sp.institution_id
  from public.student_profiles sp
  join public.users u on u.id = sp.user_id
  where lower(u.email) = lower('${email.replace(/'/g, "''")}')
  limit 1
`)
)[0];
if (!profile) {
  console.error("STUDENT_PROFILE_MISSING");
  process.exit(1);
}

let enrol = (
  await q(`
  select e.programme_id, e.batch_id, e.semester_id, e.section_id, sec.campus_id
  from public.student_academic_enrolments e
  join public.sections sec on sec.id = e.section_id
  where e.student_profile_id = '${profile.id}'
    and e.status = 'ACTIVE'
  limit 1
`)
)[0];

if (!enrol) {
  const scope = (
    await q(`
    select p.id as programme_id, b.id as batch_id, s.id as semester_id, sec.id as section_id, sec.campus_id
    from public.programmes p
    join public.batches b on b.programme_id = p.id and b.status = 'ACTIVE'
    join public.semesters s on s.programme_id = p.id and s.status = 'ACTIVE'
    join public.sections sec on sec.batch_id = b.id and sec.semester_id = s.id and sec.status = 'ACTIVE'
    where p.institution_id = '${profile.institution_id}' and p.status = 'ACTIVE'
    order by p.name, b.name, s.sequence_no, sec.name
    limit 1
  `)
  )[0];
  if (!scope) {
    console.error("NO_SCOPE");
    process.exit(1);
  }
  await q(`
    insert into public.student_academic_enrolments (
      institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id, status, effective_from
    ) values (
      '${profile.institution_id}', '${profile.id}', '${scope.programme_id}', '${scope.batch_id}',
      '${scope.semester_id}', '${scope.section_id}', 'ACTIVE', current_date
    )
  `);
  enrol = scope;
  console.log("ENROLMENT_CREATED");
} else {
  console.log("ENROLMENT_OK");
}

const payload = {
  studentProfileId: profile.id,
  institutionId: profile.institution_id,
  programmeId: enrol.programme_id,
  batchId: enrol.batch_id,
  semesterId: enrol.semester_id,
  sectionId: enrol.section_id,
  campusId: enrol.campus_id,
};
writeFileSync(OUT, JSON.stringify(payload, null, 2));
console.log("SCOPE_WRITTEN");
console.log(
  JSON.stringify({
    hasProgramme: Boolean(payload.programmeId),
    hasSection: Boolean(payload.sectionId),
    hasCampus: Boolean(payload.campusId),
  }),
);
