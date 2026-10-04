/**
 * Safe auth identity audit for DEV project only.
 * Never prints passwords, tokens, or secret keys.
 *
 * Usage: node scripts/audit-auth-identities.mjs
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const PROJECT_REF = "ulfpefapjpglqrqbmgxp";
const ROOT = process.cwd();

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

const local = loadEnv(path.join(ROOT, ".env.local"));
const ids = loadEnv(path.join(ROOT, ".env.identities.local"));

function hostRef(url) {
  try {
    const host = new URL(url).hostname;
    const m = host.match(/^([a-z0-9]+)\.supabase\.co$/i);
    return { host, ref: m?.[1] ?? "unknown" };
  } catch {
    return { host: "invalid", ref: "invalid" };
  }
}

const urlInfo = hostRef(local.NEXT_PUBLIC_SUPABASE_URL || "");
console.log(`env_project_ref=${urlInfo.ref}`);
console.log(`env_project_host=${urlInfo.host}`);
console.log(`expected_dev_ref=${PROJECT_REF}`);
console.log(`project_match=${urlInfo.ref === PROJECT_REF ? "PASS" : "FAIL"}`);
console.log(`app_url_configured=${local.NEXT_PUBLIC_APP_URL ? "YES" : "NO"}`);
console.log(`secret_key_present=${local.SUPABASE_SECRET_KEY ? "YES" : "NO"}`);
console.log(`publishable_key_present=${Boolean(local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)}`);

if (urlInfo.ref !== PROJECT_REF && process.env.ISSM_ALLOW_DEV_PROVISION !== "1") {
  console.error("refused: app is not targeting the known DEV project");
  process.exit(2);
}

const admin = createClient(local.NEXT_PUBLIC_SUPABASE_URL, local.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = createClient(
  local.NEXT_PUBLIC_SUPABASE_URL,
  local.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

/** Configured identities: label, emailKey, passwordKey, module, role, expectedLanding, source */
const CATALOG = [
  { label: "GSA (DEV_GSA)", emailKey: "DEV_GSA_EMAIL", passwordKey: "DEV_GSA_PASSWORD", module: "GLOBAL", role: "GLOBAL_SUPER_ADMIN", landing: "/super-admin/dashboard", fallbackEmail: "gsa-ui@issm.test" },
  { label: "Admissions Module Admin", emailKey: "DEV_ADMISSIONS_ADMIN_EMAIL", passwordKey: "DEV_ADMISSIONS_ADMIN_PASSWORD", module: "ADMISSIONS", role: "MODULE_ADMIN", landing: "/admissions/admin" },
  { label: "Admissions Officer", emailKey: "DEV_ADMISSIONS_OFFICER_EMAIL", passwordKey: "DEV_ADMISSIONS_OFFICER_PASSWORD", module: "ADMISSIONS", role: "ADMISSIONS_ADMIN", landing: "/admissions/dashboard" },
  { label: "Admissions Manager", emailKey: "DEV_ADMISSIONS_MANAGER_EMAIL", passwordKey: "DEV_ADMISSIONS_MANAGER_PASSWORD", module: "ADMISSIONS", role: "ADMISSIONS_MANAGER", landing: "/admissions/dashboard" },
  { label: "Counsellor", emailKey: "DEV_ADMISSIONS_COUNSELLOR_EMAIL", passwordKey: "DEV_ADMISSIONS_COUNSELLOR_PASSWORD", module: "ADMISSIONS", role: "COUNSELLOR", landing: "/admissions/dashboard" },
  { label: "Application Reviewer", emailKey: "DEV_ADMISSIONS_REVIEWER_EMAIL", passwordKey: "DEV_ADMISSIONS_REVIEWER_PASSWORD", module: "ADMISSIONS", role: "APPLICATION_REVIEWER", landing: "/admissions/dashboard" },
  { label: "Panel Member", emailKey: "DEV_ADMISSIONS_PANEL_EMAIL", passwordKey: "DEV_ADMISSIONS_PANEL_PASSWORD", module: "ADMISSIONS", role: "PANEL_MEMBER", landing: "/admissions/dashboard" },
  { label: "Academic Admin", emailKey: "DEV_ACADEMICS_ADMIN_EMAIL", passwordKey: "DEV_ACADEMICS_ADMIN_PASSWORD", module: "ACADEMICS", role: "MODULE_ADMIN", landing: "/academics/admin" },
  { label: "Coordinator", emailKey: "DEV_ACADEMICS_COORDINATOR_EMAIL", passwordKey: "DEV_ACADEMICS_COORDINATOR_PASSWORD", module: "ACADEMICS", role: "FACULTY_COORDINATOR", landing: "/academics/coordinator" },
  { label: "Faculty", emailKey: "DEV_ACADEMICS_FACULTY_EMAIL", passwordKey: "DEV_ACADEMICS_FACULTY_PASSWORD", module: "ACADEMICS", role: "FACULTY", landing: "/academics/faculty" },
  { label: "Student (Academics UI)", emailKey: "DEV_ACADEMICS_STUDENT_EMAIL", passwordKey: "DEV_ACADEMICS_STUDENT_PASSWORD", module: "ACADEMICS", role: "STUDENT", landing: "/academics/student" },
  { label: "Placement Head", emailKey: "DEV_PLACEMENTS_HEAD_EMAIL", passwordKey: "DEV_PLACEMENTS_HEAD_PASSWORD", module: "PLACEMENTS", role: "MODULE_ADMIN", landing: "/placements/dashboard", altEmailKey: "DEV_PLACEMENTS_ADMIN_EMAIL", altPasswordKey: "DEV_PLACEMENTS_ADMIN_PASSWORD" },
  { label: "Placement Coordinator", emailKey: "DEV_PLACEMENTS_COORDINATOR_EMAIL", passwordKey: "DEV_PLACEMENTS_COORDINATOR_PASSWORD", module: "PLACEMENTS", role: "PLACEMENT_COORDINATOR", landing: "/placements/dashboard" },
  { label: "Placement Student", emailKey: "DEV_PLACEMENTS_STUDENT_EMAIL", passwordKey: "DEV_PLACEMENTS_STUDENT_PASSWORD", module: "PLACEMENTS", role: "STUDENT", landing: "/placements/my-drives" },
  // Legacy / E2E aliases in .env.local (often stale)
  { label: "E2E Super Admin (legacy)", emailKey: "E2E_SUPER_ADMIN_EMAIL", passwordKey: "E2E_SUPER_ADMIN_PASSWORD", module: "GLOBAL", role: "GLOBAL_SUPER_ADMIN", landing: "/super-admin/dashboard", source: "env.local", expectedStale: true },
  { label: "E2E Admissions Officer (legacy)", emailKey: "E2E_ADMISSIONS_OFFICER_EMAIL", passwordKey: "E2E_ADMISSIONS_OFFICER_PASSWORD", module: "ADMISSIONS", role: "ADMISSIONS_ADMIN", landing: "/admissions/dashboard", source: "env.local", expectedStale: true },
  { label: "SECURITY GSA", emailKey: "SECURITY_E2E_GSA_EMAIL", passwordKey: "SECURITY_E2E_GSA_PASSWORD", module: "GLOBAL", role: "GLOBAL_SUPER_ADMIN", landing: "/super-admin/dashboard", fallbackEmail: "security-gsa@issm.test" },
  { label: "SECURITY Inactive Student", emailKey: "SECURITY_E2E_INACTIVE_STUDENT_EMAIL", passwordKey: "SECURITY_E2E_INACTIVE_STUDENT_PASSWORD", module: "ACADEMICS", role: "STUDENT", landing: "/academics/student", expectedBlocked: true, fallbackEmail: "security-inactive-student@issm.test" },
];

