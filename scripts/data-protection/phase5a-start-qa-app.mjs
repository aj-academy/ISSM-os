/**
 * Starts Next.js against isolated QA Supabase for Phase 5A browser QA.
 * Loads ONLY .env.storage-qa.local. Refuses production. Never prints secrets.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";
const PORT = process.env.PHASE5A_QA_PORT || "3015";

if (!fs.existsSync(ENV_FILE)) {
  console.error("missing .env.storage-qa.local");
  process.exit(1);
}

const fileEnv = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  fileEnv[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}

if (fileEnv.ISSM_QA_PROJECT_REF !== QA_REF) {
  console.error("QA project ref mismatch");
  process.exit(1);
}
if (String(fileEnv.ISSM_QA_DATABASE_URL || "").includes(PROD_REF)) {
  console.error("production database refused");
  process.exit(1);
}
if (String(fileEnv.NEXT_PUBLIC_SUPABASE_URL || "").includes(PROD_REF)) {
  console.error("production URL refused");
  process.exit(1);
}

const anon =
  fileEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  fileEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  "";
const secret = fileEnv.SUPABASE_SECRET_KEY || fileEnv.SUPABASE_SERVICE_ROLE_KEY || "";

if (!anon || !secret || !fileEnv.NEXT_PUBLIC_SUPABASE_URL) {
  console.error("QA supabase URL/keys incomplete");
  process.exit(1);
}

const env = {
  ...process.env,
  NEXT_PUBLIC_SUPABASE_URL: fileEnv.NEXT_PUBLIC_SUPABASE_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: anon,
  NEXT_PUBLIC_APP_URL: `http://127.0.0.1:${PORT}`,
  SUPABASE_SECRET_KEY: secret,
  ISSM_RETENTION_GOVERNANCE_ENABLED: "true",
  // Keep Gate B app flag from QA file but do not force ON if absent.
  ISSM_DOCUMENT_RECOVERY_ENABLED: fileEnv.ISSM_DOCUMENT_RECOVERY_ENABLED || "false",
  PORT,
};

console.log("PHASE5A_QA_APP_START");
console.log("QA_REF=" + QA_REF);
console.log("PORT=" + PORT);
console.log("RETENTION_FLAG=true");
console.log("PROD_REFUSED=true");

// Avoid --turbopack: git-worktree junctioned node_modules can panic Turbopack.
const child = spawn(
  process.execPath,
  ["--use-system-ca", "./node_modules/next/dist/bin/next", "dev", "-p", PORT, "-H", "127.0.0.1"],
  {
    cwd: ROOT,
    env,
    stdio: "inherit",
    shell: false,
  },
);

child.on("exit", (code) => process.exit(code ?? 1));
