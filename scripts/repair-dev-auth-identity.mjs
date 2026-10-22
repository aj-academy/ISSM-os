/**
 * Repair a single DEV @issm.test identity: sync password from .env.identities.local
 * to Auth, confirm email, ensure app user + module access + MODULE_ADMIN where needed.
 * Never prints passwords. DEV project only.
 *
 * Usage:
 *   node scripts/repair-dev-auth-identity.mjs admissions-admin
 *   node scripts/repair-dev-auth-identity.mjs admissions-officer
 *   node scripts/repair-dev-auth-identity.mjs unauthorized-student
 */
import { createClient } from "@supabase/supabase-js";
import { assertProductionIdentityWriterRefused } from "./lib/refuse-production-migration-writer.mjs";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";

const PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const ROOT = process.cwd();
const IDENTITIES_FILE = path.join(ROOT, ".env.identities.local");

const TARGETS = {
  "admissions-admin": {
    emailKey: "DEV_ADMISSIONS_ADMIN_EMAIL",
    passwordKey: "DEV_ADMISSIONS_ADMIN_PASSWORD",
    emailFallback: "admissions-admin-ui@issm.test",
    name: "DEV UI Admissions Admin",
    module: "ADMISSIONS",
    moduleAdmin: true,
  },
  "admissions-officer": {
    emailKey: "DEV_ADMISSIONS_OFFICER_EMAIL",
    passwordKey: "DEV_ADMISSIONS_OFFICER_PASSWORD",
    emailFallback: "admissions-officer-ui@issm.test",
    name: "DEV UI Admissions Officer",
    module: "ADMISSIONS",
    moduleAdmin: false,
    admissionsStaffRole: "ADMISSIONS_ADMIN",
  },
  "unauthorized-student": {
    emailKey: "DEV_ACADEMICS_STUDENT_EMAIL",
    passwordKey: "DEV_ACADEMICS_STUDENT_PASSWORD",
    emailFallback: "academics-student-ui@issm.test",
    name: "DEV UI Academics Student",
    module: "ACADEMICS",
    moduleAdmin: false,
    /** Explicitly no ADMISSIONS module access — used for RLS denial proofs. */
    denyModules: ["ADMISSIONS"],
  },
};

