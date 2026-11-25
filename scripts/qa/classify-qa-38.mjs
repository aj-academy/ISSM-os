/**
 * QA-only, fail-closed classification of ALL 38 QA `public.users` accounts
 * (QA Supabase wfjfqrhrvfxhtehipnwv: 35 ISSM + 3 XINST05B) as `TEST`
 * (`38 TEST`, `0 REAL`, `0 UNKNOWN` application users), plus institution-specific,
 * role-bounded `TEST` scope memberships.
 *
 * Replaces the superseded Cohort-16 proposal (`classify-qa-cohort16.mjs`) per the
 * 2026-11-19 owner confirmation that QA contains zero genuine college users.
 * The 4 Auth-only QA identities without `public.users` rows are inspected
 * separately and left untouched.
 *
 * Modes (exactly one):
 *   --preflight          (default) read-only checks + fresh logical snapshot written to .qa-snapshots/
 *   --simulate-rollback  applies the 38-user classification + scoped memberships INSIDE a
 *                        transaction that is always rolled back, reporting before/after access
 *                        across all 38 QA users
 *   --execute            REAL write (Phase A only: users + data_scopes + data_scope_memberships).
 *                        Requires --confirm-qa=wfjfqrhrvfxhtehipnwv and --snapshot=<file>
 *   --verify             read-only DB state checks + rolled-back authenticated access matrix (all 38 users)
 *
 * Never touches Production (ulfpefapjpglqrqbmgxp), ignores .env.local, never prints tokens/secrets,
 * never applies Migration 8 or any operational backfill.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  parseEnvContent,
} from "../lib/qa-runtime-guard.mjs";

export const ISSM_INSTITUTION_ID = "6131c818-b55b-4ca1-9c48-0d885c32bc8d";
export const XINST_B_INSTITUTION_ID = "667e2d8d-cdb5-4702-bbc5-a41d2aa4f5ba";
export const REAL_SCOPE_IDS = [
  "f06c92a4-7de9-44b2-ba4e-57843c0d80c2",
  "47014b5d-16f4-4120-b4e0-bde9e324cf63",
];
const SNAPSHOT_DIR = path.join(process.cwd(), ".qa-snapshots");
const SNAPSHOT_MAX_AGE_MS = 60 * 60 * 1000;
const SYNTHETIC_EMAIL =
  /@(issm\.test|issm-qa\.test|issm-dev\.test|issm\.dev|issm\.example|example\.test)$|@xinst-qa-[0-9]+\.test$/i;
const CLASSIFY_REASON = "QA owner-confirmed 38-user TEST classification 2026-11-19";

/** 12 PROVISION_MANIFEST accounts in ISSM (provision-dev-identities.mjs / provision-admissions-uat-identities.mjs). */
const PROVISION_MANIFEST_COHORT = [
  ["d802b7e3-a63e-480a-b5db-e98765f12b98", "academics-admin-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Academic Admin UI"],
  ["b187c501-38ee-4a5c-ad49-ccb9a6f252b9", "academics-coordinator-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Academic Coordinator UI"],
  ["abb3cdb0-c15e-4fa4-bc5a-2c607cd2279e", "academics-faculty-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Subject Faculty UI"],
  ["6bd3ee13-7dec-40e6-9ad5-88bd635c6125", "academics-student-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Dual-Module Student UI"],
  ["73a3f720-89ea-4bb5-a8f2-bdf81fd9cb7a", "admissions-admin-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Admissions Admin UI"],
  ["d8bb4da8-bfc1-410d-bd5d-3010e7f2688d", "admissions-counsellor-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Admissions Counsellor UI"],
  ["ffde43c1-1476-4298-829c-adcb0c2b236a", "admissions-manager-ui@issm.test", ISSM_INSTITUTION_ID, "Admissions Manager UI"],
  ["df024234-4bb1-4791-b651-06e02b696a0c", "admissions-officer-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Admissions Officer UI"],
  ["6d88e4cc-e755-4117-9a03-c30bbe51b9b9", "gsa-ui@issm.test", ISSM_INSTITUTION_ID, "QA UI Global Super Admin"],
  ["35a14c77-3ced-43b6-9493-223dd69e7fbe", "placements-admin-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Placements Admin UI"],
  ["8c1fa4e5-c0a5-4e27-9082-3a08fa638c80", "placements-coordinator-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Placements Coordinator UI"],
  ["0b030e93-56c5-4386-9ced-ae8a5a1f6e2f", "placements-student-ui@issm.test", ISSM_INSTITUTION_ID, "QA_REVIEW Placements Student UI"],
];

/**
 * 26 ADMIN_VERIFIED accounts (23 ISSM + 3 XINST05B), backed by the 2026-11-19
 * owner confirmation that ALL 38 QA public.users accounts are test identities.
 */
