/**
 * Owner-authorized QA-only password repair for Academic Admin ONLY:
 *   Email: academics-admin-ui@issm.test
 *   Auth UUID: d802b7e3-a63e-480a-b5db-e98765f12b98
 *   Project: wfjfqrhrvfxhtehipnwv (QA only; Production ulfpefapjpglqrqbmgxp refused)
 *
 * Does NOT alter roles, memberships, data_class, RLS policies, .env.local, or .env.identities.local.
 * Writes repaired QA credentials ONLY to gitignored `.env.qa-academics-login.local`. Never prints secrets.
 *
 * Usage:
 *   Dry-run (read-only):
 *     node --use-system-ca scripts/qa/repair-qa-academics-admin-password.mjs --dry-run
 *   Apply after explicit owner approval:
 *     $env:CONFIRM_QA_ACADEMICS_ADMIN_PASSWORD_REPAIR="wfjfqrhrvfxhtehipnwv"
 *     node --use-system-ca scripts/qa/repair-qa-academics-admin-password.mjs
 */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
  buildSafeQaChildEnv,
} from "../lib/qa-runtime-guard.mjs";

const require = createRequire(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "../../package.json"),
);
const { createClient } = require("@supabase/supabase-js");

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const TARGET_UUID = "d802b7e3-a63e-480a-b5db-e98765f12b98";
const TARGET_EMAIL = "academics-admin-ui@issm.test";
const OUTPUT_FILE = path.join(ROOT, ".env.qa-academics-login.local");
const DRY_RUN = process.argv.includes("--dry-run");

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

if (!DRY_RUN && process.env.CONFIRM_QA_ACADEMICS_ADMIN_PASSWORD_REPAIR !== QA_PROJECT_REF) {
  console.error(
    `REFUSED: set CONFIRM_QA_ACADEMICS_ADMIN_PASSWORD_REPAIR=${QA_PROJECT_REF} after explicit owner authorization.`,
  );
  process.exit(1);
}

const admin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const pub = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: userLookup, error: userLookupErr } = await admin.auth.admin.getUserById(TARGET_UUID);
if (userLookupErr || !userLookup?.user) {
  console.error("REFUSED: Target Auth UUID not found on QA project.");
  process.exit(1);
}
const authUser = userLookup.user;
if (String(authUser.email || "").toLowerCase() !== TARGET_EMAIL) {
  console.error("REFUSED: Auth user email mismatch.");
  process.exit(1);
}
if (!authUser.email_confirmed_at || authUser.banned_until) {
  console.error("REFUSED: Auth user is unconfirmed or banned.");
  process.exit(1);
}

const { data: appUser, error: appUserErr } = await admin
  .from("users")
  .select("id, email, status, data_class, institution_id")
  .eq("id", TARGET_UUID)
  .maybeSingle();
if (appUserErr || !appUser || String(appUser.email).toLowerCase() !== TARGET_EMAIL || appUser.status !== "ACTIVE") {
  console.error("REFUSED: public.users mapping invalid or inactive.");
  process.exit(1);
}

if (DRY_RUN) {
  console.log(
    JSON.stringify(
      {
        mode: "dry-run",
        qaRef: QA_PROJECT_REF,
        authUserId: authUser.id,
        email: authUser.email,
        emailConfirmed: Boolean(authUser.email_confirmed_at),
        publicUserStatus: appUser.status,
        dataClass: appUser.data_class,
        mutationExecuted: false,
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

const newPassword = `QaAcad!${randomBytes(20).toString("base64url")}`;
const { error: updateErr } = await admin.auth.admin.updateUserById(TARGET_UUID, {
  password: newPassword,
});
if (updateErr) {
  console.error("FAIL: Supabase Admin updateUserById failed.");
  process.exit(1);
}

writeFileSync(
  OUTPUT_FILE,
  `# Gitignored QA-only Academic Admin credential for ${QA_PROJECT_REF}\nQA_ACADEMICS_ADMIN_EMAIL=${TARGET_EMAIL}\nQA_ACADEMICS_ADMIN_PASSWORD=${newPassword}\n`,
  { encoding: "utf8", mode: 0o600 },
);

const { data: signInData, error: signInErr } = await pub.auth.signInWithPassword({
  email: TARGET_EMAIL,
  password: newPassword,
});
if (signInErr || !signInData?.session || signInData.user?.id !== TARGET_UUID) {
  console.error("FAIL: Post-update signInWithPassword verification failed.");
  process.exit(1);
}
await pub.auth.signOut().catch(() => {});

console.log(
  JSON.stringify(
    {
      status: "REPAIRED_AND_VERIFIED",
      qaRef: QA_PROJECT_REF,
      authUserId: TARGET_UUID,
      email: TARGET_EMAIL,
      secretStore: ".env.qa-academics-login.local",
      rolesModified: false,
      dataClassModified: false,
    },
    null,
    2,
  ),
);
