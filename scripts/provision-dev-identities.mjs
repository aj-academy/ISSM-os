/**
 * Phase 8H — provision development + security automation identities (DEV project only).
 *
 * Usage:
 *   npm run identities:provision
 *     Creates UI DEV_* and SECURITY_E2E_* identities; writes credentials to
 *     .env.identities.local (gitignored). Strips identity passwords from .env.local.
 *     Does NOT create or reactivate Academics TEST_* masters (programmes/batches/etc).
 *
 *   PROVISION_ACADEMIC_TEST_FIXTURES=1 npm run identities:provision
 *   npm run identities:provision -- --with-academic-test-fixtures
 *     Same as default, plus explicit opt-in Academics TEST_* fixture masters for
 *     automated/security harnesses. Do not use for client-review DBs.
 *
 *   PROVISION_HANDOFF=1 npm run identities:provision
 *     Same, then prints a one-time LOCAL password handoff for Placement/Admissions review.
 *
 * Preferred flow after credential compromise:
 *   1) npm run identities:dry-run
 *   2) CONFIRM_DEV_IDENTITY_RESET=true DRY_RUN=0 npm run identities:reset
 *   3) PROVISION_HANDOFF=1 npm run identities:provision
 *
 * Safety:
 *   - Refuses unless every connection target is the isolated DEV project.
 *     A production URL or an unverifiable pooler URL is refused. ISSM_ALLOW_DEV_PROVISION is not a bypass.
 *     The management API project constant remains production and is still hard-refused.
 *   - Never prints passwords except the ONE-TIME HANDOFF block when PROVISION_HANDOFF=1.
 *   - Does not commit .env.identities.local or .env.local.
 *   - Default provision does not create/reactivate Academics TEST_* programmes.
 *   - Academic TEST fixtures require explicit PROVISION_ACADEMIC_TEST_FIXTURES=1
 *     or --with-academic-test-fixtures.
 *
 * Requires: SUPABASE_ACCESS_TOKEN, NEXT_PUBLIC_SUPABASE_URL (from env or .env.local).
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { assertProductionIdentityWriterRefused } from "./lib/refuse-production-migration-writer.mjs";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const IDENTITIES_ENV_FILE = path.join(ROOT, ".env.identities.local");
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

/** Identity env keys removed when writing Phase 8H credentials. */
const OBSOLETE_IDENTITY_ENV_KEYS = [
  "E2E_ACADEMICS_ADMIN_EMAIL",
  "E2E_ACADEMICS_ADMIN_PASSWORD",
  "E2E_ADMISSIONS_ADMIN_EMAIL",
  "E2E_ADMISSIONS_ADMIN_PASSWORD",
  "E2E_PLACEMENTS_ADMIN_EMAIL",
  "E2E_PLACEMENTS_ADMIN_PASSWORD",
  "E2E_ADMISSIONS_OFFICER_EMAIL",
  "E2E_ADMISSIONS_OFFICER_PASSWORD",
  "E2E_PLACEMENTS_OFFICER_EMAIL",
  "E2E_PLACEMENTS_OFFICER_PASSWORD",
  "E2E_FACULTY_EMAIL",
  "E2E_FACULTY_PASSWORD",
  "E2E_STUDENT_EMAIL",
  "E2E_STUDENT_PASSWORD",
  "DEV_PLACEMENTS_ADMIN_EMAIL",
  "DEV_PLACEMENTS_ADMIN_PASSWORD",
];

const UI_IDENTITIES = [
  {
    label: "uiGsa",
    email: "gsa-ui@issm.test",
    name: "DEV UI Global Super Admin",
    kind: "gsa",
    modules: ["ACADEMICS", "ADMISSIONS"],
    envEmail: "DEV_GSA_EMAIL",
    envPassword: "DEV_GSA_PASSWORD",
  },
  {
    label: "uiAcademicsAdmin",
    email: "academics-admin-ui@issm.test",
    name: "DEV UI Academics Admin",
    kind: "module_admin",
    moduleCode: "ACADEMICS",
    modules: ["ACADEMICS"],
    envEmail: "DEV_ACADEMICS_ADMIN_EMAIL",
    envPassword: "DEV_ACADEMICS_ADMIN_PASSWORD",
  },
  {
    label: "uiAcademicsCoordinator",
    email: "academics-coordinator-ui@issm.test",
    name: "DEV UI Academics Coordinator",
    kind: "coordinator",
    modules: ["ACADEMICS"],
    scopeProgramme: "A",
    envEmail: "DEV_ACADEMICS_COORDINATOR_EMAIL",
    envPassword: "DEV_ACADEMICS_COORDINATOR_PASSWORD",
  },
  {
    label: "uiAcademicsFaculty",
    email: "academics-faculty-ui@issm.test",
    name: "DEV UI Academics Faculty",
    kind: "faculty",
    modules: ["ACADEMICS"],
    envEmail: "DEV_ACADEMICS_FACULTY_EMAIL",
    envPassword: "DEV_ACADEMICS_FACULTY_PASSWORD",
  },
  {
    label: "uiAcademicsStudent",
    email: "academics-student-ui@issm.test",
    name: "DEV UI Academics Student",
    kind: "student",
    modules: ["ACADEMICS", "PLACEMENTS"],
    envEmail: "DEV_ACADEMICS_STUDENT_EMAIL",
    envPassword: "DEV_ACADEMICS_STUDENT_PASSWORD",
  },
  {
    label: "uiAdmissionsAdmin",
    email: "admissions-admin-ui@issm.test",
    name: "DEV UI Admissions Admin",
    kind: "module_admin",
    moduleCode: "ADMISSIONS",
    modules: ["ADMISSIONS"],
    envEmail: "DEV_ADMISSIONS_ADMIN_EMAIL",
    envPassword: "DEV_ADMISSIONS_ADMIN_PASSWORD",
  },
  {
    label: "uiAdmissionsOfficer",
    email: "admissions-officer-ui@issm.test",
    name: "DEV UI Admissions Officer",
    kind: "admissions_officer",
    modules: ["ADMISSIONS"],
    envEmail: "DEV_ADMISSIONS_OFFICER_EMAIL",
    envPassword: "DEV_ADMISSIONS_OFFICER_PASSWORD",
  },
  {
    label: "uiPlacementsHead",
    email: "placements-admin-ui@issm.test",
    name: "DEV UI Placement Head",
    kind: "module_admin",
    moduleCode: "PLACEMENTS",
    modules: ["PLACEMENTS"],
    envEmail: "DEV_PLACEMENTS_HEAD_EMAIL",
    envPassword: "DEV_PLACEMENTS_HEAD_PASSWORD",
  },
  {
    label: "uiPlacementsCoordinator",
    email: "placements-coordinator-ui@issm.test",
    name: "DEV UI Placement Coordinator",
    kind: "placement_coordinator",
    modules: ["PLACEMENTS"],
    envEmail: "DEV_PLACEMENTS_COORDINATOR_EMAIL",
    envPassword: "DEV_PLACEMENTS_COORDINATOR_PASSWORD",
  },
  {
    label: "uiPlacementsStudent",
    email: "placements-student-ui@issm.test",
    name: "DEV UI Placement Student",
    kind: "student",
    modules: ["PLACEMENTS"],
    envEmail: "DEV_PLACEMENTS_STUDENT_EMAIL",
    envPassword: "DEV_PLACEMENTS_STUDENT_PASSWORD",
  },
];