function resolveCredential(row) {
  const email =
    ids[row.emailKey] ||
    local[row.emailKey] ||
    (row.altEmailKey ? ids[row.altEmailKey] || local[row.altEmailKey] : "") ||
    row.fallbackEmail ||
    "";
  const password =
    ids[row.passwordKey] ||
    local[row.passwordKey] ||
    (row.altPasswordKey ? ids[row.altPasswordKey] || local[row.altPasswordKey] : "") ||
    "";
  return { email: String(email).trim().toLowerCase(), password: String(password) };
}

async function findAuthUserByEmail(email) {
  for (let page = 1; page <= 15; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const found = (data.users ?? []).find((u) => (u.email || "").toLowerCase() === email);
    if (found) return found;
    if ((data.users ?? []).length < 200) return null;
  }
  return null;
}

async function auditOne(row) {
  const { email, password } = resolveCredential(row);
  const result = {
    label: row.label,
    email: email || "(missing)",
    module: row.module,
    role: row.role,
    landing: row.landing,
    configured: Boolean(email && password),
    authUser: "NO",
    passwordOk: "NO",
    confirmed: "N/A",
    banned: "N/A",
    appUser: "NO",
    appActive: "N/A",
    institution: "N/A",
    moduleAccess: "N/A",
    staffRole: "N/A",
    platformRoles: "N/A",
    loginClass: "NOT_CONFIGURED",
    category: row.expectedStale ? "A/stale-alias" : row.expectedBlocked ? "expected-blocked" : "",
  };

  if (!email || !password) {
    result.loginClass = "NOT_CONFIGURED";
    return result;
  }

  const authUser = await findAuthUserByEmail(email);
  if (!authUser) {
    result.loginClass = "USER_NOT_FOUND";
    result.category = result.category || "B";
    return result;
  }

  result.authUser = "YES";
  result.confirmed = authUser.email_confirmed_at ? "YES" : "NO";
  result.banned = authUser.banned_until || authUser.banned ? "YES" : "NO";

  const { error: signErr } = await anon.auth.signInWithPassword({ email, password });
  if (signErr) {
    result.passwordOk = "NO";
    result.loginClass = signErr.code || signErr.message || "INVALID";
    if (String(result.loginClass).includes("invalid") || signErr.status === 400) {
      result.category = result.category || "A";
    } else if (String(result.loginClass).includes("confirm")) {
      result.category = "G";
    } else {
      result.category = result.category || "A";
    }
  } else {
    result.passwordOk = "YES";
    result.loginClass = "AUTH_PASS";
    await anon.auth.signOut();
  }

  const { data: appUser, error: appErr } = await admin
    .from("users")
    .select("id, email, status, institution_id, disabled_at")
    .eq("id", authUser.id)
    .maybeSingle();
  if (appErr) {
    result.appUser = `ERR`;
  } else if (!appUser) {
    result.appUser = "NO";
    result.category = result.category || "C";
  } else {
    result.appUser = "YES";
    result.appActive = appUser.status === "ACTIVE" && !appUser.disabled_at ? "YES" : `NO(${appUser.status})`;
    result.institution = appUser.institution_id ? "YES" : "NO";
    if (appUser.status !== "ACTIVE" && !row.expectedBlocked) result.category = result.category || "F";
    if (appUser.status !== "ACTIVE" && row.expectedBlocked) result.category = "expected-blocked";
  }

  if (appUser) {
    const { data: mods } = await admin
      .from("user_module_access")
      .select("module, status")
      .eq("user_id", authUser.id);
    const activeMods = (mods ?? []).filter((m) => m.status === "ACTIVE").map((m) => m.module);
    if (row.module === "GLOBAL") {
      result.moduleAccess = "GSA";
    } else {
      result.moduleAccess = activeMods.includes(row.module) ? "YES" : `NO(${activeMods.join("|") || "none"})`;
      if (result.moduleAccess !== "YES" && result.passwordOk === "YES") result.category = result.category || "D";
    }

    const { data: roles } = await admin
      .from("user_roles")
      .select("roles(code), status")
      .eq("user_id", authUser.id);
    const roleCodes = (roles ?? [])
      .filter((r) => !r.status || r.status === "ACTIVE")
      .map((r) => (Array.isArray(r.roles) ? r.roles[0]?.code : r.roles?.code))
      .filter(Boolean);
    const { data: modRoles } = await admin
      .from("user_module_roles")
      .select("status, modules(code), roles(code)")
      .eq("user_id", authUser.id);
    const modRoleCodes = (modRoles ?? [])
      .filter((r) => r.status === "ACTIVE")
      .map((r) => {
        const mod = Array.isArray(r.modules) ? r.modules[0]?.code : r.modules?.code;
        const role = Array.isArray(r.roles) ? r.roles[0]?.code : r.roles?.code;
        return mod && role ? `${mod}:${role}` : null;
      })
      .filter(Boolean);
    result.platformRoles = [...roleCodes, ...modRoleCodes].join("|") || "none";

    if (row.module === "ADMISSIONS" && row.role !== "MODULE_ADMIN") {
      const { data: staff } = await admin
        .from("admissions_staff_memberships")
        .select("role_code, status")
        .eq("user_id", authUser.id)
        .eq("institution_id", appUser.institution_id);
      const activeStaff = (staff ?? []).filter((s) => s.status === "ACTIVE");
      const match = activeStaff.find((s) => s.role_code === row.role);
      result.staffRole = match ? "YES" : `NO(${activeStaff.map((s) => s.role_code).join("|") || "none"})`;
      if (result.staffRole !== "YES" && result.passwordOk === "YES") result.category = result.category || "E";
    } else if (row.role === "MODULE_ADMIN" && row.module !== "GLOBAL") {
      const has =
        modRoleCodes.includes(`${row.module}:MODULE_ADMIN`) ||
        roleCodes.includes("MODULE_ADMIN") ||
        roleCodes.includes("GLOBAL_SUPER_ADMIN");
      result.staffRole = has ? "YES(module_admin)" : "NO";
      if (!has && result.passwordOk === "YES") result.category = result.category || "E";
    } else if (row.module === "GLOBAL") {
      const has = roleCodes.includes("GLOBAL_SUPER_ADMIN") || roleCodes.includes("SUPER_ADMIN");
      result.staffRole = has ? "YES(gsa)" : "NO";
      if (!has && result.passwordOk === "YES") result.category = result.category || "E";
    } else {
      const has = roleCodes.includes(row.role) || modRoleCodes.some((x) => x.endsWith(`:${row.role}`));
      result.staffRole = has ? "YES" : `NO`;
      if (!has && result.passwordOk === "YES") result.category = result.category || "E";
    }
  }

  if (result.passwordOk === "YES" && result.appUser === "YES" && result.appActive === "YES") {
    if (result.category === "" || result.category === "A/stale-alias") {
      // membership checks may still fail
      if (
        (row.module === "GLOBAL" && result.staffRole.startsWith("YES")) ||
        (result.moduleAccess === "YES" || result.moduleAccess === "GSA") &&
          String(result.staffRole).startsWith("YES")
      ) {
        result.loginClass = "READY";
        if (!row.expectedStale) result.category = result.category || "OK";
      } else if (result.loginClass === "AUTH_PASS") {
        result.loginClass = "AUTH_OK_AUTHZ_FAIL";
      }
    } else if (result.category === "expected-blocked" && result.appActive !== "YES") {
      result.loginClass = "EXPECTED_BLOCKED";
    }
  }

  if (row.expectedBlocked && result.passwordOk === "YES" && result.appActive !== "YES") {
    result.loginClass = "EXPECTED_BLOCKED";
    result.category = "expected-blocked";
  }

  return result;
}

