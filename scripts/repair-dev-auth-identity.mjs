/**
 * Repair a single DEV @issm.test identity: sync password from .env.identities.local
 * to Auth, confirm email, ensure app user + module access + MODULE_ADMIN where needed.
 * Never prints passwords. DEV project only.
 *
 * Usage:
 *   node scripts/repair-dev-auth-identity.mjs admissions-admin
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const ROOT = process.cwd();

const TARGETS = {
  "admissions-admin": {
    emailKey: "DEV_ADMISSIONS_ADMIN_EMAIL",
    passwordKey: "DEV_ADMISSIONS_ADMIN_PASSWORD",
    emailFallback: "admissions-admin-ui@issm.test",
    name: "DEV UI Admissions Admin",
    module: "ADMISSIONS",
    moduleAdmin: true,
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
  if (!new URL(url).hostname.includes(PROJECT_REF) && process.env.ISSM_ALLOW_DEV_PROVISION !== "1") {
    throw new Error("refused: not DEV project");
  }

  const email = (ids[target.emailKey] || target.emailFallback).toLowerCase();
  const password = ids[target.passwordKey];
  if (!password) throw new Error(`missing ${target.passwordKey} in .env.identities.local`);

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