const SECURITY_IDENTITIES = [
  {
    label: "superAdmin",
    email: "security-gsa@issm.test",
    name: "SECURITY Global Super Admin",
    kind: "gsa",
    modules: ["ACADEMICS", "ADMISSIONS"],
    envEmail: "SECURITY_E2E_GSA_EMAIL",
    envPassword: "SECURITY_E2E_GSA_PASSWORD",
    aliasEnvEmail: ["E2E_SUPER_ADMIN_EMAIL", "E2E_GLOBAL_SUPER_ADMIN_EMAIL"],
    aliasEnvPassword: ["E2E_SUPER_ADMIN_PASSWORD", "E2E_GLOBAL_SUPER_ADMIN_PASSWORD"],
  },  {
    label: "coordinatorProgrammeA",
    email: "security-coordinator-a@issm.test",
    name: "SECURITY Coordinator A",
    kind: "coordinator",
    modules: ["ACADEMICS"],
    scopeProgramme: "A",
    envEmail: "SECURITY_E2E_COORDINATOR_A_EMAIL",
    envPassword: "SECURITY_E2E_COORDINATOR_A_PASSWORD",
    aliasEnvEmail: ["E2E_COORDINATOR_A_EMAIL"],
    aliasEnvPassword: ["E2E_COORDINATOR_A_PASSWORD"],
  },
  {
    label: "coordinatorProgrammeB",
    email: "security-coordinator-b@issm.test",
    name: "SECURITY Coordinator B",
    kind: "coordinator",
    modules: ["ACADEMICS"],
    scopeProgramme: "B",
    envEmail: "SECURITY_E2E_COORDINATOR_B_EMAIL",
    envPassword: "SECURITY_E2E_COORDINATOR_B_PASSWORD",
    aliasEnvEmail: ["E2E_COORDINATOR_B_EMAIL"],
    aliasEnvPassword: ["E2E_COORDINATOR_B_PASSWORD"],
  },
  {
    label: "facultyA",
    email: "security-faculty-a@issm.test",
    name: "SECURITY Faculty A",
    kind: "faculty",
    modules: ["ACADEMICS", "PLACEMENTS"],
    fixture: "A",
    envEmail: "SECURITY_E2E_FACULTY_A_EMAIL",
    envPassword: "SECURITY_E2E_FACULTY_A_PASSWORD",
    aliasEnvEmail: ["E2E_FACULTY_A_EMAIL"],
    aliasEnvPassword: ["E2E_FACULTY_A_PASSWORD"],
  },
  {
    label: "facultyB",
    email: "security-faculty-b@issm.test",
    name: "SECURITY Faculty B",
    kind: "faculty",
    modules: ["ACADEMICS", "PLACEMENTS"],
    fixture: "B",
    envEmail: "SECURITY_E2E_FACULTY_B_EMAIL",
    envPassword: "SECURITY_E2E_FACULTY_B_PASSWORD",
    aliasEnvEmail: ["E2E_FACULTY_B_EMAIL"],
    aliasEnvPassword: ["E2E_FACULTY_B_PASSWORD"],
  },
  {
    label: "studentA",
    email: "security-student-a@issm.test",
    name: "SECURITY Student A",
    kind: "student",
    modules: ["ACADEMICS", "PLACEMENTS"],
    fixture: "A",
    envEmail: "SECURITY_E2E_STUDENT_A_EMAIL",
    envPassword: "SECURITY_E2E_STUDENT_A_PASSWORD",
    aliasEnvEmail: ["E2E_STUDENT_A_EMAIL"],
    aliasEnvPassword: ["E2E_STUDENT_A_PASSWORD"],
  },
  {
    label: "studentB",
    email: "security-student-b@issm.test",
    name: "SECURITY Student B",
    kind: "student",
    modules: ["ACADEMICS", "PLACEMENTS"],
    fixture: "B",
    envEmail: "SECURITY_E2E_STUDENT_B_EMAIL",
    envPassword: "SECURITY_E2E_STUDENT_B_PASSWORD",
    aliasEnvEmail: ["E2E_STUDENT_B_EMAIL"],
    aliasEnvPassword: ["E2E_STUDENT_B_PASSWORD"],
  },
  {
    label: "inactiveStudent",
    email: "security-inactive-student@issm.test",
    name: "SECURITY Inactive Student",
    kind: "student",
    modules: ["ACADEMICS"],
    inactive: true,
    fixture: "INACT",
    envEmail: "SECURITY_E2E_INACTIVE_STUDENT_EMAIL",
    envPassword: "SECURITY_E2E_INACTIVE_STUDENT_PASSWORD",
    aliasEnvEmail: ["E2E_INACTIVE_STUDENT_EMAIL"],
    aliasEnvPassword: ["E2E_INACTIVE_STUDENT_PASSWORD"],
  },
];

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