const ADMIN_VERIFIED_COHORT = [
  // QA_REVIEW Class Teacher + Active Test Students (4)
  ["beb3d61f-2441-4b3e-aeda-765af8867f63", "academics-class-teacher-ui@issm.test", ISSM_INSTITUTION_ID, "E5 attendance class teacher fixture + owner 2026-11-19 confirm"],
  ["afd8c510-0b0d-4325-bf60-7d9cff2380da", "p0.p010682301@issm-qa.test", ISSM_INSTITUTION_ID, "P0 audit QA student fixture + owner 2026-11-19 confirm"],
  ["d88d2f83-920d-4076-8b4e-28fd8ba12d52", "pr301-confirm-gap-1793344586712@example.test", ISSM_INSTITUTION_ID, "pr301-qa-gap-acceptance generated student + owner 2026-11-19 confirm"],
  ["e177e56c-d6b4-460d-b08d-bccfc9b0e064", "pr301-confirm-gap-1793344846231@example.test", ISSM_INSTITUTION_ID, "pr301-qa-gap-acceptance generated student + owner 2026-11-19 confirm"],
  // Unprofiled / Role-Fixture / Negative-Isolation ISSM Accounts (14)
  ["9692dee6-36cf-4dd3-8c4f-d4d436a61c8a", "academics-student-qa@issm.test", ISSM_INSTITUTION_ID, "QA Academics student RBAC fixture + owner 2026-11-19 confirm"],
  ["a9465afe-2825-4198-bd26-7c44284d10b4", "faculty-qa@issm.test", ISSM_INSTITUTION_ID, "QA Faculty RBAC fixture + owner 2026-11-19 confirm"],
  ["f7ddbb94-04ab-4f4a-8c28-74e78c7fb92c", "faculty-coordinator-qa@issm.test", ISSM_INSTITUTION_ID, "QA Faculty Coordinator fixture + owner 2026-11-19 confirm"],
  ["0ee1d72b-a318-48c2-b2b3-d2d00a1893ca", "application-reviewer-qa@issm.test", ISSM_INSTITUTION_ID, "QA Admissions Reviewer fixture + owner 2026-11-19 confirm"],
  ["25720185-e920-418c-9334-449d6337552d", "panel-member-qa@issm.test", ISSM_INSTITUTION_ID, "QA Interview Panel fixture + owner 2026-11-19 confirm"],
  ["837688ac-9bc6-4406-b340-6ac64bb11d47", "placement-coordinator-qa@issm.test", ISSM_INSTITUTION_ID, "QA Placement Coordinator fixture + owner 2026-11-19 confirm"],
  ["1e4688b1-65c4-4465-9ee5-85e2c930ee58", "placements-head-qa@issm.test", ISSM_INSTITUTION_ID, "QA Placement Head fixture + owner 2026-11-19 confirm"],
  ["e77a570e-5a34-4e78-aa3d-377ed5e1fd16", "placements-student-qa@issm.test", ISSM_INSTITUTION_ID, "QA Placement Student fixture + owner 2026-11-19 confirm"],
  ["dc85b752-b915-47af-aa5e-99078e875328", "counsellor-b-scope342-1794559662909@issm.test", ISSM_INSTITUTION_ID, "Scope 342 counsellor B negative fixture + owner 2026-11-19 confirm"],
  ["ff02ba03-2ec2-4dd3-aa4f-6244bd8ae6b6", "counsellor-b-scope342@issm.test", ISSM_INSTITUTION_ID, "Scope 342 counsellor B fixture + owner 2026-11-19 confirm"],
  ["323a4a40-f5d1-45cb-ac29-ec08474dd403", "phase4-gsa-wfjfqr@issm-qa.test", ISSM_INSTITUTION_ID, "ALU Phase 4 admissions test fixture + owner 2026-11-19 confirm"],
  ["8a4256dd-3e23-47f8-ae03-6f86a91276b3", "pr301-confirm-gap-1793343742821@example.test", ISSM_INSTITUTION_ID, "pr301 orphan gap test fixture + owner 2026-11-19 confirm"],
  ["62a4cb61-7c67-42b2-89b4-bb9a265b54a8", "pr301-confirm-gap-1793344052130@example.test", ISSM_INSTITUTION_ID, "pr301 orphan gap test fixture + owner 2026-11-19 confirm"],
  ["bd4ae548-a3f4-40a2-9531-60a45e2ee3ba", "pr301-confirm-gap-1793344259037@example.test", ISSM_INSTITUTION_ID, "pr301 orphan gap test fixture + owner 2026-11-19 confirm"],
  // ISSM Vendor Portal Fixtures (5)
  ["60b8cc40-c0c2-4652-b12d-7dabb5376c2d", "pr294.reuse.72484816@issm.dev", ISSM_INSTITUTION_ID, "PR #294 vendor reuse test fixture + owner 2026-11-19 confirm"],
  ["60bfc330-cb30-4f68-b302-8d58d83a4c23", "vendor-portal-qa@issm.test", ISSM_INSTITUTION_ID, "QA vendor portal fixture + owner 2026-11-19 confirm"],
  ["73ec9a2a-b365-49d2-a5b0-4ddbdf9b3c7d", "vendor.a.portal.uat@issm-dev.test", ISSM_INSTITUTION_ID, "UAT vendor A portal fixture + owner 2026-11-19 confirm"],
  ["976f4e64-37e8-4446-a1bb-f5e4d71d6a65", "vendor.b.portal.uat@issm-dev.test", ISSM_INSTITUTION_ID, "UAT vendor B portal fixture + owner 2026-11-19 confirm"],
  ["71bf3e97-a705-4e8c-b2a4-c99e76eaa12a", "vendor.portal.uat@issm.dev", ISSM_INSTITUTION_ID, "UAT vendor portal fixture + owner 2026-11-19 confirm"],
  // XINST05B Cross-Institution Isolation Cohort (3)
  ["cae72eef-b0df-4a4e-92a4-00989821a650", "xinst-b-adm-admin@xinst-qa-20261105.test", XINST_B_INSTITUTION_ID, "XINST05B cross-institution admissions admin fixture + owner 2026-11-19 confirm"],
  ["3f9f8852-ec99-4de8-9474-91af1bbcbfe9", "xinst-b-plc-coord@xinst-qa-20261105.test", XINST_B_INSTITUTION_ID, "XINST05B cross-institution placement coord fixture + owner 2026-11-19 confirm"],
  ["790bed63-feeb-4af1-a2fa-5038ca413450", "xinst-b-student@xinst-qa-20261105.test", XINST_B_INSTITUTION_ID, "XINST05B cross-institution student fixture + owner 2026-11-19 confirm"],
];

export const COHORT_38 = [
  ...PROVISION_MANIFEST_COHORT.map(([id, email, institutionId, source]) => ({
    id,
    email,
    institutionId,
    evidence: "PROVISION_MANIFEST",
    source,
  })),
  ...ADMIN_VERIFIED_COHORT.map(([id, email, institutionId, source]) => ({
    id,
    email,
    institutionId,
    evidence: "ADMIN_VERIFIED",
    source,
  })),
];
export const COHORT_38_IDS = COHORT_38.map((c) => c.id);

export const AUTH_ONLY_4_EXPECTED = [
  "2eb14a35-6741-412c-a0c6-9ca5ec619eb6",
  "093a0010-6dcb-42e4-82b4-2b8ed028f4c9",
  "63e6f348-db84-4687-ba4b-fe169bd95d62",
  "2c20bee7-40ed-460d-af5d-897e920d1377",
];

/**
 * Institution-specific, role-bounded collaborative memberships inside ISSM
 * (`memberEmail` -> granted read access to `ownerEmail`'s private TEST scope, in
 * addition to each user's automatic self-membership created by trigger
 * `users_sync_data_scope_membership`).
 *
 * Notice what is intentionally NOT shared:
 * - Zero ISSM <-> XINST05B cross-institution memberships
 * - Zero XINST05B intra-institution cross-user memberships (3 self-only scopes)
 * - Zero student-to-student cross-scope memberships
 * - Zero Academic Faculty/Class Teacher/Coordinator <-> Admissions/Placements CRM overlap
 * - Zero access to isolated negative fixtures (counsellor-b-scope342*, ALU phase4-gsa, -qa*, vendors, pr301 orphans)
 */
