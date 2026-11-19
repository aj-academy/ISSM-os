/**
 * Owner-authorized QA-only password repair for the 5 verified QA role identities:
 *   1. QA_FACULTY            (abb3cdb0-c15e-4fa4-bc5a-2c607cd2279e | academics-faculty-ui@issm.test)
 *   2. QA_COORDINATOR        (b187c501-38ee-4a5c-ad49-ccb9a6f252b9 | academics-coordinator-ui@issm.test)
 *   3. QA_CLASS_TEACHER      (beb3d61f-2441-4b3e-aeda-765af8867f63 | academics-class-teacher-ui@issm.test)
 *   4. QA_ACADEMICS_STUDENT  (6bd3ee13-7dec-40e6-9ad5-88bd635c6125 | academics-student-ui@issm.test)
 *   5. QA_PLACEMENTS_STUDENT (0b030e93-56c5-4386-9ced-ae8a5a1f6e2f | placements-student-ui@issm.test)
 *
 * Project: wfjfqrhrvfxhtehipnwv (QA only; Production ulfpefapjpglqrqbmgxp refused).
 * Explicitly forbids modifying Academic Admin (d802b7e3-a63e-480a-b5db-e98765f12b98).
 * Does NOT alter roles, memberships, data_class, RLS policies, .env.local, or .env.qa-academics-login.local.
 * Stores repaired credentials ONLY in gitignored `.env.qa-role-logins.local`. Never prints secrets.
 *
 * Usage:
 *   Dry-run (read-only):
 *     node --use-system-ca scripts/qa/repair-qa-role-logins.mjs --dry-run
 *   Apply after explicit owner authorization:
 *     $env:CONFIRM_QA_ROLE_LOGINS_REPAIR="wfjfqrhrvfxhtehipnwv"
 *     node --use-system-ca scripts/qa/repair-qa-role-logins.mjs
 */
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  buildSafeQaChildEnv,
  parseEnvContent,
} from "../lib/qa-runtime-guard.mjs";

const require = createRequire(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "../../package.json"),
);
const { createClient } = require("@supabase/supabase-js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUTPUT_FILE = path.join(ROOT, ".env.qa-role-logins.local");
const DRY_RUN = process.argv.includes("--dry-run");

const FORBIDDEN_IDS = new Set([
  "d802b7e3-a63e-480a-b5db-e98765f12b98", // academics-admin-ui@issm.test (already repaired)
  "6d88e4cc-e755-4117-9a03-c30bbe51b9b9", // gsa-ui@issm.test
]);

const TARGETS = [
  {
    label: "QA_FACULTY",
    envPrefix: "QA_FACULTY",
    authUserId: "abb3cdb0-c15e-4fa4-bc5a-2c607cd2279e",
    email: "academics-faculty-ui@issm.test",
    expectedRole: "FACULTY",
    expectedModule: "ACADEMICS",
  },
  {
    label: "QA_COORDINATOR",
    envPrefix: "QA_COORDINATOR",
    authUserId: "b187c501-38ee-4a5c-ad49-ccb9a6f252b9",
    email: "academics-coordinator-ui@issm.test",
    expectedRole: "FACULTY_COORDINATOR",
    expectedModule: "ACADEMICS",
  },
  {
    label: "QA_CLASS_TEACHER",
    envPrefix: "QA_CLASS_TEACHER",
    authUserId: "beb3d61f-2441-4b3e-aeda-765af8867f63",
    email: "academics-class-teacher-ui@issm.test",
    expectedRole: "FACULTY",
    expectedModule: "ACADEMICS",
  },
  {
    label: "QA_ACADEMICS_STUDENT",
    envPrefix: "QA_ACADEMICS_STUDENT",
    authUserId: "6bd3ee13-7dec-40e6-9ad5-88bd635c6125",
    email: "academics-student-ui@issm.test",
    expectedRole: "STUDENT",
    expectedModule: "ACADEMICS",
  },
  {
    label: "QA_PLACEMENTS_STUDENT",
    envPrefix: "QA_PLACEMENTS_STUDENT",
    authUserId: "0b030e93-56c5-4386-9ced-ae8a5a1f6e2f",
    email: "placements-student-ui@issm.test",
    expectedRole: "STUDENT",
    expectedModule: "PLACEMENTS",
  },
];

function fingerprint(value) {
  return createHash("sha256").update(String(value)).digest("hex").slice(0, 12);
}

const check = buildSafeQaChildEnv({ root: ROOT, baseEnv: {}, port: "3015" });
if (!check.ok) {
  console.error("REFUSED: QA runtime environment check failed.");
  console.error(JSON.stringify({ reasons: check.reasons, missingCredentials: check.missingCredentials }, null, 2));
  process.exit(1);
}

const url = check.childEnv.NEXT_PUBLIC_SUPABASE_URL;
const anon = check.childEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const secret = check.childEnv.SUPABASE_SECRET_KEY;

if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF)) {
  console.error("REFUSED: URL must target QA only.");
  process.exit(1);
}

for (const target of TARGETS) {
  if (FORBIDDEN_IDS.has(target.authUserId) || !target.email.endsWith("@issm.test")) {
    console.error(`REFUSED: Target ${target.label} failed safety check.`);
    process.exit(1);
  }
}

if (!DRY_RUN && process.env.CONFIRM_QA_ROLE_LOGINS_REPAIR !== QA_PROJECT_REF) {
  console.error(
    `REFUSED: set CONFIRM_QA_ROLE_LOGINS_REPAIR=${QA_PROJECT_REF} after explicit owner authorization.`,
  );
  process.exit(1);
}