const rows = [];
for (const item of CATALOG) {
  try {
    rows.push(await auditOne(item));
  } catch (error) {
    rows.push({
      label: item.label,
      email: resolveCredential(item).email || "(error)",
      module: item.module,
      role: item.role,
      landing: item.landing,
      configured: false,
      authUser: "ERR",
      passwordOk: "ERR",
      confirmed: "ERR",
      banned: "ERR",
      appUser: "ERR",
      appActive: "ERR",
      institution: "ERR",
      moduleAccess: "ERR",
      staffRole: "ERR",
      platformRoles: "ERR",
      loginClass: String(error?.message || error).slice(0, 120),
      category: "ERR",
    });
  }
}

console.log("\n=== IDENTITY MATRIX ===");
console.log(
  [
    "Label",
    "Email",
    "Auth",
    "Password",
    "Confirmed",
    "Banned",
    "AppUser",
    "Active",
    "Institution",
    "Module",
    "RoleMatch",
    "Login",
    "Category",
  ].join(" | "),
);
for (const r of rows) {
  console.log(
    [
      r.label,
      r.email,
      r.authUser,
      r.passwordOk,
      r.confirmed,
      r.banned,
      r.appUser,
      r.appActive,
      r.institution,
      r.moduleAccess,
      r.staffRole,
      r.loginClass,
      r.category || "-",
    ].join(" | "),
  );
}