function upsertEnv(map, updates, removeKeys, targetFile = ENV_FILE) {
  const next = { ...map, ...updates };
  for (const key of removeKeys) delete next[key];

  if (targetFile === IDENTITIES_ENV_FILE) {
    writeIdentitiesEnvFile(next);
    return;
  }

  writeFileSync(
    targetFile,
    `${Object.keys(next)
      .map((key) => `${key}=${next[key]}`)
      .join("\n")}\n`,
    "utf8",
  );
}

/** Ordered module sections for .env.identities.local (human-readable). */
function writeIdentitiesEnvFile(values) {
  const line = (key) => (values[key] !== undefined ? `${key}=${values[key]}` : null);
  const block = (keys) => keys.map(line).filter(Boolean);

  const known = new Set([
    "DEV_GSA_EMAIL",
    "DEV_GSA_PASSWORD",
    "DEV_ACADEMICS_ADMIN_EMAIL",
    "DEV_ACADEMICS_ADMIN_PASSWORD",
    "DEV_ACADEMICS_COORDINATOR_EMAIL",
    "DEV_ACADEMICS_COORDINATOR_PASSWORD",
    "DEV_ACADEMICS_FACULTY_EMAIL",
    "DEV_ACADEMICS_FACULTY_PASSWORD",
    "DEV_ACADEMICS_STUDENT_EMAIL",
    "DEV_ACADEMICS_STUDENT_PASSWORD",
    "DEV_ADMISSIONS_ADMIN_EMAIL",
    "DEV_ADMISSIONS_ADMIN_PASSWORD",
    "DEV_ADMISSIONS_OFFICER_EMAIL",
    "DEV_ADMISSIONS_OFFICER_PASSWORD",
    "DEV_PLACEMENTS_HEAD_EMAIL",
    "DEV_PLACEMENTS_HEAD_PASSWORD",
    "DEV_PLACEMENTS_COORDINATOR_EMAIL",
    "DEV_PLACEMENTS_COORDINATOR_PASSWORD",
    "DEV_PLACEMENTS_STUDENT_EMAIL",
    "DEV_PLACEMENTS_STUDENT_PASSWORD",
    "SECURITY_E2E_GSA_EMAIL",
    "SECURITY_E2E_GSA_PASSWORD",
    "SECURITY_E2E_COORDINATOR_A_EMAIL",
    "SECURITY_E2E_COORDINATOR_A_PASSWORD",
    "SECURITY_E2E_COORDINATOR_B_EMAIL",
    "SECURITY_E2E_COORDINATOR_B_PASSWORD",
    "SECURITY_E2E_FACULTY_A_EMAIL",
    "SECURITY_E2E_FACULTY_A_PASSWORD",
    "SECURITY_E2E_FACULTY_B_EMAIL",
    "SECURITY_E2E_FACULTY_B_PASSWORD",
    "SECURITY_E2E_STUDENT_A_EMAIL",
    "SECURITY_E2E_STUDENT_A_PASSWORD",
    "SECURITY_E2E_STUDENT_B_EMAIL",
    "SECURITY_E2E_STUDENT_B_PASSWORD",
    "SECURITY_E2E_INACTIVE_STUDENT_EMAIL",
    "SECURITY_E2E_INACTIVE_STUDENT_PASSWORD",
    "E2E_SUPER_ADMIN_EMAIL",
    "E2E_SUPER_ADMIN_PASSWORD",
    "E2E_GLOBAL_SUPER_ADMIN_EMAIL",
    "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
    "E2E_COORDINATOR_A_EMAIL",
    "E2E_COORDINATOR_A_PASSWORD",
    "E2E_COORDINATOR_B_EMAIL",
    "E2E_COORDINATOR_B_PASSWORD",
    "E2E_FACULTY_A_EMAIL",
    "E2E_FACULTY_A_PASSWORD",
    "E2E_FACULTY_B_EMAIL",
    "E2E_FACULTY_B_PASSWORD",
    "E2E_STUDENT_A_EMAIL",
    "E2E_STUDENT_A_PASSWORD",
    "E2E_STUDENT_B_EMAIL",
    "E2E_STUDENT_B_PASSWORD",
    "E2E_INACTIVE_STUDENT_EMAIL",
    "E2E_INACTIVE_STUDENT_PASSWORD",
  ]);

  const other = Object.keys(values)
    .filter((k) => !known.has(k))
    .sort()
    .map((k) => `${k}=${values[k]}`);

  const sections = [
    "# =============================================================================",
    "# ISSM — local development / review identities (gitignored)",
    "# Do NOT commit this file. Do NOT put these values in source, docs, or Vercel.",
    "# =============================================================================",
    "",
    "# -----------------------------------------------------------------------------",
    "# GLOBAL SUPER ADMIN (owner / platform — not a product module)",
    "# -----------------------------------------------------------------------------",
    ...block(["DEV_GSA_EMAIL", "DEV_GSA_PASSWORD"]),
    "",
    "# -----------------------------------------------------------------------------",
    "# ACADEMICS — human review (DEV_*)",
    "# -----------------------------------------------------------------------------",
    ...block([
      "DEV_ACADEMICS_ADMIN_EMAIL",
      "DEV_ACADEMICS_ADMIN_PASSWORD",
      "DEV_ACADEMICS_COORDINATOR_EMAIL",
      "DEV_ACADEMICS_COORDINATOR_PASSWORD",
      "DEV_ACADEMICS_FACULTY_EMAIL",
      "DEV_ACADEMICS_FACULTY_PASSWORD",
      "DEV_ACADEMICS_STUDENT_EMAIL",
      "DEV_ACADEMICS_STUDENT_PASSWORD",
    ]),
    "",
    "# -----------------------------------------------------------------------------",
    "# ADMISSIONS — human review (DEV_*)",
    "# -----------------------------------------------------------------------------",
    ...block([
      "DEV_ADMISSIONS_ADMIN_EMAIL",
      "DEV_ADMISSIONS_ADMIN_PASSWORD",
      "DEV_ADMISSIONS_OFFICER_EMAIL",
      "DEV_ADMISSIONS_OFFICER_PASSWORD",
    ]),
    "",
    "# -----------------------------------------------------------------------------",
    "# PLACEMENTS — human review (DEV_*)",
    "# Placement Head display → MODULE_ADMIN",
    "# -----------------------------------------------------------------------------",
    ...block([
      "DEV_PLACEMENTS_HEAD_EMAIL",
      "DEV_PLACEMENTS_HEAD_PASSWORD",
      "DEV_PLACEMENTS_COORDINATOR_EMAIL",
      "DEV_PLACEMENTS_COORDINATOR_PASSWORD",
      "DEV_PLACEMENTS_STUDENT_EMAIL",
      "DEV_PLACEMENTS_STUDENT_PASSWORD",
    ]),
    "",
    "# -----------------------------------------------------------------------------",
    "# SECURITY AUTOMATION (SECURITY_E2E_*) — not for human review handoff",
    "# -----------------------------------------------------------------------------",
    ...block([
      "SECURITY_E2E_GSA_EMAIL",
      "SECURITY_E2E_GSA_PASSWORD",
      "SECURITY_E2E_COORDINATOR_A_EMAIL",
      "SECURITY_E2E_COORDINATOR_A_PASSWORD",
      "SECURITY_E2E_COORDINATOR_B_EMAIL",
      "SECURITY_E2E_COORDINATOR_B_PASSWORD",
      "SECURITY_E2E_FACULTY_A_EMAIL",
      "SECURITY_E2E_FACULTY_A_PASSWORD",
      "SECURITY_E2E_FACULTY_B_EMAIL",
      "SECURITY_E2E_FACULTY_B_PASSWORD",
      "SECURITY_E2E_STUDENT_A_EMAIL",
      "SECURITY_E2E_STUDENT_A_PASSWORD",
      "SECURITY_E2E_STUDENT_B_EMAIL",
      "SECURITY_E2E_STUDENT_B_PASSWORD",
      "SECURITY_E2E_INACTIVE_STUDENT_EMAIL",
      "SECURITY_E2E_INACTIVE_STUDENT_PASSWORD",
    ]),
    "",
    "# -----------------------------------------------------------------------------",
    "# Legacy E2E_* aliases (automation only)",
    "# -----------------------------------------------------------------------------",
    ...block([
      "E2E_SUPER_ADMIN_EMAIL",
      "E2E_SUPER_ADMIN_PASSWORD",
      "E2E_GLOBAL_SUPER_ADMIN_EMAIL",
      "E2E_GLOBAL_SUPER_ADMIN_PASSWORD",
      "E2E_COORDINATOR_A_EMAIL",
      "E2E_COORDINATOR_A_PASSWORD",
      "E2E_COORDINATOR_B_EMAIL",
      "E2E_COORDINATOR_B_PASSWORD",
      "E2E_FACULTY_A_EMAIL",
      "E2E_FACULTY_A_PASSWORD",
      "E2E_FACULTY_B_EMAIL",
      "E2E_FACULTY_B_PASSWORD",
      "E2E_STUDENT_A_EMAIL",
      "E2E_STUDENT_A_PASSWORD",
      "E2E_STUDENT_B_EMAIL",
      "E2E_STUDENT_B_PASSWORD",
      "E2E_INACTIVE_STUDENT_EMAIL",
      "E2E_INACTIVE_STUDENT_PASSWORD",
    ]),
  ];

  if (other.length) {
    sections.push("", "# -----------------------------------------------------------------------------", "# Other", "# -----------------------------------------------------------------------------", ...other);
  }

  writeFileSync(IDENTITIES_ENV_FILE, `${sections.join("\n")}\n`, "utf8");
}