const admin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const pub = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const storageQaPath = path.join(ROOT, ".env.storage-qa.local");
const storageQaEnv = existsSync(storageQaPath)
  ? parseEnvContent(readFileSync(storageQaPath, "utf8"))
  : {};
const pat = String(storageQaEnv.SUPABASE_ACCESS_TOKEN ?? "").trim();

async function mgmtReadOnlyQuery(query) {
  if (!pat) {
    throw new Error("SUPABASE_ACCESS_TOKEN missing from .env.storage-qa.local for read-only role verification");
  }
  const res = await fetch(`https://api.supabase.com/v1/projects/${QA_PROJECT_REF}/database/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${pat}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, read_only: true }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Read-only role verification query failed (${res.status}): ${text}`);
  }
  return JSON.parse(text);
}

const preflight = [];
for (const target of TARGETS) {
  const { data: userLookup, error: userLookupErr } = await admin.auth.admin.getUserById(target.authUserId);
  if (userLookupErr || !userLookup?.user) {
    console.error(`REFUSED: Auth user ${target.authUserId} not found on QA project.`);
    process.exit(1);
  }
  const authUser = userLookup.user;
  if (String(authUser.email || "").toLowerCase() !== target.email) {
    console.error(`REFUSED: Auth email mismatch for ${target.authUserId}.`);
    process.exit(1);
  }
  if (!authUser.email_confirmed_at || authUser.banned_until) {
    console.error(`REFUSED: Auth user ${target.email} is unconfirmed or banned.`);
    process.exit(1);
  }

  const { data: appUser, error: appErr } = await admin
    .from("users")
    .select("id, email, status, data_class, institution_id")
    .eq("id", target.authUserId)
    .maybeSingle();
  if (appErr || !appUser || String(appUser.email).toLowerCase() !== target.email || appUser.status !== "ACTIVE") {
    console.error(`REFUSED: public.users mapping invalid for ${target.email}.`);
    process.exit(1);
  }

  const [roleSummary] = await mgmtReadOnlyQuery(`
    select
      coalesce((select json_agg(r.code) from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = '${target.authUserId}' and ur.status = 'ACTIVE'), '[]'::json) as roles,
      coalesce((select json_agg(uma.module) from public.user_module_access uma where uma.user_id = '${target.authUserId}' and uma.status = 'ACTIVE'), '[]'::json) as modules,
      coalesce((select json_agg(uca.campus_id) from public.user_campus_access uca where uca.user_id = '${target.authUserId}' and uca.status = 'ACTIVE'), '[]'::json) as campuses;
  `);

  const roles = roleSummary?.roles || [];
  const modules = roleSummary?.modules || [];
  const campuses = roleSummary?.campuses || [];

  if (!roles.includes(target.expectedRole) || !modules.includes(target.expectedModule) || campuses.length !== 1) {
    console.error(`REFUSED: Role, module, or campus mismatch for ${target.email}.`);
    process.exit(1);
  }

  preflight.push({
    label: target.label,
    authUserId: target.authUserId,
    email: target.email,
    status: appUser.status,
    dataClass: appUser.data_class,
    roles,
    modules,
    campusCount: campuses.length,
    emailConfirmed: Boolean(authUser.email_confirmed_at),
  });
}

if (DRY_RUN) {
  console.log(
    JSON.stringify(
      {
        mode: "dry-run",
        qaRef: QA_PROJECT_REF,
        outputFile: ".env.qa-role-logins.local",
        academicAdminExcluded: true,
        targetCount: preflight.length,
        targets: preflight,
        mutationExecuted: false,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const lines = [
  `# Gitignored QA-only test role credentials for ${QA_PROJECT_REF}`,
  "# Generated by scripts/qa/repair-qa-role-logins.mjs — never commit",
];
const seenFingerprints = new Set();
const results = [];

for (const target of TARGETS) {
  const password = `QaRole!${randomBytes(20).toString("base64url")}`;
  const fp = fingerprint(password);
  if (seenFingerprints.has(fp)) {
    console.error(`REFUSED: duplicate password fingerprint detected for ${target.label}.`);
    process.exit(1);
  }
  seenFingerprints.add(fp);

  const { error: updateErr } = await admin.auth.admin.updateUserById(target.authUserId, { password });
  if (updateErr) {
    console.error(`FAIL: Supabase Admin updateUserById failed for ${target.label}.`);
    process.exit(1);
  }

  lines.push(`${target.envPrefix}_EMAIL=${target.email}`);
  lines.push(`${target.envPrefix}_PASSWORD=${password}`);

  const { data: signInData, error: signInErr } = await pub.auth.signInWithPassword({
    email: target.email,
    password,
  });
  if (signInErr || !signInData?.session || signInData.user?.id !== target.authUserId) {
    console.error(`FAIL: Post-update signInWithPassword failed for ${target.label}.`);
    process.exit(1);
  }
  await pub.auth.signOut().catch(() => {});

  results.push({
    label: target.label,
    authUserId: target.authUserId,
    email: target.email,
    signInVerified: true,
  });
}

writeFileSync(OUTPUT_FILE, lines.join("\n") + "\n", { encoding: "utf8", mode: 0o600 });

console.log(
  JSON.stringify(
    {
      status: "REPAIRED_AND_VERIFIED",
      qaRef: QA_PROJECT_REF,
      secretStore: ".env.qa-role-logins.local",
      rolesModified: false,
      dataClassModified: false,
      academicAdminUntouched: true,
      results,
    },
    null,
    2,
  ),
);
