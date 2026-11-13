/**
 * Read-only sign-in probe for acceptance. Never prints passwords or tokens.
 * Refuses production project.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const PROD = "ulfpefapjpglqrqbmgxp";
const QA = "wfjfqrhrvfxhtehipnwv";

function applyEnvFile(file) {
  if (!existsSync(file)) return false;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    const key = line.slice(0, i).trim();
    let value = line.slice(i + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
  return true;
}

const root = process.cwd();
const loaded = {
  local: applyEnvFile(path.join(root, ".env.local")),
  identities: applyEnvFile(path.join(root, ".env.identities.local")),
  qaLogins: applyEnvFile(path.join(root, ".env.qa-pr301-logins.local")),
};

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
const anon = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "";
const secret = process.env.SUPABASE_SECRET_KEY || "";
const ref = (url.match(/https:\/\/([a-z0-9]{20})\.supabase/) || [])[1] || "UNKNOWN";

if (ref === PROD) {
  console.error("REFUSED: production project");
  process.exit(2);
}

console.log(
  JSON.stringify(
    {
      loaded,
      projectRef: ref,
      isQa: ref === QA,
      hasAnon: anon.length > 10,
      hasSecret: secret.length > 10,
    },
    null,
    2,
  ),
);

const identities = [
  ["superAdmin", "SECURITY_E2E_GSA_EMAIL", "SECURITY_E2E_GSA_PASSWORD"],
  ["coordinatorA", "SECURITY_E2E_COORDINATOR_A_EMAIL", "SECURITY_E2E_COORDINATOR_A_PASSWORD"],
  ["coordinatorB", "SECURITY_E2E_COORDINATOR_B_EMAIL", "SECURITY_E2E_COORDINATOR_B_PASSWORD"],
  ["facultyA", "SECURITY_E2E_FACULTY_A_EMAIL", "SECURITY_E2E_FACULTY_A_PASSWORD"],
  ["facultyB", "SECURITY_E2E_FACULTY_B_EMAIL", "SECURITY_E2E_FACULTY_B_PASSWORD"],
  ["studentA", "SECURITY_E2E_STUDENT_A_EMAIL", "SECURITY_E2E_STUDENT_A_PASSWORD"],
  ["studentB", "SECURITY_E2E_STUDENT_B_EMAIL", "SECURITY_E2E_STUDENT_B_PASSWORD"],
  ["inactiveStudent", "SECURITY_E2E_INACTIVE_STUDENT_EMAIL", "SECURITY_E2E_INACTIVE_STUDENT_PASSWORD"],
  ["qaGsa", "QA_GSA_EMAIL", "QA_GSA_PASSWORD"],
  ["qaAdmin", "QA_ADMISSIONS_ADMIN_EMAIL", "QA_ADMISSIONS_ADMIN_PASSWORD"],
  ["qaManager", "QA_ADMISSIONS_MANAGER_EMAIL", "QA_ADMISSIONS_MANAGER_PASSWORD"],
  ["qaOfficer", "QA_ADMISSIONS_OFFICER_EMAIL", "QA_ADMISSIONS_OFFICER_PASSWORD"],
  ["qaAcademics", "QA_ACADEMICS_ADMIN_EMAIL", "QA_ACADEMICS_ADMIN_PASSWORD"],
];

const userClient = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const admin = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const emailIndex = new Map();
for (let page = 1; page <= 5; page++) {
  const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
  if (error) {
    console.log(JSON.stringify({ adminListError: error.message }));
    break;
  }
  for (const u of data?.users || []) {
    if (u.email) emailIndex.set(u.email.toLowerCase(), u);
  }
  if ((data?.users || []).length < 200) break;
}

const results = [];
for (const [key, emailEnv, passEnv] of identities) {
  const email = process.env[emailEnv] || "";
  const password = process.env[passEnv] || "";
  const row = {
    key,
    emailEnv,
    emailPresent: email.length > 0,
    passwordPresent: password.length > 0,
    emailDomain: email.includes("@") ? email.split("@")[1] : null,
  };
  if (!email || !password) {
    row.status = "MISSING_ENV";
    results.push(row);
    continue;
  }
  const hit = emailIndex.get(email.toLowerCase());
  row.userFoundOnProject = Boolean(hit);
  row.emailConfirmed = hit?.email_confirmed_at ? true : false;
  row.banned = Boolean(hit?.banned_until);

  const { error } = await userClient.auth.signInWithPassword({ email, password });
  if (error) {
    row.status = "SIGNIN_FAIL";
    row.errorCode = error.code || null;
    row.errorStatus = error.status || null;
    row.errorMessage = error.message;
  } else {
    row.status = "SIGNIN_OK";
    await userClient.auth.signOut().catch(() => undefined);
  }
  results.push(row);
}

const summary = {
  signinOk: results.filter((r) => r.status === "SIGNIN_OK").map((r) => r.key),
  signinFail: results.filter((r) => r.status === "SIGNIN_FAIL").map((r) => r.key),
  missingEnv: results.filter((r) => r.status === "MISSING_ENV").map((r) => r.key),
  notOnProject: results.filter((r) => r.userFoundOnProject === false).map((r) => r.key),
};
const devIds = [
  ["DEV_GSA", "DEV_GSA_EMAIL", "DEV_GSA_PASSWORD"],
  ["DEV_ADM_ADMIN", "DEV_ADMISSIONS_ADMIN_EMAIL", "DEV_ADMISSIONS_ADMIN_PASSWORD"],
  ["DEV_ADM_MGR", "DEV_ADMISSIONS_MANAGER_EMAIL", "DEV_ADMISSIONS_MANAGER_PASSWORD"],
  ["DEV_ADM_OFF", "DEV_ADMISSIONS_OFFICER_EMAIL", "DEV_ADMISSIONS_OFFICER_PASSWORD"],
  ["DEV_ADM_COUN", "DEV_ADMISSIONS_COUNSELLOR_EMAIL", "DEV_ADMISSIONS_COUNSELLOR_PASSWORD"],
  ["DEV_ACAD_ADMIN", "DEV_ACADEMICS_ADMIN_EMAIL", "DEV_ACADEMICS_ADMIN_PASSWORD"],
];
const devResults = [];
for (const [key, emailEnv, passEnv] of devIds) {
  const email = process.env[emailEnv] || "";
  const password = process.env[passEnv] || "";
  if (!email || !password) {
    devResults.push({ key, status: "MISSING_ENV" });
    continue;
  }
  const hit = emailIndex.get(email.toLowerCase());
  const { error } = await userClient.auth.signInWithPassword({ email, password });
  if (error) {
    devResults.push({
      key,
      status: "SIGNIN_FAIL",
      userFoundOnProject: Boolean(hit),
      errorMessage: error.message,
    });
  } else {
    devResults.push({ key, status: "SIGNIN_OK", userFoundOnProject: Boolean(hit) });
    await userClient.auth.signOut().catch(() => undefined);
  }
}

console.log(JSON.stringify({ summary, signInProbe: results, devProbe: devResults }, null, 2));
