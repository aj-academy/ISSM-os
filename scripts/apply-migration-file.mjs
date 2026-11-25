/**
 * Apply one reviewed SQL migration. Does not print secrets.
 * Usage: node scripts/apply-migration-file.mjs <path>
 * Set ISSM_SQL_PROJECT_REF and ISSM_SQL_PROJECT_CONFIRMATION to the same ref.
 * Production also requires CONFIRM_PRODUCTION_MIGRATION equal to that ref
 * and the filename listed in scripts/production-migration-allowlist.txt.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { resolveSqlTarget } from "./lib/sql-writer-guard.mjs";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const QA_ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const PRODUCTION_REF = "ulfpefapjpglqrqbmgxp";

function parseEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
  }
  return map;
}

function isProductionLinkedEnv(map) {
  return [
    map.NEXT_PUBLIC_SUPABASE_URL,
    map.SUPABASE_URL,
    map.DATABASE_URL,
    map.SUPABASE_DB_URL,
    map.ISSM_QA_DATABASE_URL,
  ].some((value) => String(value ?? "").toLowerCase().includes(PRODUCTION_REF));
}

function loadEnv(targetRef) {
  if (targetRef !== PRODUCTION_REF) {
    if (process.env.ISSM_SKIP_QA_ENV_FILE !== "1" && existsSync(QA_ENV_FILE)) {
      const qaMap = parseEnvFile(QA_ENV_FILE);
      if (isProductionLinkedEnv(qaMap)) {
        throw new Error("refused: QA env file references production project");
      }
      return qaMap;
    }
    const localMap = parseEnvFile(ENV_FILE);
    if (isProductionLinkedEnv(localMap)) {
      return {};
    }
    return localMap;
  }
  return parseEnvFile(ENV_FILE);
}

function redact(text) {
  return String(text ?? "")
    .replace(/sbp_[A-Za-z0-9]+/g, "[REDACTED]")
    .replace(/sb_secret_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/sb_publishable_[A-Za-z0-9_]+/g, "[REDACTED]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[REDACTED]");
}

const fileArg = process.argv[2];
if (!fileArg) {
  console.error("Usage: node scripts/apply-migration-file.mjs <sql-path>");
  process.exit(1);
}

const abs = path.resolve(ROOT, fileArg);
if (!existsSync(abs)) {
  console.error("File not found");
  process.exit(1);
}

let PROJECT_REF;
try {
  const decision = resolveSqlTarget(process.env, {
    mode: "apply-one",
    migrationNames: [path.basename(abs)],
    root: ROOT,
  });
  PROJECT_REF = decision.projectRef;
} catch (error) {
  console.error(error instanceof Error ? error.message : "refused");
  process.exit(1);
}

const env = loadEnv(PROJECT_REF);
for (const [k, v] of Object.entries(env)) {
  if (process.env[k] === undefined) process.env[k] = v;
}

const pat = process.env.SUPABASE_ACCESS_TOKEN;
if (!pat) {
  console.error("SUPABASE_ACCESS_TOKEN missing");
  process.exit(1);
}

const query = readFileSync(abs, "utf8");
const name = path.basename(abs, ".sql").slice(0, 120);

console.log(`Applying migration name=${name} bytes=${query.length}`);

const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT_REF}/database/migrations`, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${pat}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ name, query }),
});

const text = await res.text();
if (!res.ok) {
  console.error(`FAIL status=${res.status}`);
  console.error(redact(text).slice(0, 1200));
  process.exit(1);
}
console.log("PASS migration applied");