const ISSM_GSA = ["gsa-ui@issm.test"];
const ISSM_ACAD_STAFF = [
  "academics-admin-ui@issm.test",
  "academics-coordinator-ui@issm.test",
  "academics-faculty-ui@issm.test",
  "academics-class-teacher-ui@issm.test",
];
const ISSM_ACAD_TEACHING_OWNERS = [
  "academics-admin-ui@issm.test",
  "academics-faculty-ui@issm.test",
  "academics-class-teacher-ui@issm.test",
];
const ISSM_QA_REVIEW_STUDENTS = [
  "academics-student-ui@issm.test",
  "placements-student-ui@issm.test",
  "p0.p010682301@issm-qa.test",
  "pr301-confirm-gap-1793344586712@example.test",
  "pr301-confirm-gap-1793344846231@example.test",
];
const ISSM_ADM_STAFF = [
  "admissions-admin-ui@issm.test",
  "admissions-manager-ui@issm.test",
  "admissions-officer-ui@issm.test",
  "admissions-counsellor-ui@issm.test",
];
const ISSM_ADM_APPLICANT_OWNERS = [
  "p0.p010682301@issm-qa.test",
  "pr301-confirm-gap-1793344586712@example.test",
  "academics-admin-ui@issm.test",
  "gsa-ui@issm.test",
];
const ISSM_PLC_STAFF = [
  "placements-admin-ui@issm.test",
  "placements-coordinator-ui@issm.test",
];
const ISSM_PLC_DRIVE_OWNERS = ["placements-admin-ui@issm.test"];
const ISSM_VENDORS = [
  "pr294.reuse.72484816@issm.dev",
  "vendor-portal-qa@issm.test",
  "vendor.a.portal.uat@issm-dev.test",
  "vendor.b.portal.uat@issm-dev.test",
  "vendor.portal.uat@issm.dev",
];

function buildExtraMembershipPairs() {
  const seen = new Set();
  const pairs = [];
  const add = (memberEmails, ownerEmails, reason) => {
    for (const memberEmail of memberEmails) {
      for (const ownerEmail of ownerEmails) {
        if (memberEmail === ownerEmail) continue;
        const key = `${memberEmail}=>${ownerEmail}`;
        if (seen.has(key)) continue;
        seen.add(key);
        pairs.push({ memberEmail, ownerEmail, reason });
      }
    }
  };

  // GSA platform oversight over active ISSM QA_REVIEW UI workflow scopes
  add(
    ISSM_GSA,
    [...ISSM_ACAD_STAFF, ...ISSM_ADM_STAFF, ...ISSM_PLC_STAFF, ...ISSM_QA_REVIEW_STUDENTS],
    "GSA ISSM UI sandbox oversight",
  );
  // Academics UI staff: shared Academic staff + QA_REVIEW student scopes (+ admissions-admin-ui for Admissions->Academics handover view by acad-admin)
  add(ISSM_ACAD_STAFF, [...ISSM_ACAD_STAFF, ...ISSM_QA_REVIEW_STUDENTS], "ISSM QA_REVIEW Academics workflow");
  add(["academics-admin-ui@issm.test"], ["admissions-admin-ui@issm.test"], "Academic Admin confirmed-handover visibility");
  // QA_REVIEW students read Academic teaching scopes and Placement drive scopes (never each other or Admissions)
  add(ISSM_QA_REVIEW_STUDENTS, ISSM_ACAD_TEACHING_OWNERS, "QA_REVIEW students read Academic sessions/assessments");
  add(
    ["academics-student-ui@issm.test", "placements-student-ui@issm.test", "p0.p010682301@issm-qa.test"],
    ISSM_PLC_DRIVE_OWNERS,
    "Placement-active QA_REVIEW students read Placement drives",
  );
  // Admissions UI staff: shared Admissions UI + admitted student applicant / GSA vendor scopes (+ vendor portal admin visibility for admissions-admin-ui)
  add(ISSM_ADM_STAFF, [...ISSM_ADM_STAFF, ...ISSM_ADM_APPLICANT_OWNERS], "ISSM QA_REVIEW Admissions workflow");
  add(["admissions-admin-ui@issm.test"], ISSM_VENDORS, "Admissions Admin vendor portal oversight");
  // Placements UI staff: shared Placements UI + QA_REVIEW student placement identities
  add(ISSM_PLC_STAFF, [...ISSM_PLC_STAFF, ...ISSM_QA_REVIEW_STUDENTS], "ISSM QA_REVIEW Placements workflow");

  return pairs;
}

export const EXTRA_MEMBERSHIP_PAIRS = buildExtraMembershipPairs();

const byEmailMap = new Map(COHORT_38.map((u) => [u.email, u]));
export const EXTRA_MEMBERSHIP_UUID_PAIRS = EXTRA_MEMBERSHIP_PAIRS.map((p) => {
  const m = byEmailMap.get(p.memberEmail);
  const o = byEmailMap.get(p.ownerEmail);
  if (!m || !o || m.institutionId !== o.institutionId) {
    throw new Error(`Invalid membership pair: ${p.memberEmail} -> ${p.ownerEmail}`);
  }
  return { memberId: m.id, ownerId: o.id, institutionId: m.institutionId, memberEmail: p.memberEmail, ownerEmail: p.ownerEmail, reason: p.reason };
});

export const EXPECTED_AFTER = {
  testUsers: 38,
  unknownUsers: 0,
  realUsers: 0,
  issmTestUsers: 35,
  xinstTestUsers: 3,
  manifestEvidence: PROVISION_MANIFEST_COHORT.length,
  adminVerifiedEvidence: ADMIN_VERIFIED_COHORT.length,
  scopes: 40, // 2 existing REAL + 38 new TEST
  testScopes: 38, // 35 ISSM + 3 XINST05B
  issmTestScopes: 35,
  xinstTestScopes: 3,
  selfMemberships: 38, // 35 ISSM + 3 XINST05B
  extraWorkflowMemberships: EXTRA_MEMBERSHIP_UUID_PAIRS.length,
  totalMemberships: 38 + EXTRA_MEMBERSHIP_UUID_PAIRS.length,
  xinstMemberships: 3, // self-only inside XINST05B
  crossInstitutionMemberships: 0,
  realScopeMemberships: 0,
};