function loadIdentitiesEnvFile() {
  const map = {};
  if (!existsSync(IDENTITIES_ENV_FILE)) return map;
  for (const line of readFileSync(IDENTITIES_ENV_FILE, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1);
  }
  return map;
}

function redact(text) {
  return String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/sb_publishable_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED]");
}

function required(name) {
  const value = (process.env[name] ?? "").replace(/^['"]|['"]$/g, "");
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

function connectionTargets(supabaseUrl) {
  return [supabaseUrl, process.env.SUPABASE_DB_URL].filter(
    (value) => typeof value === "string" && value.trim() !== "",
  );
}

function assertDevProjectAllowed(supabaseUrl) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: connectionTargets(supabaseUrl),
  });
}

function sqlLit(value) {
  if (value == null) return "null";
  return `'${String(value).replace(/'/g, "''")}'`;
}

function generatePassword() {
  return randomBytes(24).toString("base64url");
}

async function applySql(pat, name, query) {
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: connectionTargets(process.env.NEXT_PUBLIC_SUPABASE_URL),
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
    throw new Error(`sql_http_${res.status}:${redact(text).slice(0, 400)}`);
  }
}

function buildAuthUserBlocks(identities) {
  return identities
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
  status = ${sqlLit(identity.inactive ? "INACTIVE" : "ACTIVE")},
  disabled_at = ${identity.inactive ? "now()" : "null"}
from auth.users a
where a.id = u.id and lower(a.email) = lower(${sqlLit(identity.email)});
`,
    )
    .join("\n");
}

function buildSql(allIdentities, { withAcademicTestFixtures = false } = {}) {
  const moduleAccessValues = allIdentities
    .flatMap((identity) => (identity.modules || []).map((module) => `    (${sqlLit(identity.email)}, ${sqlLit(module)})`))
    .join(",\n");

  return `
${buildAuthUserBlocks(allIdentities)}

do $$
declare
  inst uuid;
  role_gsa uuid;
  role_mod uuid;
  role_coord uuid;
  role_place_coord uuid;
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
  gsa_id uuid;
  sec_gsa uuid;
  ui_gsa uuid;
  ui_coord uuid;
  coord_a uuid;
  coord_b uuid;
  fac_a uuid;
  fac_b uuid;
  stu_a uuid;
  stu_b uuid;
  stu_inact uuid;
  sp_a uuid;
  sp_b uuid;
  sp_inact uuid;
  fp_a uuid;
  fp_b uuid;
  ur uuid;
  mod_academics uuid;
  mod_admissions uuid;
  mod_placements uuid;
  uid uuid;
begin
  select id into inst from public.institutions where short_name = 'ISSM' order by created_at asc limit 1;
  if inst is null then
    raise exception 'ISSM institution missing';
  end if;

  select id into role_gsa from public.roles where code = 'GLOBAL_SUPER_ADMIN';
  if role_gsa is null then
    select id into role_gsa from public.roles where code = 'SUPER_ADMIN';
  end if;
  select id into role_mod from public.roles where code = 'MODULE_ADMIN';
  select id into role_coord from public.roles where code = 'FACULTY_COORDINATOR';
  select id into role_place_coord from public.roles where code = 'PLACEMENT_COORDINATOR';
  select id into role_fac from public.roles where code = 'FACULTY';
  select id into role_stu from public.roles where code = 'STUDENT';
  select id into mod_academics from public.modules where code = 'ACADEMICS';
  select id into mod_admissions from public.modules where code = 'ADMISSIONS';
  select id into mod_placements from public.modules where code = 'PLACEMENTS';

  select id into sec_gsa from auth.users where lower(email) = 'security-gsa@issm.test';
  select id into ui_gsa from auth.users where lower(email) = 'gsa-ui@issm.test';
  gsa_id := coalesce(sec_gsa, ui_gsa);

  -- Platform / module roles
  if sec_gsa is not null and role_gsa is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select sec_gsa, role_gsa, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = sec_gsa and role_id = role_gsa);
    update public.user_roles ur
    set status = 'INACTIVE', updated_at = now()
    from public.roles r
    where ur.user_id = sec_gsa and ur.role_id = r.id and r.code = 'SUPER_ADMIN' and ur.status = 'ACTIVE';
  end if;

  if ui_gsa is not null and role_gsa is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select ui_gsa, role_gsa, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = ui_gsa and role_id = role_gsa);
    update public.user_roles ur
    set status = 'INACTIVE', updated_at = now()
    from public.roles r
    where ur.user_id = ui_gsa and ur.role_id = r.id and r.code = 'SUPER_ADMIN' and ur.status = 'ACTIVE';
  end if;

  -- Module admins (UI)
  if role_mod is not null then
    select id into uid from auth.users where lower(email) = 'academics-admin-ui@issm.test';
    if uid is not null and mod_academics is not null then
      insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
      select inst, uid, mod_academics, role_mod, 'ACTIVE', gsa_id
      on conflict (user_id, module_id, role_id) do update set status = 'ACTIVE', updated_at = now();
    end if;
    select id into uid from auth.users where lower(email) = 'admissions-admin-ui@issm.test';
    if uid is not null and mod_admissions is not null then
      insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
      select inst, uid, mod_admissions, role_mod, 'ACTIVE', gsa_id
      on conflict (user_id, module_id, role_id) do update set status = 'ACTIVE', updated_at = now();
    end if;
    select id into uid from auth.users where lower(email) = 'placements-admin-ui@issm.test';
    if uid is not null and mod_placements is not null then
      insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
      select inst, uid, mod_placements, role_mod, 'ACTIVE', gsa_id
      on conflict (user_id, module_id, role_id) do update set status = 'ACTIVE', updated_at = now();
    end if;
  end if;

  -- Placement Coordinator (UI)
  if role_place_coord is not null and mod_placements is not null then
    select id into uid from auth.users where lower(email) = 'placements-coordinator-ui@issm.test';
    if uid is not null then
      insert into public.user_module_roles (institution_id, user_id, module_id, role_id, status, assigned_by)
      select inst, uid, mod_placements, role_place_coord, 'ACTIVE', gsa_id
      on conflict (user_id, module_id, role_id) do update set status = 'ACTIVE', updated_at = now();
    end if;
  end if;

  -- Coordinators / faculty / students (roles)
  select id into ui_coord from auth.users where lower(email) = 'academics-coordinator-ui@issm.test';
  select id into coord_a from auth.users where lower(email) = 'security-coordinator-a@issm.test';
  select id into coord_b from auth.users where lower(email) = 'security-coordinator-b@issm.test';
  select id into fac_a from auth.users where lower(email) = 'security-faculty-a@issm.test';
  select id into fac_b from auth.users where lower(email) = 'security-faculty-b@issm.test';
  select id into stu_a from auth.users where lower(email) = 'security-student-a@issm.test';
  select id into stu_b from auth.users where lower(email) = 'security-student-b@issm.test';
  select id into stu_inact from auth.users where lower(email) = 'security-inactive-student@issm.test';

  if ui_coord is not null and role_coord is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select ui_coord, role_coord, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = ui_coord and role_id = role_coord);
  end if;
  if coord_a is not null and role_coord is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select coord_a, role_coord, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = coord_a and role_id = role_coord);
  end if;
  if coord_b is not null and role_coord is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select coord_b, role_coord, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = coord_b and role_id = role_coord);
  end if;

  select id into uid from auth.users where lower(email) = 'academics-faculty-ui@issm.test';
  if uid is not null and role_fac is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select uid, role_fac, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = uid and role_id = role_fac);
  end if;
  if fac_a is not null and role_fac is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select fac_a, role_fac, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = fac_a and role_id = role_fac);
  end if;
  if fac_b is not null and role_fac is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select fac_b, role_fac, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = fac_b and role_id = role_fac);
  end if;

  select id into uid from auth.users where lower(email) = 'academics-student-ui@issm.test';
  if uid is not null and role_stu is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select uid, role_stu, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = uid and role_id = role_stu);
  end if;
  select id into uid from auth.users where lower(email) = 'placements-student-ui@issm.test';
  if uid is not null and role_stu is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select uid, role_stu, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = uid and role_id = role_stu);
  end if;
  if stu_a is not null and role_stu is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select stu_a, role_stu, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = stu_a and role_id = role_stu);
  end if;
  if stu_b is not null and role_stu is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select stu_b, role_stu, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = stu_b and role_id = role_stu);
  end if;
  if stu_inact is not null and role_stu is not null then
    insert into public.user_roles (user_id, role_id, status, assigned_by)
    select stu_inact, role_stu, 'ACTIVE', gsa_id
    where not exists (select 1 from public.user_roles where user_id = stu_inact and role_id = role_stu);
  end if;

  -- Module access for all provisioned identities
  insert into public.user_module_access (institution_id, user_id, module, status, granted_by)
  select inst, u.id, m.module, 'ACTIVE', gsa_id
  from (values
${moduleAccessValues}
  ) as m(email, module)
  join auth.users u on lower(u.email) = lower(m.email)
  on conflict (user_id, module) do update set status = 'ACTIVE', updated_at = now(), granted_by = excluded.granted_by;

  -- GSA: Placements remains opt-in in user_module_access (app still bypasses for GLOBAL_SUPER_ADMIN)
  delete from public.user_module_access uma
  using auth.users au
  where uma.user_id = au.id
    and lower(au.email) in ('security-gsa@issm.test', 'gsa-ui@issm.test')
    and uma.module = 'PLACEMENTS';

  -- Admissions officer staff membership (UI) — operational ADMISSIONS_ADMIN only when table exists
  if to_regclass('public.admissions_staff_memberships') is not null then
    select id into uid from auth.users where lower(email) = 'admissions-officer-ui@issm.test';
    if uid is not null then
      insert into public.admissions_staff_memberships (
        institution_id, user_id, role_code, status, created_by, updated_by
      )
      select inst, uid, 'ADMISSIONS_ADMIN', 'ACTIVE', gsa_id, gsa_id
      where not exists (
        select 1 from public.admissions_staff_memberships asm
        where asm.institution_id = inst and asm.user_id = uid
      );
      update public.admissions_staff_memberships
      set role_code = 'ADMISSIONS_ADMIN', status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
      where institution_id = inst and user_id = uid;
    end if;
  end if;

  -- Academics TEST_* masters: explicit opt-in only
  if ${withAcademicTestFixtures ? "true" : "false"} then
    -- Minimal academic fixtures (TEST_* masters kept / upserted / reactivated)
    insert into public.academic_years (institution_id, code, name, starts_on, ends_on, status, created_by, updated_by)
    select inst, 'TEST_YEAR_2026', 'TEST Academic Year 2026', '2026-01-01', '2026-12-31', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.academic_years where code = 'TEST_YEAR_2026');
    update public.academic_years
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where code = 'TEST_YEAR_2026' and status is distinct from 'ACTIVE';
    select id into year_id from public.academic_years where code = 'TEST_YEAR_2026';

    insert into public.programmes (institution_id, code, name, description, status, created_by, updated_by)
    select inst, 'TEST_PA', 'TEST_PROGRAMME_A', 'DEVELOPMENT TEST DATA ONLY', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.programmes where code = 'TEST_PA');
    insert into public.programmes (institution_id, code, name, description, status, created_by, updated_by)
    select inst, 'TEST_PB', 'TEST_PROGRAMME_B', 'DEVELOPMENT TEST DATA ONLY', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.programmes where code = 'TEST_PB');
    update public.programmes
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where code in ('TEST_PA', 'TEST_PB') and status is distinct from 'ACTIVE';
    select id into prog_a from public.programmes where code = 'TEST_PA';
    select id into prog_b from public.programmes where code = 'TEST_PB';

    insert into public.batches (institution_id, programme_id, academic_year_id, name, code, status, created_by, updated_by)
    select inst, prog_a, year_id, 'TEST_BATCH_A', 'TEST_BA', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.batches where programme_id = prog_a and name = 'TEST_BATCH_A');
    insert into public.batches (institution_id, programme_id, academic_year_id, name, code, status, created_by, updated_by)
    select inst, prog_b, year_id, 'TEST_BATCH_B', 'TEST_BB', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.batches where programme_id = prog_b and name = 'TEST_BATCH_B');
    update public.batches
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where name in ('TEST_BATCH_A', 'TEST_BATCH_B') and status is distinct from 'ACTIVE';
    select id into batch_a from public.batches where programme_id = prog_a and name = 'TEST_BATCH_A';
    select id into batch_b from public.batches where programme_id = prog_b and name = 'TEST_BATCH_B';

    insert into public.semesters (institution_id, programme_id, name, sequence_no, status, created_by, updated_by)
    select inst, prog_a, 'TEST_SEMESTER_1', 1, 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.semesters where programme_id = prog_a and name = 'TEST_SEMESTER_1');
    insert into public.semesters (institution_id, programme_id, name, sequence_no, status, created_by, updated_by)
    select inst, prog_b, 'TEST_SEMESTER_1', 1, 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.semesters where programme_id = prog_b and name = 'TEST_SEMESTER_1');
    update public.semesters s
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where s.name = 'TEST_SEMESTER_1'
      and s.programme_id in (prog_a, prog_b)
      and s.status is distinct from 'ACTIVE';
    select id into sem_a from public.semesters where programme_id = prog_a and name = 'TEST_SEMESTER_1';
    select id into sem_b from public.semesters where programme_id = prog_b and name = 'TEST_SEMESTER_1';

    insert into public.sections (institution_id, batch_id, semester_id, name, code, status, created_by, updated_by)
    select inst, batch_a, sem_a, 'TEST_SECTION_A', 'TEST_SA', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.sections where batch_id = batch_a and name = 'TEST_SECTION_A');
    insert into public.sections (institution_id, batch_id, semester_id, name, code, status, created_by, updated_by)
    select inst, batch_b, sem_b, 'TEST_SECTION_B', 'TEST_SB', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.sections where batch_id = batch_b and name = 'TEST_SECTION_B');
    update public.sections
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where name in ('TEST_SECTION_A', 'TEST_SECTION_B') and status is distinct from 'ACTIVE';
    select id into sec_a from public.sections where batch_id = batch_a and name = 'TEST_SECTION_A';
    select id into sec_b from public.sections where batch_id = batch_b and name = 'TEST_SECTION_B';

    insert into public.subjects (institution_id, programme_id, semester_id, code, name, status, created_by, updated_by)
    select inst, prog_a, sem_a, 'TEST_SUBJECT_A', 'TEST Subject A', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.subjects where programme_id = prog_a and code = 'TEST_SUBJECT_A');
    insert into public.subjects (institution_id, programme_id, semester_id, code, name, status, created_by, updated_by)
    select inst, prog_b, sem_b, 'TEST_SUBJECT_B', 'TEST Subject B', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.subjects where programme_id = prog_b and code = 'TEST_SUBJECT_B');
    update public.subjects
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where code in ('TEST_SUBJECT_A', 'TEST_SUBJECT_B') and status is distinct from 'ACTIVE';
    select id into sub_a from public.subjects where programme_id = prog_a and code = 'TEST_SUBJECT_A';
    select id into sub_b from public.subjects where programme_id = prog_b and code = 'TEST_SUBJECT_B';


  else
    -- Default: never create/reactivate TEST_* masters. Prefer active MBA for UI coordinator scope.
    select id into prog_a from public.programmes where code = 'MBA' and status = 'ACTIVE' limit 1;
    prog_b := null;
  end if;

  -- SECURITY student / faculty profiles + enrolments / assignments
  if stu_a is not null then
    insert into public.student_profiles (institution_id, user_id, register_number, full_name, official_email, status, created_by, updated_by)
    select inst, stu_a, 'TEST-STU-A', 'SECURITY Student A', 'security-student-a@issm.test', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.student_profiles where user_id = stu_a);
  end if;
  if stu_b is not null then
    insert into public.student_profiles (institution_id, user_id, register_number, full_name, official_email, status, created_by, updated_by)
    select inst, stu_b, 'TEST-STU-B', 'SECURITY Student B', 'security-student-b@issm.test', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.student_profiles where user_id = stu_b);
  end if;
  if stu_inact is not null then
    insert into public.student_profiles (institution_id, user_id, register_number, full_name, official_email, status, created_by, updated_by)
    select inst, stu_inact, 'TEST-STU-INACT', 'SECURITY Inactive Student', 'security-inactive-student@issm.test', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.student_profiles where user_id = stu_inact);
  end if;
  if fac_a is not null then
    insert into public.faculty_profiles (institution_id, user_id, employee_id, full_name, official_email, department, designation, status, created_by, updated_by)
    select inst, fac_a, 'TEST-FAC-A', 'SECURITY Faculty A', 'security-faculty-a@issm.test', 'TEST', 'TEST Faculty', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.faculty_profiles where user_id = fac_a);
  end if;
  if fac_b is not null then
    insert into public.faculty_profiles (institution_id, user_id, employee_id, full_name, official_email, department, designation, status, created_by, updated_by)
    select inst, fac_b, 'TEST-FAC-B', 'SECURITY Faculty B', 'security-faculty-b@issm.test', 'TEST', 'TEST Faculty', 'ACTIVE', gsa_id, gsa_id
    where not exists (select 1 from public.faculty_profiles where user_id = fac_b);
  end if;

  -- Keep SECURITY harness profiles ACTIVE when present (except explicit inactive student).
  if stu_a is not null then
    update public.student_profiles
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where user_id = stu_a and status is distinct from 'ACTIVE';
  end if;
  if stu_b is not null then
    update public.student_profiles
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where user_id = stu_b and status is distinct from 'ACTIVE';
  end if;
  if stu_inact is not null then
    update public.student_profiles
    set status = 'INACTIVE', updated_by = gsa_id, updated_at = now()
    where user_id = stu_inact and status is distinct from 'INACTIVE';
  end if;
  if fac_a is not null then
    update public.faculty_profiles
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where user_id = fac_a and status is distinct from 'ACTIVE';
  end if;
  if fac_b is not null then
    update public.faculty_profiles
    set status = 'ACTIVE', updated_by = gsa_id, updated_at = now()
    where user_id = fac_b and status is distinct from 'ACTIVE';
  end if;

  select id into sp_a from public.student_profiles where user_id = stu_a;
  select id into sp_b from public.student_profiles where user_id = stu_b;
  select id into sp_inact from public.student_profiles where user_id = stu_inact;
  select id into fp_a from public.faculty_profiles where user_id = fac_a;
  select id into fp_b from public.faculty_profiles where user_id = fac_b;

  if ${withAcademicTestFixtures ? "true" : "false"} then
    if sp_a is not null then
      insert into public.student_academic_enrolments (
        institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
      )
      select inst, sp_a, prog_a, batch_a, sem_a, sec_a, 'ACTIVE', '2026-01-01', gsa_id
      where not exists (select 1 from public.student_academic_enrolments where student_profile_id = sp_a and status = 'ACTIVE');
    end if;
    if sp_b is not null then
      insert into public.student_academic_enrolments (
        institution_id, student_profile_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
      )
      select inst, sp_b, prog_b, batch_b, sem_b, sec_b, 'ACTIVE', '2026-01-01', gsa_id
      where not exists (select 1 from public.student_academic_enrolments where student_profile_id = sp_b and status = 'ACTIVE');
    end if;

    if fp_a is not null then
      insert into public.faculty_assignments (
        institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
      )
      select inst, fp_a, sub_a, prog_a, batch_a, sem_a, sec_a, 'ACTIVE', '2026-01-01', gsa_id
      where not exists (
        select 1 from public.faculty_assignments
        where faculty_profile_id = fp_a and subject_id = sub_a and section_id = sec_a and status = 'ACTIVE'
      );
    end if;
    if fp_b is not null then
      insert into public.faculty_assignments (
        institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, status, effective_from, created_by
      )
      select inst, fp_b, sub_b, prog_b, batch_b, sem_b, sec_b, 'ACTIVE', '2026-01-01', gsa_id
      where not exists (
        select 1 from public.faculty_assignments
        where faculty_profile_id = fp_b and subject_id = sub_b and section_id = sec_b and status = 'ACTIVE'
      );
    end if;


  end if;

  -- SECURITY coordinator scopes (TEST programmes) — opt-in fixtures only
  if ${withAcademicTestFixtures ? "true" : "false"} then
    -- Coordinator scopes: SECURITY A→PA, B→PB; UI coordinator → PA
    if coord_a is not null then
      select ur.id into ur from public.user_roles ur where ur.user_id = coord_a and ur.role_id = role_coord;
      insert into public.user_role_scopes (user_role_id, programme_id)
      select ur, prog_a
      where ur is not null and not exists (
        select 1 from public.user_role_scopes where user_role_id = ur and programme_id = prog_a
      );
    end if;
    if coord_b is not null then
      select ur.id into ur from public.user_roles ur where ur.user_id = coord_b and ur.role_id = role_coord;
      insert into public.user_role_scopes (user_role_id, programme_id)
      select ur, prog_b
      where ur is not null and not exists (
        select 1 from public.user_role_scopes where user_role_id = ur and programme_id = prog_b
      );
    end if;

  end if;

  -- UI coordinator scope uses prog_a (TEST_PA when fixtures enabled, else active MBA)
  if ui_coord is not null then
    select ur.id into ur from public.user_roles ur where ur.user_id = ui_coord and ur.role_id = role_coord;
    if ur is not null and prog_a is not null then
      insert into public.user_role_scopes (user_role_id, programme_id)
      select ur, prog_a
      where not exists (
        select 1 from public.user_role_scopes where user_role_id = ur and programme_id = prog_a
      );
    end if;
    -- Default provision must not leave the UI coordinator scoped only to archived TEST masters.
    if not ${withAcademicTestFixtures ? "true" : "false"} and ur is not null then
      delete from public.user_role_scopes urs
      using public.programmes p
      where urs.user_role_id = ur
        and urs.programme_id = p.id
        and (
          p.code like 'TEST_%'
          or p.status = 'ARCHIVED'
        )
        and p.code is distinct from 'MBA'
        and p.code is distinct from 'PGPM';
    end if;
  end if;
