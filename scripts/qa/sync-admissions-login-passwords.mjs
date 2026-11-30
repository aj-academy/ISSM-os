/**
 * Sync admissions Auth passwords on QA only so local QA login works.
 * Project: wfjfqrhrvfxhtehipnwv. Never Production.
 * Reads passwords from .env.identities.local; writes verified copy to .env.qa-identities.local.
 * Never prints passwords.
 *
 *   CONFIRM_QA_ADMISSIONS_LOGIN_SYNC=wfjfqrhrvfxhtehipnwv node scripts/qa/sync-admissions-login-passwords.mjs
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  PRODUCTION_PROJECT_REF,
  QA_PROJECT_REF,
} from "../lib/production-identity-guard.mjs";

const ROOT = process.cwd();

function load(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

async function findAuthUserByEmail(admin, email) {
  const lower = email.toLowerCase();
  for (let page = 1; page <= 15; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = (data.users ?? []).find((u) => (u.email || "").toLowerCase() === lower);
    if (found) return found;
    if ((data.users ?? []).length < 200) return null;
  }
  return null;
}

if (process.env.CONFIRM_QA_ADMISSIONS_LOGIN_SYNC !== QA_PROJECT_REF) {
  console.error(
    `REFUSED: set CONFIRM_QA_ADMISSIONS_LOGIN_SYNC=${QA_PROJECT_REF}`,
  );
  process.exit(1);
}

const qa = load(path.join(ROOT, ".env.qa.local"));
const ids = load(path.join(ROOT, ".env.identities.local"));
const url = String(qa.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const secret = String(qa.SUPABASE_SECRET_KEY || "").trim();
const anon = String(qa.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();

if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF)) {
  console.error("REFUSED: NEXT_PUBLIC_SUPABASE_URL must target QA only");
  process.exit(1);
}
if (!secret || !anon) {
  console.error("REFUSED: missing QA keys in .env.qa.local");
  process.exit(1);
}

const targets = [
  {
    label: "QA_ADMISSIONS_ADMIN",
    email: String(ids.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test")
      .trim()
      .toLowerCase(),
    password: String(ids.DEV_ADMISSIONS_ADMIN_PASSWORD || "").trim(),
  },
  {
    label: "QA_ADMISSIONS_OFFICER",
    email: String(ids.DEV_ADMISSIONS_OFFICER_EMAIL || "admissions-officer-ui@issm.test")
      .trim()
      .toLowerCase(),
    password: String(ids.DEV_ADMISSIONS_OFFICER_PASSWORD || "").trim(),
  },
];

const admin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const pub = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const results = [];
const storeLines = [
  `# Canonical QA-only admissions logins for ${QA_PROJECT_REF}`,
  "# Gitignored. Synced for local npm run dev:qa.",
  `QA_SUPABASE_PROJECT_REF=${QA_PROJECT_REF}`,
];

for (const target of targets) {
  if (!target.password) {
    results.push({ label: target.label, ok: false, reason: "missing_password" });
    continue;
  }

  let authUser = await findAuthUserByEmail(admin, target.email);
  let action = "password_synced";

  if (!authUser) {
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: target.email,
      password: target.password,
      email_confirm: true,
    });
    if (createErr || !created?.user) {
      results.push({
        label: target.label,
        email: target.email,
        ok: false,
        reason: `create_failed:${createErr?.message ?? "unknown"}`,
      });
      continue;
    }
    authUser = created.user;
    action = "created";
  } else {
    const { error: updateErr } = await admin.auth.admin.updateUserById(authUser.id, {
      password: target.password,
      email_confirm: true,
    });
    if (updateErr) {
      results.push({
        label: target.label,
        email: target.email,
        ok: false,
        reason: `update_failed:${updateErr.message}`,
      });
      continue;
    }
  }

  const { data: appUser } = await admin
    .from("users")
    .select("id,status")
    .eq("id", authUser.id)
    .maybeSingle();

  const { data: sign, error: signErr } = await pub.auth.signInWithPassword({
    email: target.email,
    password: target.password,
  });
  await pub.auth.signOut().catch(() => {});

  const ok = !signErr && Boolean(sign?.session);
  results.push({
    label: target.label,
    email: target.email,
    action,
    appUserStatus: appUser?.status ?? null,
    signInVerified: ok,
    ok,
    signInError: signErr ? signErr.code || signErr.message : null,
  });

  if (target.label === "QA_ADMISSIONS_ADMIN") {
    storeLines.push(`QA_ADMISSIONS_ADMIN_EMAIL=${target.email}`);
    storeLines.push(`QA_ADMISSIONS_ADMIN_PASSWORD=${target.password}`);
  } else {
    storeLines.push(`QA_ADMISSIONS_OFFICER_EMAIL=${target.email}`);
    storeLines.push(`QA_ADMISSIONS_OFFICER_PASSWORD=${target.password}`);
  }
}

writeFileSync(path.join(ROOT, ".env.qa-identities.local"), `${storeLines.join("\n")}\n`, {
  encoding: "utf8",
});

console.log(
  JSON.stringify(
    {
      qaRef: QA_PROJECT_REF,
      secretStore: ".env.qa-identities.local",
      results,
    },
    null,
    2,
  ),
);

if (results.some((r) => !r.ok)) process.exit(1);
