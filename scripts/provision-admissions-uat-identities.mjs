/**
 * Provision DEV Admissions UAT identities (Auth + users + module access + staff role).
 *
 * Usage:
 *   node scripts/provision-admissions-uat-identities.mjs
 *
 * Writes credentials to gitignored `.env.identities.local` (never prints passwords).
 * Does not modify production. Does not weaken auth. Idempotent upserts.
 *
 * Requires: NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SECRET_KEY in .env.local
 * Target: refuses the production project ulfpefapjpglqrqbmgxp. No override flag.
 * Existing stored demo passwords are kept unless
 * CONFIRM_IDENTITY_PASSWORD_ROTATION=rotate-existing-demo-passwords.
 */
import {
  assertNoSilentPasswordReplacement,
  refuseProductionIdentityWrite,
} from "./lib/production-identity-guard.mjs";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const ROOT = process.cwd();
const ENV_LOCAL = path.join(ROOT, ".env.local");
const ENV_FILE = path.join(ROOT, ".env");
const IDENTITIES_FILE = path.join(ROOT, ".env.identities.local");

const IDENTITIES = [
  {
    email: "admissions-counsellor-ui@issm.test",
    name: "DEV UI Admissions Counsellor",
    roleCode: "COUNSELLOR",
    envEmail: "DEV_ADMISSIONS_COUNSELLOR_EMAIL",
    envPassword: "DEV_ADMISSIONS_COUNSELLOR_PASSWORD",
  },
  {
    email: "admissions-manager-ui@issm.test",
    name: "DEV UI Admissions Manager",
    roleCode: "ADMISSIONS_MANAGER",
    envEmail: "DEV_ADMISSIONS_MANAGER_EMAIL",
    envPassword: "DEV_ADMISSIONS_MANAGER_PASSWORD",
  },
  {
    email: "admissions-reviewer-ui@issm.test",
    name: "DEV UI Application Reviewer",
    roleCode: "APPLICATION_REVIEWER",
    envEmail: "DEV_ADMISSIONS_REVIEWER_EMAIL",
    envPassword: "DEV_ADMISSIONS_REVIEWER_PASSWORD",
  },
  {
    email: "admissions-panel-ui@issm.test",
    name: "DEV UI Interview Panel Member",
    roleCode: "PANEL_MEMBER",
    envEmail: "DEV_ADMISSIONS_PANEL_EMAIL",
    envPassword: "DEV_ADMISSIONS_PANEL_PASSWORD",
  },
];

function loadEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function assertDevProject(url) {
  refuseProductionIdentityWrite({ projectRef: PROJECT_REF, targets: [url] });
}

function generatePassword() {
  return `Issm!${randomBytes(18).toString("base64url")}`;
}

function mergeIdentitiesFile(updates) {
  const existing = loadEnvFile(IDENTITIES_FILE);
  const next = { ...existing, ...updates };
  const lines = [
    "# Generated Admissions UAT identities — gitignored. Do not commit.",
    `# ${new Date().toISOString()}`,
  ];
  for (const [k, v] of Object.entries(next)) {
    if (!k || v == null) continue;
    lines.push(`${k}=${v}`);
  }
  writeFileSync(IDENTITIES_FILE, `${lines.join("\n")}\n`, { mode: 0o600 });
}

async function findAuthUserByEmail(admin, email) {
  const lower = email.toLowerCase();
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = (data.users ?? []).find((u) => (u.email || "").toLowerCase() === lower);
    if (found) return found;
    if ((data.users ?? []).length < 200) return null;
  }
  return null;
}

async function ensureAuthUser(admin, identity, password, replacePassword) {
  const existing = await findAuthUserByEmail(admin, identity.email);
  if (existing) {
    const patch = {
      email_confirm: true,
      user_metadata: { full_name: identity.name },
    };
    if (replacePassword) patch.password = password;
    const { error } = await admin.auth.admin.updateUserById(existing.id, patch);
    if (error) throw error;
    return existing.id;
  }
  const { data, error } = await admin.auth.admin.createUser({
    email: identity.email,
    password,
    email_confirm: true,
    user_metadata: { full_name: identity.name },
  });
  if (error) throw error;
  return data.user.id;
}

async function main() {
  refuseProductionIdentityWrite({ projectRef: PROJECT_REF });
  const { createClient } = await import("@supabase/supabase-js");
  const env = { ...loadEnvFile(ENV_FILE), ...loadEnvFile(ENV_LOCAL) };
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = env.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error("missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY");
  assertDevProject(url);

  const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const pub = createClient(url, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: institution, error: instErr } = await admin
    .from("institutions")
    .select("id")
    .limit(1)
    .maybeSingle();
  if (instErr || !institution?.id) throw new Error("no institution row for staff membership");
  const institutionId = institution.id;

  const { data: gsaRow } = await admin
    .from("users")
    .select("id")
    .eq("email", "gsa-ui@issm.test")
    .maybeSingle();
  const actorId = gsaRow?.id ?? null;

  const stored = loadEnvFile(IDENTITIES_FILE);
  const replacePasswords = process.env.CONFIRM_IDENTITY_PASSWORD_ROTATION === "rotate-existing-demo-passwords";
  assertNoSilentPasswordReplacement({
    existingPasswordKeys: IDENTITIES.map((identity) => identity.envPassword).filter(
      (key) => String(stored[key] ?? "").trim() !== "",
    ),
    rotationConfirmation: process.env.CONFIRM_IDENTITY_PASSWORD_ROTATION,
  });

  const updates = {};
  for (const identity of IDENTITIES) {
    const password = stored[identity.envPassword] || generatePassword();
    const userId = await ensureAuthUser(admin, identity, password, replacePasswords);

    const { error: userErr } = await admin.from("users").upsert(
      {
        id: userId,
        institution_id: institutionId,
        email: identity.email,
        full_name: identity.name,
        status: "ACTIVE",
        disabled_at: null,
      },
      { onConflict: "id" },
    );
    if (userErr) throw userErr;

    const { error: accessErr } = await admin.from("user_module_access").upsert(
      {
        institution_id: institutionId,
        user_id: userId,
        module: "ADMISSIONS",
        status: "ACTIVE",
        granted_by: actorId,
      },
      { onConflict: "user_id,module" },
    );
    if (accessErr) throw accessErr;

    const { data: membership } = await admin
      .from("admissions_staff_memberships")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("user_id", userId)
      .maybeSingle();

    if (membership?.id) {
      const { error } = await admin
        .from("admissions_staff_memberships")
        .update({
          role_code: identity.roleCode,
          status: "ACTIVE",
          updated_by: actorId,
        })
        .eq("id", membership.id);
      if (error) throw error;
    } else {
      const { error } = await admin.from("admissions_staff_memberships").insert({
        institution_id: institutionId,
        user_id: userId,
        role_code: identity.roleCode,
        status: "ACTIVE",
        created_by: actorId,
        updated_by: actorId,
      });
      if (error) throw error;
    }

    const { error: loginErr } = await pub.auth.signInWithPassword({
      email: identity.email,
      password,
    });
    if (loginErr) throw new Error(`login verify failed for ${identity.email}: ${loginErr.message}`);
    await pub.auth.signOut();

    updates[identity.envEmail] = identity.email;
    updates[identity.envPassword] = password;
    console.log(`provisioned role=${identity.roleCode} email=${identity.email} login=OK`);
  }

  mergeIdentitiesFile(updates);
  console.log(`wrote ${IDENTITIES_FILE} keys=${Object.keys(updates).length}`);
  console.log("passwords=[REDACTED]");
}

main().catch((error) => {
  console.error(`provision_status=FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
