/**
 * Apply a single SQL migration file to the development Supabase project.
 * Does not print secrets. Usage: node scripts/apply-migration-file.mjs <path>
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { assertProductionMigrationWriterRefused } from "./lib/refuse-production-migration-writer.mjs";

const ROOT = process.cwd();
const ENV_FILE = path.join(ROOT, ".env.local");
const PROJECT_REF = "ulfpefapjpglqrqbmgxp";

function loadEnv() {
  const map = {};
  if (!existsSync(ENV_FILE)) return map;
  for (const line of readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).replace(/^['"]|['"]$/g, "");
  }
  return map;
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

const env = loadEnv();
for (const [k, v] of Object.entries(env)) {
  if (process.env[k] === undefined) process.env[k] = v;
}

const pat = process.env.SUPABASE_ACCESS_TOKEN;
if (!pat) {
  console.error("SUPABASE_ACCESS_TOKEN missing");
  process.exit(1);
}

const query = readFileSync(abs, "utf8");
const name = path.basename(abs, ".sql").replace(/^\d+_/, "").slice(0, 80);

assertProductionMigrationWriterRefused(PROJECT_REF);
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