const MATRIX_TABLES = [
  "users",
  "student_profiles",
  "faculty_profiles",
  "student_academic_enrolments",
  "academic_attendance_sessions",
  "academic_attendance_entries",
  "faculty_assignments",
  "section_class_teacher_assignments",
  "academic_assessments",
  "academic_assessment_marks",
  "academic_houses",
  "admission_leads",
  "admission_applicants",
  "admission_applications",
  "admission_confirmations",
  "admission_crm_tasks",
  "admission_vendors",
  "admission_vendor_memberships",
  "placement_companies",
  "placement_drives",
  "placement_student_identities",
  "placement_registrations",
  "placement_eligibility_snapshots",
  "user_module_access",
];

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const flagValue = (prefix) => argv.find((a) => a.startsWith(`${prefix}=`))?.slice(prefix.length + 1) ?? null;
const modes = ["--preflight", "--simulate-rollback", "--execute", "--verify"].filter(flag);
if (modes.length > 1) {
  console.error("REFUSED: choose exactly one mode.");
  process.exit(2);
}
const MODE = modes[0] ?? "--preflight";
for (const forbidden of ["--apply", "--commit", "--migration8", "--backfill"]) {
  if (flag(forbidden)) {
    console.error(`REFUSED: ${forbidden} is not supported. Migration 8 and backfill require a separate approval.`);
    process.exit(2);
  }
}

const ROOT = process.cwd();
const readEnv = (file) =>
  fs.existsSync(path.join(ROOT, file)) ? parseEnvContent(fs.readFileSync(path.join(ROOT, file), "utf8")) : {};
const qaEnv = readEnv(".env.qa.local");
const storageEnv = readEnv(".env.storage-qa.local");
const url = String(storageEnv.NEXT_PUBLIC_SUPABASE_URL || qaEnv.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const pat = String(storageEnv.SUPABASE_ACCESS_TOKEN || "").trim();
if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF) || !pat) {
  console.error("REFUSED: Missing QA credentials or non-QA target.");
  process.exit(2);
}
if (MODE === "--execute") {
  if (flagValue("--confirm-qa") !== QA_PROJECT_REF) {
    console.error(`REFUSED: --execute requires --confirm-qa=${QA_PROJECT_REF}.`);
    process.exit(2);
  }
  if (!flagValue("--snapshot")) {
    console.error("REFUSED: --execute requires --snapshot=<file from --preflight>.");
    process.exit(2);
  }
}

export async function mgmt(query, { readOnly }) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pat}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, read_only: readOnly }),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

export async function readQuery(sql) {
  const res = await mgmt(sql, { readOnly: true });
  if (!res.ok) throw new Error(`QA read-only SQL failed HTTP ${res.status}: ${res.text.slice(0, 600)}`);
  return JSON.parse(res.text);
}

