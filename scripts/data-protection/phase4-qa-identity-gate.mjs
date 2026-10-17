/**
 * Identity gate for Phase 4 Storage QA.
 * Loads ONLY .env.storage-qa.local — never .env.local.
 * Prints no secrets.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";
const ENV_FILE = path.resolve(".env.storage-qa.local");
const REQUIRED = [
  "ISSM_QA_PROJECT_REF",
  "NEXT_PUBLIC_SUPABASE_URL",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "ISSM_QA_DATABASE_URL",
  "ISSM_DOCUMENT_RECOVERY_ENABLED",
];

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    console.log("QA_ENV_LOADED=FAIL");
    console.log("MISSING_FILE=.env.storage-qa.local");
    process.exit(2);
  }
  const out = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    out[t.slice(0, i)] = t.slice(i + 1);
  }
  return out;
}

function redactedHost(urlString) {
  try {
    return new URL(urlString).hostname;
  } catch {
    return "INVALID_URL";
  }
}

function pgProjectHint(dbUrl) {
  try {
    const u = new URL(dbUrl);
    // supabase pooler usernames often look like postgres.<project-ref>
    const user = decodeURIComponent(u.username || "");
    const host = u.hostname || "";
    return { user, host, port: u.port || "" };
  } catch {
    return { user: "", host: "INVALID", port: "" };
  }
}

const env = loadEnvFile(ENV_FILE);
console.log("QA_ENV_LOADED=PASS");
console.log("QA_ENV_SOURCE=.env.storage-qa.local");
console.log("ENV_LOCAL_FALLBACK=NO");

const missing = REQUIRED.filter((k) => !env[k] || !String(env[k]).trim());
if (missing.length) {
  console.log("REQUIRED_VARS=FAIL");
  for (const k of missing) console.log("MISSING_VAR=" + k);
  process.exit(2);
}
console.log("REQUIRED_VARS=PASS");

const qaRef = String(env.ISSM_QA_PROJECT_REF).trim();
const url = String(env.NEXT_PUBLIC_SUPABASE_URL).trim();
let urlRef = "";
try {
  urlRef = new URL(url).hostname.split(".")[0] || "";
} catch {
  console.log("URL_PARSE=FAIL");
  process.exit(2);
}

console.log("QA_PROJECT_REF=" + qaRef);
console.log("URL_HOST=" + redactedHost(url));
console.log("URL_PROJECT_REF=" + urlRef);

if (qaRef === PRODUCTION_REF || urlRef === PRODUCTION_REF) {
  console.log("PRODUCTION_REF_BLOCKED=FAIL");
  console.log("REASON=production_ref_detected");
  process.exit(3);
}
console.log("PRODUCTION_REF_BLOCKED=PASS");

if (qaRef !== urlRef) {
  console.log("URL_REF_MATCH=FAIL");
  process.exit(3);
}
console.log("URL_REF_MATCH=PASS");

const pg = pgProjectHint(env.ISSM_QA_DATABASE_URL);
console.log("DB_HOST=" + pg.host);
console.log("DB_USER_PREFIX=" + (pg.user.includes(".") ? pg.user.split(".")[0] : pg.user ? "present" : "empty"));
const userRef = pg.user.includes(".") ? pg.user.split(".").slice(1).join(".") : "";
const hostHasRef = pg.host.includes(qaRef);
const userHasRef = userRef === qaRef || pg.user.endsWith("." + qaRef);
if (!hostHasRef && !userHasRef) {
  console.log("DB_PROJECT_MATCH=FAIL");
  console.log("REASON=db_url_does_not_reference_qa_project_ref");
  process.exit(3);
}
if (pg.host.includes(PRODUCTION_REF) || pg.user.includes(PRODUCTION_REF)) {
  console.log("DB_PROJECT_MATCH=FAIL");
  console.log("REASON=production_ref_in_database_url");
  process.exit(3);
}
console.log("DB_PROJECT_MATCH=PASS");

// API key auth against QA only
const service = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anon = createClient(url, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const authProbe = await service.auth.admin.listUsers({ page: 1, perPage: 1 });
if (authProbe.error) {
  console.log("SERVICE_ROLE_AUTH=FAIL");
  console.log("SERVICE_ROLE_ERROR_CODE=" + (authProbe.error.status || authProbe.error.code || "unknown"));
  process.exit(3);
}
console.log("SERVICE_ROLE_AUTH=PASS");

const anonProbe = await anon.from("institutions").select("id").limit(0);
 // missing table is OK; wrong project/key usually Unauthorized
if (anonProbe.error && /Invalid API key|JWT|401|403/i.test(anonProbe.error.message)) {
  console.log("ANON_KEY_AUTH=FAIL");
  console.log("ANON_ERROR=" + anonProbe.error.message.slice(0, 80));
  process.exit(3);
}
console.log("ANON_KEY_AUTH=PASS");
console.log("IDENTITY_GATE=PASS");