// Orphan / consistency sample for @issm.test
const { data: testUsers } = await admin
  .from("users")
  .select("id, email, status")
  .ilike("email", "%@issm.test");
const testEmails = new Set((testUsers ?? []).map((u) => (u.email || "").toLowerCase()));
let authWithoutApp = 0;
let appWithoutWorkingPassword = 0;
for (const r of rows) {
  if (r.authUser === "YES" && r.appUser === "NO") authWithoutApp += 1;
  if (r.appUser === "YES" && r.passwordOk === "NO" && !String(r.category).includes("expected")) {
    appWithoutWorkingPassword += 1;
  }
}

console.log("\n=== CONSISTENCY ===");
console.log(`configured_rows=${rows.length}`);
console.log(`ready=${rows.filter((r) => r.loginClass === "READY").length}`);
console.log(`auth_pass_authz_fail=${rows.filter((r) => r.loginClass === "AUTH_OK_AUTHZ_FAIL").length}`);
console.log(`password_fail=${rows.filter((r) => r.passwordOk === "NO" && r.configured).length}`);
console.log(`auth_without_app_user=${authWithoutApp}`);
console.log(`stale_password_with_app_user=${appWithoutWorkingPassword}`);
console.log(`issm_test_app_users=${testEmails.size}`);
console.log(`expected_blocked=${rows.filter((r) => r.loginClass === "EXPECTED_BLOCKED").length}`);