async function backups() {
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/backups`, {
    headers: { Authorization: `Bearer ${pat}` },
  });
  if (!res.ok) throw new Error(`backups HTTP ${res.status}`);
  return res.json();
}

export function extractReport(text, marker) {
  let message = text;
  try {
    const outer = JSON.parse(text);
    if (typeof outer?.message === "string") message = outer.message;
  } catch {
    /* raw text */
  }
  const idx = message.indexOf(marker);
  if (idx === -1) return null;
  const after = message.slice(idx + marker.length);
  const start = after.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < after.length; i += 1) {
    const ch = after[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(after.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const idList = COHORT_38_IDS.map((id) => `'${id}'`).join(", ");

export async function loadState() {
  const [users, scopes, memberships, ledger, schema, audit, m8cols] = await Promise.all([
    readQuery(`select id, email, full_name, status, institution_id, data_class, data_class_evidence, data_class_verified_at, data_class_verified_by, created_at from public.users order by id`),
    readQuery(`select id, institution_id, kind, label, owner_user_id from public.data_scopes order by id`),
    readQuery(`select scope_id, user_id from public.data_scope_memberships order by scope_id, user_id`),
    readQuery(`select count(*)::int as n, max(version) as latest from supabase_migrations.schema_migrations`),
    readQuery(`select
        (to_regprocedure('public.classify_user_data_class(uuid,text,text,text)') is not null) as has_classify_fn,
        exists(select 1 from pg_trigger where tgname = 'users_sync_data_scope_membership' and not tgisinternal) as has_sync_trigger,
        exists(select 1 from pg_trigger where tgname = 'users_guard_data_class' and not tgisinternal) as has_guard_trigger`),
    readQuery(`select count(*)::int as classify_audit_rows, (select count(*)::int from public.audit_logs) as audit_total from public.audit_logs where action = 'USER_DATA_CLASS_CLASSIFIED'`),
    readQuery(`select count(*)::int as scope_id_columns from information_schema.columns where table_schema = 'public' and column_name = 'scope_id' and table_name <> 'data_scope_memberships'`),
  ]);
  const digest = createHash("sha256")
    .update(
      JSON.stringify({
        users: users.map((u) => [u.id, u.email, u.status, u.institution_id, u.data_class, u.data_class_evidence, u.data_class_verified_at]),
        scopes,
        memberships,
        ledger: ledger[0].n,
      }),
    )
    .digest("hex");
  return { users, scopes, memberships, ledger: ledger[0], schema: schema[0], audit: audit[0], scopeIdColumns: m8cols[0].scope_id_columns, digest };
}

export function evaluateCohort(state) {
  const byId = new Map(state.users.map((u) => [u.id, u]));
  const problems = [];
  const rows = COHORT_38.map((c) => {
    const u = byId.get(c.id);
    if (!u) problems.push(`${c.email}: UUID not found`);
    else {
      if (String(u.email).toLowerCase() !== c.email) problems.push(`${c.email}: email mismatch (${u.email})`);
      if (u.institution_id !== c.institutionId) problems.push(`${c.email}: wrong institution ${u.institution_id}`);
      if (u.status !== "ACTIVE") problems.push(`${c.email}: status ${u.status}`);
      if (!SYNTHETIC_EMAIL.test(String(u.email))) problems.push(`${c.email}: email domain is not synthetic`);
      if (u.data_class !== "UNKNOWN" || u.data_class_evidence) problems.push(`${c.email}: already classified (${u.data_class})`);
    }
    return {
      email: c.email,
      uuid: c.id,
      fullName: u?.full_name ?? null,
      createdAt: u?.created_at ?? null,
      institutionId: u?.institution_id ?? null,
      dataClassNow: u?.data_class ?? null,
      plannedTarget: "TEST",
      plannedEvidence: c.evidence,
      evidenceSource: c.source,
    };
  });
  const unmapped = state.users.filter((u) => !COHORT_38_IDS.includes(u.id));
  if (unmapped.length > 0) problems.push(`unmapped public.users rows present: ${unmapped.map((u) => u.email).join(", ")}`);
  const nonSynthetic = state.users.filter((u) => !SYNTHETIC_EMAIL.test(String(u.email))).map((u) => u.email);
  if (nonSynthetic.length > 0) problems.push(`non-synthetic public.users present: ${nonSynthetic.join(", ")}`);
  if (state.users.length !== 38) problems.push(`expected 38 users, found ${state.users.length}`);
  if (state.scopes.length !== 2 || state.scopes.some((s) => s.kind !== "REAL" || !REAL_SCOPE_IDS.includes(s.id))) problems.push("scope registry differs from the 2 REAL scopes");
  if (state.memberships.length !== 0) problems.push("data_scope_memberships is not empty");
  if (state.ledger.n !== 190) problems.push(`ledger entries ${state.ledger.n} (expected 190)`);
  if (state.scopeIdColumns !== 0) problems.push("scope_id columns already exist (Migration 8 appears applied)");
  if (!state.schema.has_classify_fn || !state.schema.has_sync_trigger || !state.schema.has_guard_trigger) problems.push("classification function/triggers missing");
  return { rows, unmapped, nonSynthetic, problems };
}

async function loadDualGrant() {
  const rows = await readQuery(`
    select
      (select json_agg(json_build_object('id', id, 'module', module, 'status', status) order by module) from public.user_module_access where user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125') as module_access,
      (select json_agg(r.code) from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125') as roles,
      (select id from public.student_profiles where user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125') as student_profile_id,
      (select count(*)::int from public.placement_student_identities where student_profile_id = (select id from public.student_profiles where user_id = '6bd3ee13-7dec-40e6-9ad5-88bd635c6125')) as placement_identity_rows`);
  const g = rows[0];
  const access = g.module_access ?? [];
  const valid =
    access.some((a) => a.module === "ACADEMICS" && a.status === "ACTIVE") &&
    access.some((a) => a.module === "PLACEMENTS" && a.status === "ACTIVE" && a.id === "ad41c6f0-42a0-4dd0-b887-913310c77048") &&
    (g.roles ?? []).includes("STUDENT") &&
    g.student_profile_id === "363f25cd-d1e4-4b35-afab-42534ff6420b" &&
    g.placement_identity_rows === 1;
  return { valid, ...g };
}

const COHORT_JSON = JSON.stringify(
  COHORT_38.map((c) => ({ id: c.id, email: c.email, evidence: c.evidence })),
).replace(/'/g, "''");

const EXTRA_PAIRS_JSON = JSON.stringify(
  EXTRA_MEMBERSHIP_UUID_PAIRS.map((p) => ({
    member_id: p.memberId,
    owner_id: p.ownerId,
    institution_id: p.institutionId,
  })),
).replace(/'/g, "''");

export const MEMBERSHIP_SQL = `insert into public.data_scope_memberships (scope_id, user_id)
select s.id, (p->>'member_id')::uuid
from jsonb_array_elements('${EXTRA_PAIRS_JSON}'::jsonb) p
join public.data_scopes s
  on s.owner_user_id = (p->>'owner_id')::uuid
 and s.institution_id = (p->>'institution_id')::uuid
 and s.kind = 'TEST'
join public.users u
  on u.id = (p->>'member_id')::uuid
 and u.institution_id = s.institution_id
 and u.data_class = 'TEST'
on conflict do nothing;`;

export const REVERSAL_SQL = `do $rev$
declare v_id uuid;
begin
  foreach v_id in array array[${idList}]::uuid[] loop
    perform public.classify_user_data_class(v_id, 'UNKNOWN', null, 'QA 38-user classification reversal');
  end loop;
  delete from public.data_scope_memberships
   where scope_id in (select id from public.data_scopes where kind = 'TEST');
  delete from public.data_scopes
   where kind = 'TEST';
end $rev$;`;

export const DECLARE_BLOCK_38 = `
  v_cohort jsonb := '${COHORT_JSON}'::jsonb;
  v_item jsonb;
  v_test int; v_unknown int; v_real int; v_issm_test int; v_xinst_test int;
  v_scopes int; v_test_scopes int; v_issm_scopes int; v_xinst_scopes int;
  v_members int; v_real_members int; v_cross_inst int;`;

export const APPLY_BLOCK_38 = `
  if (select count(*) from public.users) <> 38
     or (select count(*) from public.users where data_class <> 'UNKNOWN') <> 0
     or (select count(*) from public.data_scopes) <> 2
     or (select count(*) from public.data_scope_memberships) <> 0 then
    raise exception 'PRECONDITION_FAILED QA state drifted';
  end if;
  for v_item in select * from jsonb_array_elements(v_cohort) loop
    perform public.classify_user_data_class(
      (v_item->>'id')::uuid, 'TEST', v_item->>'evidence',
      '${CLASSIFY_REASON} (' || (v_item->>'email') || ')');
  end loop;
  ${MEMBERSHIP_SQL}
  select
    count(*) filter (where data_class = 'TEST'),
    count(*) filter (where data_class = 'UNKNOWN'),
    count(*) filter (where data_class = 'REAL'),
    count(*) filter (where data_class = 'TEST' and institution_id = '${ISSM_INSTITUTION_ID}'),
    count(*) filter (where data_class = 'TEST' and institution_id = '${XINST_B_INSTITUTION_ID}')
    into v_test, v_unknown, v_real, v_issm_test, v_xinst_test
    from public.users;
  select
    count(*),
    count(*) filter (where kind = 'TEST'),
    count(*) filter (where kind = 'TEST' and institution_id = '${ISSM_INSTITUTION_ID}'),
    count(*) filter (where kind = 'TEST' and institution_id = '${XINST_B_INSTITUTION_ID}')
    into v_scopes, v_test_scopes, v_issm_scopes, v_xinst_scopes
    from public.data_scopes;
  select
    count(*),
    count(*) filter (where s.kind = 'REAL'),
    count(*) filter (where s.institution_id <> u.institution_id or s.kind <> 'TEST')
    into v_members, v_real_members, v_cross_inst
    from public.data_scope_memberships m
    join public.data_scopes s on s.id = m.scope_id
    join public.users u on u.id = m.user_id;
  if v_test <> ${EXPECTED_AFTER.testUsers}
     or v_unknown <> ${EXPECTED_AFTER.unknownUsers}
     or v_real <> ${EXPECTED_AFTER.realUsers}
     or v_issm_test <> ${EXPECTED_AFTER.issmTestUsers}
     or v_xinst_test <> ${EXPECTED_AFTER.xinstTestUsers}
     or v_scopes <> ${EXPECTED_AFTER.scopes}
     or v_test_scopes <> ${EXPECTED_AFTER.testScopes}
     or v_issm_scopes <> ${EXPECTED_AFTER.issmTestScopes}
     or v_xinst_scopes <> ${EXPECTED_AFTER.xinstTestScopes}
     or v_members <> ${EXPECTED_AFTER.totalMemberships}
     or v_real_members <> ${EXPECTED_AFTER.realScopeMemberships}
     or v_cross_inst <> 0 then
    raise exception 'POSTCONDITION_FAILED test=% unk=% real=% scopes=% testScopes=% members=% realMembers=% crossInst=%',
      v_test, v_unknown, v_real, v_scopes, v_test_scopes, v_members, v_real_members, v_cross_inst;
  end if;`;

const EXECUTE_SQL = `do $all38$
declare${DECLARE_BLOCK_38}
begin${APPLY_BLOCK_38}
end $all38$;`;

const ALL_38_ACTORS = COHORT_38.map((c) => c.email);
export const MATRIX_FUNCTIONS_38 = `
create or replace function pg_temp.qa_as(p_email text) returns uuid language plpgsql as $f$
declare v_uid uuid;
begin
  reset role;
  perform set_config('request.jwt.claims', '{}', true);
  select u.id into v_uid from public.users u where lower(u.email) = lower(p_email);
  if v_uid is null then raise exception 'Actor missing: %', p_email; end if;
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_uid::text, 'role', 'authenticated', 'aud', 'authenticated')::text, true);
  return v_uid;
end $f$;
create or replace function pg_temp.qa_count(p_tbl text) returns int language plpgsql as $f$
declare v int;
begin
  execute format('select count(*)::int from public.%I', p_tbl) into v;
  return v;
exception when others then
  return -1;
end $f$;
create or replace function pg_temp.qa_matrix() returns jsonb language plpgsql as $f$
declare
  v_actor text; v_tbl text; v_row jsonb; v_all jsonb := '{}'::jsonb;
begin
  foreach v_actor in array array[${ALL_38_ACTORS.map((a) => `'${a}'`).join(", ")}] loop
    perform pg_temp.qa_as(v_actor);
    v_row := '{}'::jsonb;
    foreach v_tbl in array array[${MATRIX_TABLES.map((t) => `'${t}'`).join(", ")}] loop
      v_row := v_row || jsonb_build_object(v_tbl, pg_temp.qa_count(v_tbl));
    end loop;
    reset role;
    perform set_config('request.jwt.claims', '{}', true);
    v_all := v_all || jsonb_build_object(v_actor, v_row);
  end loop;
  return v_all;
end $f$;`;

const SIMULATE_SQL = `BEGIN;
${MATRIX_FUNCTIONS_38}
DO $sim38$
declare${DECLARE_BLOCK_38}
  v_before jsonb; v_after jsonb;
begin
  v_before := pg_temp.qa_matrix();${APPLY_BLOCK_38}
  v_after := pg_temp.qa_matrix();
  raise exception 'QA38_REPORT:%', jsonb_build_object('before', v_before, 'after', v_after)::text using errcode = 'P0001';
end $sim38$;
ROLLBACK;`;

const VERIFY_SQL = `BEGIN;
${MATRIX_FUNCTIONS_38}
DO $ver38$
begin
  raise exception 'QA38_REPORT:%', jsonb_build_object('after', pg_temp.qa_matrix())::text using errcode = 'P0001';
end $ver38$;
ROLLBACK;`;

function assertRollbackOnly(sql, { allowDml }) {
  const ok =
    sql.trimStart().startsWith("BEGIN;") &&
    sql.trimEnd().endsWith("ROLLBACK;") &&
    !/\bcommit\b/i.test(sql) &&
    sql.includes("QA38_REPORT:");
  const dml = /\b(insert\s+into|update\s+public|delete\s+from|truncate|drop\s+(table|policy|trigger)|alter\s+table|grant\s|revoke\s)/i.test(
    sql,
  );
  if (!ok || (!allowDml && dml)) {
    console.error("REFUSED: generated SQL failed rollback-only structural assertions.");
    process.exit(2);
  }
}

export function diffMatrix(before, after) {
  const out = {};
  for (const actor of Object.keys(after)) {
    const rows = {};
    for (const tbl of Object.keys(after[actor])) {
      const b = before?.[actor]?.[tbl];
      const a = after[actor][tbl];
      if (b !== a) rows[tbl] = `${b} -> ${a}`;
    }
    if (Object.keys(rows).length > 0) out[actor] = rows;
  }
  return out;
}

async function dbStateChecks() {
  const rows = await readQuery(`
    select
      (select count(*)::int from public.users where data_class = 'TEST') as test_users,
      (select count(*)::int from public.users where data_class = 'UNKNOWN') as unknown_users,
      (select count(*)::int from public.users where data_class = 'REAL') as real_users,
      (select count(*)::int from public.users where data_class = 'TEST' and institution_id = '${ISSM_INSTITUTION_ID}') as issm_test_users,
      (select count(*)::int from public.users where data_class = 'TEST' and institution_id = '${XINST_B_INSTITUTION_ID}') as xinst_test_users,
      (select count(*)::int from public.users where data_class = 'TEST' and data_class_evidence = 'PROVISION_MANIFEST') as manifest_evidence,
      (select count(*)::int from public.users where data_class = 'TEST' and data_class_evidence = 'ADMIN_VERIFIED') as admin_verified_evidence,
      (select count(*)::int from public.data_scopes) as scopes,
      (select count(*)::int from public.data_scopes where kind = 'TEST') as test_scopes,
      (select count(*)::int from public.data_scopes where kind = 'TEST' and institution_id = '${ISSM_INSTITUTION_ID}') as issm_test_scopes,
      (select count(*)::int from public.data_scopes where kind = 'TEST' and institution_id = '${XINST_B_INSTITUTION_ID}') as xinst_test_scopes,
      (select count(*)::int from public.data_scope_memberships) as memberships,
      (select count(*)::int from public.data_scope_memberships m join public.data_scopes s on s.id = m.scope_id where s.kind = 'REAL') as real_scope_memberships,
      (select count(*)::int from public.data_scope_memberships m join public.data_scopes s on s.id = m.scope_id join public.users u on u.id = m.user_id where s.institution_id <> u.institution_id) as cross_inst_memberships,
      (select count(*)::int from public.data_scopes where id = any(array[${REAL_SCOPE_IDS.map((s) => `'${s}'`).join(", ")}]::uuid[]) and kind = 'REAL') as real_scopes_intact,
      (select count(*)::int from public.audit_logs where action = 'USER_DATA_CLASS_CLASSIFIED') as classify_audit_rows,
      (select count(*)::int from supabase_migrations.schema_migrations) as ledger_total,
      (select count(*)::int from information_schema.columns where table_schema = 'public' and column_name = 'scope_id' and table_name <> 'data_scope_memberships') as scope_id_columns`);
  return rows[0];
}

function classifyStatements() {
  return COHORT_38.map(
    (c) =>
      `select public.classify_user_data_class('${c.id}'::uuid, 'TEST', '${c.evidence}', '${CLASSIFY_REASON} (${c.email})');`,
  );
}

function isCliEntry() {
  return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

if (isCliEntry()) {
  if (MODE === "--preflight") {
    const [state, dual, backupInfo, authUsers] = await Promise.all([
      loadState(),
      loadDualGrant(),
      backups(),
      readQuery(`select id, email, created_at, last_sign_in_at, email_confirmed_at is not null as confirmed, raw_app_meta_data->>'provider' as provider, raw_user_meta_data as user_meta from auth.users order by id`),
    ]);
    const evaluation = evaluateCohort(state);
    const authNonSynthetic = authUsers.filter((a) => !SYNTHETIC_EMAIL.test(String(a.email))).map((a) => a.email);
    const orphanAuth = authUsers.filter((a) => !state.users.some((u) => u.id === a.id));
    const problems = [...evaluation.problems];
    if (!dual.valid) problems.push("dual-module student grant is not valid");
    if (authNonSynthetic.length > 0) problems.push(`non-synthetic auth.users: ${authNonSynthetic.join(", ")}`);
    const orphanIds = orphanAuth.map((a) => a.id).sort();
    if (JSON.stringify(orphanIds) !== JSON.stringify([...AUTH_ONLY_4_EXPECTED].sort())) {
      problems.push(`auth-only set drifted: found ${orphanAuth.map((a) => a.email).join(", ")}`);
    }
    for (const c of COHORT_38) {
      const a = authUsers.find((x) => x.id === c.id);
      if (!a || String(a.email).toLowerCase() !== c.email) problems.push(`${c.email}: auth.users email mismatch`);
    }

    const snapshotTables = [
      "institutions",
      "campuses",
      "users",
      "data_scopes",
      "data_scope_memberships",
      "user_roles",
      "user_module_access",
      "user_module_roles",
      "user_campus_access",
      "student_profiles",
      "faculty_profiles",
    ];
    const snapshot = {};
    for (const t of snapshotTables) {
      const res = await mgmt(`select to_jsonb(t) as row from public.${t} t`, { readOnly: true });
      snapshot[t] = res.ok ? JSON.parse(res.text).map((r) => r.row) : { error: `HTTP ${res.status}` };
    }
    const completed = (backupInfo.backups ?? []).filter((b) => b.status === "COMPLETED");
    const snapshotDoc = {
      kind: "QA_ALL38_LOGICAL_SNAPSHOT",
      qaRef: QA_PROJECT_REF,
      takenAt: new Date().toISOString(),
      stateDigest: state.digest,
      ledger: state.ledger,
      auditClassifyRows: state.audit,
      authUsers,
      authOnlyUntouched: orphanAuth,
      tables: snapshot,
      physicalBackupCheckpoint: completed[0] ?? null,
      reversalSql: REVERSAL_SQL,
    };
    fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
    const file = path.join(SNAPSHOT_DIR, `qa-all38-${snapshotDoc.takenAt.replace(/[:.]/g, "-")}.json`);
    const body = JSON.stringify(snapshotDoc, null, 2);
    fs.writeFileSync(file, body, { encoding: "utf8", mode: 0o600 });
    const fileSha256 = createHash("sha256").update(body).digest("hex");

    console.log(
      JSON.stringify(
        {
          mode: "PREFLIGHT_READ_ONLY",
          qaRef: QA_PROJECT_REF,
          readyForApproval: problems.length === 0,
          problems,
          cohortSummary: {
            total: evaluation.rows.length,
            issm: COHORT_38.filter((c) => c.institutionId === ISSM_INSTITUTION_ID).length,
            xinst05b: COHORT_38.filter((c) => c.institutionId === XINST_B_INSTITUTION_ID).length,
            manifest: PROVISION_MANIFEST_COHORT.length,
            adminVerified: ADMIN_VERIFIED_COHORT.length,
          },
          cohort: evaluation.rows,
          authOnlyIdentitiesUntouched: orphanAuth,
          membershipDesignSummary: {
            privateTestScopesToCreate: EXPECTED_AFTER.testScopes,
            issmTestScopes: EXPECTED_AFTER.issmTestScopes,
            xinstTestScopes: EXPECTED_AFTER.xinstTestScopes,
            automaticSelfMemberships: EXPECTED_AFTER.selfMemberships,
            extraWorkflowMemberships: EXPECTED_AFTER.extraWorkflowMemberships,
            totalMemberships: EXPECTED_AFTER.totalMemberships,
            xinstMemberships: EXPECTED_AFTER.xinstMemberships,
            crossInstitutionMemberships: EXPECTED_AFTER.crossInstitutionMemberships,
            realScopeMemberships: EXPECTED_AFTER.realScopeMemberships,
            pairs: EXTRA_MEMBERSHIP_PAIRS,
          },
          dualModuleStudentGrant: dual,
          qaState: {
            ledger: state.ledger,
            scopes: state.scopes.length,
            memberships: state.memberships.length,
            scopeIdColumns: state.scopeIdColumns,
            schema: state.schema,
            auditClassifyRows: state.audit,
          },
          recoveryCheckpoint: {
            logicalSnapshotFile: file,
            logicalSnapshotSha256: fileSha256,
            stateDigest: state.digest,
            physicalBackup: completed[0] ?? null,
            pitrEnabled: Boolean(backupInfo.pitr_enabled),
            walgEnabled: Boolean(backupInfo.walg_enabled),
          },
          proposedMutations: {
            singleAtomicStatement: "DO block (all-or-nothing; PRECONDITION/POSTCONDITION raise and roll back)",
            classifyCount: classifyStatements().length,
            membershipSql: MEMBERSHIP_SQL,
            expectedAfter: EXPECTED_AFTER,
            expectedAuditRowsAdded: 38,
            reversalSql: REVERSAL_SQL,
          },
          executeCommand: `node scripts/qa/classify-qa-38.mjs --execute --confirm-qa=${QA_PROJECT_REF} --snapshot="${file}"`,
        },
        null,
        2,
      ),
    );
  } else if (MODE === "--simulate-rollback") {
    assertRollbackOnly(SIMULATE_SQL, { allowDml: true });
    const state = await loadState();
    const evaluation = evaluateCohort(state);
    if (evaluation.problems.length > 0) {
      console.log(JSON.stringify({ mode: "SIMULATE_REFUSED", problems: evaluation.problems }, null, 2));
      process.exitCode = 1;
    } else {
      const res = await mgmt(SIMULATE_SQL, { readOnly: false });
      const report = extractReport(res.text, "QA38_REPORT:");
      const post = await loadState();
      const unchanged = post.digest === state.digest && post.scopeIdColumns === 0;
      if (!unchanged) throw new Error("CRITICAL: QA state changed after rollback-only simulation");
      if (!report) {
        console.error("No QA38_REPORT returned:", res.status, res.text.slice(0, 1500));
        process.exitCode = 1;
      } else {
        console.log(
          JSON.stringify(
            {
              mode: "SIMULATE_ROLLBACK_ONLY_38",
              zeroCommittedMutations: true,
              stateDigest: post.digest,
              actorsTested: Object.keys(report.after).length,
              matrixDiff: diffMatrix(report.before, report.after),
              after: report.after,
            },
            null,
            2,
          ),
        );
      }
    }
  } else if (MODE === "--verify") {
    assertRollbackOnly(VERIFY_SQL, { allowDml: false });
    const [dbState, dual] = await Promise.all([dbStateChecks(), loadDualGrant()]);
    const dbOk =
      dbState.test_users === EXPECTED_AFTER.testUsers &&
      dbState.unknown_users === EXPECTED_AFTER.unknownUsers &&
      dbState.real_users === EXPECTED_AFTER.realUsers &&
      dbState.issm_test_users === EXPECTED_AFTER.issmTestUsers &&
      dbState.xinst_test_users === EXPECTED_AFTER.xinstTestUsers &&
      dbState.manifest_evidence === EXPECTED_AFTER.manifestEvidence &&
      dbState.admin_verified_evidence === EXPECTED_AFTER.adminVerifiedEvidence &&
      dbState.scopes === EXPECTED_AFTER.scopes &&
      dbState.test_scopes === EXPECTED_AFTER.testScopes &&
      dbState.memberships === EXPECTED_AFTER.totalMemberships &&
      dbState.real_scope_memberships === 0 &&
      dbState.cross_inst_memberships === 0 &&
      dbState.real_scopes_intact === 2 &&
      dbState.ledger_total === 190 &&
      dbState.scope_id_columns === 0;
    const res = await mgmt(VERIFY_SQL, { readOnly: false });
    const report = extractReport(res.text, "QA38_REPORT:");
    console.log(
      JSON.stringify(
        {
          mode: "VERIFY_38",
          dbOk,
          dbState,
          dualModuleStudentGrantValid: dual.valid,
          accessMatrix: report?.after ?? null,
        },
        null,
        2,
      ),
    );
    if (!dbOk || !dual.valid || !report) process.exitCode = 1;
  } else if (MODE === "--execute") {
    const snapshotPath = path.resolve(flagValue("--snapshot"));
    if (!snapshotPath.startsWith(SNAPSHOT_DIR) || !fs.existsSync(snapshotPath)) {
      console.error("REFUSED: snapshot must exist inside .qa-snapshots/.");
      process.exit(2);
    }
    const snap = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
    if (snap.kind !== "QA_ALL38_LOGICAL_SNAPSHOT" || snap.qaRef !== QA_PROJECT_REF) {
      console.error("REFUSED: snapshot is not a QA_ALL38_LOGICAL_SNAPSHOT for this project.");
      process.exit(2);
    }
    if (Date.now() - new Date(snap.takenAt).getTime() > SNAPSHOT_MAX_AGE_MS) {
      console.error("REFUSED: snapshot is older than 60 minutes. Re-run --preflight.");
      process.exit(2);
    }
    const state = await loadState();
    const evaluation = evaluateCohort(state);
    const dual = await loadDualGrant();
    const refused = state.digest !== snap.stateDigest || evaluation.problems.length > 0 || !dual.valid;
    if (refused) {
      console.log(
        JSON.stringify(
          {
            mode: "EXECUTE_REFUSED",
            digestMatchesSnapshot: state.digest === snap.stateDigest,
            problems: evaluation.problems,
            dualGrantValid: dual.valid,
          },
          null,
          2,
        ),
      );
      process.exitCode = 2;
    } else {
      const res = await mgmt(EXECUTE_SQL, { readOnly: false });
      if (!res.ok) {
        console.log(
          JSON.stringify(
            {
              mode: "EXECUTE_FAILED_ATOMIC_ROLLBACK",
              status: res.status,
              message: res.text.slice(0, 1200),
            },
            null,
            2,
          ),
        );
        const post = await loadState();
        console.log(JSON.stringify({ stateUnchanged: post.digest === state.digest }));
        process.exitCode = 1;
      } else {
        console.log(
          JSON.stringify(
            {
              mode: "EXECUTED_QA_ALL38",
              qaRef: QA_PROJECT_REF,
              dbState: await dbStateChecks(),
              snapshotFile: snapshotPath,
              reversalSql: REVERSAL_SQL,
            },
            null,
            2,
          ),
        );
      }
    }
  }
}
