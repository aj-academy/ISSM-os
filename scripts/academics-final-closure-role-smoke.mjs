/**
 * Academics role auth smoke (sign-in only).
 * Loads .env.local + .env.identities.local
 */
import { existsSync, readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

function loadEnvFile(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    map[line.slice(0, i).trim()] = v;
  }
  return map;
}

const env = { ...loadEnvFile(".env.local"), ...loadEnvFile(".env.identities.local") };
const url = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
assertIsolatedDevDatabaseWrite({
  verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
  targets: [url, env.SUPABASE_DB_URL].filter((value) => typeof value === "string" && value.trim() !== ""),
});
const roles = [
  ["ADMIN", env.DEV_ACADEMICS_ADMIN_EMAIL, env.DEV_ACADEMICS_ADMIN_PASSWORD],
  ["COORDINATOR", env.DEV_ACADEMICS_COORDINATOR_EMAIL, env.DEV_ACADEMICS_COORDINATOR_PASSWORD],
  ["FACULTY", env.DEV_ACADEMICS_FACULTY_EMAIL, env.DEV_ACADEMICS_FACULTY_PASSWORD],
  ["STUDENT", env.DEV_ACADEMICS_STUDENT_EMAIL, env.DEV_ACADEMICS_STUDENT_PASSWORD],
];

const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const results = [];
for (const [role, email, password] of roles) {
  if (!email || !password) {
    results.push({ role, status: "SKIP", reason: "missing identity" });
    continue;
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  results.push({
    role,
    status: error ? "FAIL" : "PASS",
    hasSession: Boolean(data?.session),
    error: error?.message?.slice(0, 120) ?? null,
  });
  await client.auth.signOut();
}
console.log(JSON.stringify({ results }, null, 2));
const failed = results.filter((r) => r.status === "FAIL");
process.exit(failed.length ? 1 : 0);