end $$;
`;
}

function printHandoff(uiWithPasswords) {
  const byLabel = Object.fromEntries(uiWithPasswords.map((i) => [i.label, i]));
  const lines = [
    "=== ONE-TIME PASSWORD HANDOFF (LOCAL ONLY) ===",
    "PLACEMENTS — MANAGER / DEVELOPER REVIEW",
    "",
    "Placement Head",
    `Email: ${byLabel.uiPlacementsHead.email}`,
    `Password: ${byLabel.uiPlacementsHead.password}`,
    "",
    "Placement Coordinator",
    `Email: ${byLabel.uiPlacementsCoordinator.email}`,
    `Password: ${byLabel.uiPlacementsCoordinator.password}`,
    "",
    "Placement Student",
    `Email: ${byLabel.uiPlacementsStudent.email}`,
    `Password: ${byLabel.uiPlacementsStudent.password}`,
    "",
    "ADMISSIONS — DEVELOPER REVIEW",
    "",
    "Admissions Admin",
    `Email: ${byLabel.uiAdmissionsAdmin.email}`,
    `Password: ${byLabel.uiAdmissionsAdmin.password}`,
    "",
    "Admissions Officer",
    `Email: ${byLabel.uiAdmissionsOfficer.email}`,
    `Password: ${byLabel.uiAdmissionsOfficer.password}`,
    "=== END HANDOFF ===",
  ];
  console.log(lines.join("\n"));
}

async function main() {
  const envMap = loadEnvFile();
  applyEnv(envMap);
  const url = required("NEXT_PUBLIC_SUPABASE_URL");
  assertDevProjectAllowed(url);
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const pat = required("SUPABASE_ACCESS_TOKEN");

  const usedPasswords = new Set();
  function uniquePassword() {
    let pw;
    do {
      pw = generatePassword();
    } while (usedPasswords.has(pw));
    usedPasswords.add(pw);
    return pw;
  }

  const envUpdates = {};

  const allSpecs = [...UI_IDENTITIES, ...SECURITY_IDENTITIES];
  const withPasswords = allSpecs.map((identity) => {
    const password = uniquePassword();
    envUpdates[identity.envEmail] = identity.email;
    envUpdates[identity.envPassword] = password;
    for (const key of identity.aliasEnvEmail || []) envUpdates[key] = identity.email;
    for (const key of identity.aliasEnvPassword || []) envUpdates[key] = password;
    return { ...identity, password };
  });

  const withAcademicTestFixtures = resolveAcademicTestFixturesFlag(
    process.env,
    process.argv,
  );
  await applySql(
    pat,
    `phase08h_dev_identities_${Date.now()}`,
    buildSql(withPasswords, { withAcademicTestFixtures }),
  );
  console.log("academic_test_fixtures=" + (withAcademicTestFixtures ? "ON" : "OFF"));

  const identitiesMap = loadIdentitiesEnvFile();
  upsertEnv(identitiesMap, envUpdates, OBSOLETE_IDENTITY_ENV_KEYS, IDENTITIES_ENV_FILE);

  // Keep runtime .env.local free of human-review passwords; strip obsolete identity keys only.
  const runtimeMap = loadEnvFile();
  const runtimeClean = { ...runtimeMap };
  for (const key of [
    ...OBSOLETE_IDENTITY_ENV_KEYS,
    ...Object.keys(envUpdates).filter((k) => k.startsWith("DEV_") || k.startsWith("SECURITY_E2E_") || k.startsWith("E2E_")),
  ]) {
    delete runtimeClean[key];
  }
  writeFileSync(
    ENV_FILE,
    `${Object.keys(runtimeClean)
      .map((key) => `${key}=${runtimeClean[key]}`)
      .join("\n")}\n`,
    "utf8",
  );

  console.log("provision_status=OK");
  console.log("phase=8H");
  console.log("ui_identities=" + UI_IDENTITIES.map((i) => i.label).join(","));
  console.log("security_identities=" + SECURITY_IDENTITIES.map((i) => i.label).join(","));
  console.log("passwords=[REDACTED]");
  console.log("wrote_env_identities_local=YES");
  console.log("obsolete_e2e_keys_removed=" + OBSOLETE_IDENTITY_ENV_KEYS.join(","));

  if (process.env.PROVISION_HANDOFF === "1") {
    printHandoff(withPasswords.filter((i) => i.envEmail.startsWith("DEV_")));
  }
}

const isDirectRun =
  process.argv[1] &&
  String(process.argv[1]).replace(/\\/g, "/").endsWith("/scripts/provision-dev-identities.mjs");

if (isDirectRun) {
  main().catch((error) => {
    console.error("provision_status=FAIL");
    console.error(redact(error instanceof Error ? error.message : JSON.stringify(error)).slice(0, 500));
    process.exit(1);
  });
}

/** Explicit opt-in only — default identity provision never seeds Academics TEST masters. */
function resolveAcademicTestFixturesFlag(env = process.env, argv = process.argv) {
  return env.PROVISION_ACADEMIC_TEST_FIXTURES === "1" || argv.includes("--with-academic-test-fixtures");
}

export { buildSql, resolveAcademicTestFixturesFlag };