function loadEnv(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function errText(error) {
  if (!error) return "unknown";
  if (typeof error === "string") return error;
  return error.message || error.code || JSON.stringify(error);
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

async function main() {
  assertProductionIdentityWriterRefused(PROJECT_REF);
  const key = process.argv[2];
  const target = TARGETS[key];
  if (!target) {
    console.error(`usage: node scripts/repair-dev-auth-identity.mjs <${Object.keys(TARGETS).join("|")}>`);
    process.exit(1);
  }

  const local = loadEnv(path.join(ROOT, ".env.local"));
  const ids = loadEnv(path.join(ROOT, ".env.identities.local"));
  const url = local.NEXT_PUBLIC_SUPABASE_URL;
  const secret = local.SUPABASE_SECRET_KEY;
  if (!url || !secret) throw new Error("missing supabase env");
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [url, process.env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });

  const email = (ids[target.emailKey] || target.emailFallback).toLowerCase();
  let password = ids[target.passwordKey];
  if (!password) {
    password = `Issm8b!${randomBytes(18).toString("base64url")}`;
    appendFileSync(
      IDENTITIES_FILE,
      `\n# Auto-provisioned by repair-dev-auth-identity (${key})\n${target.emailKey}=${email}\n${target.passwordKey}=${password}\n`,
      "utf8",
    );
    console.log(`identities=APPENDED keys=${target.emailKey},${target.passwordKey}`);
  }

  const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const pub = createClient(url, local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: institution, error: instErr } = await admin
    .from("institutions")
    .select("id")
    .limit(1)
    .maybeSingle();
  if (instErr) throw new Error(errText(instErr));
  if (!institution?.id) throw new Error("no institution");

  let authUser = await findAuthUserByEmail(admin, email);
  if (!authUser) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: target.name },
    });
    if (error) throw new Error(errText(error));
    authUser = data.user;
    console.log(`auth_user=CREATED email=${email}`);
  } else {
    const { error } = await admin.auth.admin.updateUserById(authUser.id, {
      password,
      email_confirm: true,
      user_metadata: { full_name: target.name },
      ban_duration: "none",
    });
    if (error) throw new Error(errText(error));
    console.log(`auth_user=UPDATED email=${email}`);
  }

  const userId = authUser.id;
  const { error: userErr } = await admin.from("users").upsert(
    {
      id: userId,
      institution_id: institution.id,
      email,
      full_name: target.name,
      status: "ACTIVE",
      disabled_at: null,
    },
    { onConflict: "id" },
  );
  if (userErr) throw new Error(`users upsert: ${errText(userErr)}`);

  const { error: accessErr } = await admin.from("user_module_access").upsert(
    {
      institution_id: institution.id,
      user_id: userId,
      module: target.module,
      status: "ACTIVE",
    },
    { onConflict: "user_id,module" },
  );
  if (accessErr) throw new Error(`module access: ${errText(accessErr)}`);

  if (target.moduleAdmin) {
    const { data: moduleRow, error: modErr } = await admin
      .from("modules")
      .select("id")
      .eq("code", target.module)
      .maybeSingle();
    if (modErr) throw new Error(`modules: ${errText(modErr)}`);
    const { data: roleRow, error: roleErr } = await admin
      .from("roles")
      .select("id")
      .eq("code", "MODULE_ADMIN")
      .maybeSingle();
    if (roleErr) throw new Error(`roles: ${errText(roleErr)}`);
    if (!moduleRow?.id || !roleRow?.id) throw new Error("missing modules/roles row for MODULE_ADMIN");

    const { data: existing } = await admin
      .from("user_module_roles")
      .select("id, status")
      .eq("user_id", userId)
      .eq("module_id", moduleRow.id)
      .eq("role_id", roleRow.id)
      .maybeSingle();

    if (existing?.id) {
      const { error } = await admin
        .from("user_module_roles")
        .update({ status: "ACTIVE" })
        .eq("id", existing.id);
      if (error) throw new Error(`module role update: ${errText(error)}`);
    } else {
      const { error } = await admin.from("user_module_roles").insert({
        institution_id: institution.id,
        user_id: userId,
        module_id: moduleRow.id,
        role_id: roleRow.id,
        status: "ACTIVE",
      });
      if (error) throw new Error(`module role insert: ${errText(error)}`);
    }
    console.log("module_admin=GRANTED");
  }

  if (target.admissionsStaffRole) {
    const { data: existingStaff } = await admin
      .from("admissions_staff_memberships")
      .select("id, status")
      .eq("user_id", userId)
      .eq("institution_id", institution.id)
      .eq("role_code", target.admissionsStaffRole)
      .maybeSingle();
    if (existingStaff?.id) {
      const { error } = await admin
        .from("admissions_staff_memberships")
        .update({ status: "ACTIVE" })
        .eq("id", existingStaff.id);
      if (error) throw new Error(`staff membership update: ${errText(error)}`);
    } else {
      const { error } = await admin.from("admissions_staff_memberships").insert({
        institution_id: institution.id,
        user_id: userId,
        role_code: target.admissionsStaffRole,
        status: "ACTIVE",
      });
      if (error) throw new Error(`staff membership insert: ${errText(error)}`);
    }
    console.log(`admissions_staff=${target.admissionsStaffRole}`);
  }

  for (const denyModule of target.denyModules ?? []) {
    const { error } = await admin
      .from("user_module_access")
      .update({ status: "REVOKED" })
      .eq("user_id", userId)
      .eq("module", denyModule);
    if (error) throw new Error(`deny module ${denyModule}: ${errText(error)}`);
    console.log(`module_denied=${denyModule}`);
  }

  const { error: loginErr } = await pub.auth.signInWithPassword({ email, password });
  if (loginErr) throw new Error(`login verify failed: ${errText(loginErr)}`);
  await pub.auth.signOut();

  console.log(`repair=PASS email=${email} module=${target.module} login=OK`);
  console.log("password=[REDACTED]");
}

main().catch((error) => {
  console.error(`repair=FAIL ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
