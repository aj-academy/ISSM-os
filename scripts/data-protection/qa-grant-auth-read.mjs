/**
 * Isolated QA only — grant authenticated SELECT needed for app session load.
 * Complements qa-align-users-for-gsa-login.mjs RLS policies.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const ENV_FILE = path.join(ROOT, ".env.storage-qa.local");
const QA_REF = "wfjfqrhrvfxhtehipnwv";
const PROD_REF = "ulfpefapjpglqrqbmgxp";

const env = {};
for (const line of fs.readFileSync(ENV_FILE, "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
if (env.ISSM_QA_PROJECT_REF !== QA_REF) throw new Error("QA project ref mismatch");
if (String(env.ISSM_QA_DATABASE_URL).includes(PROD_REF)) throw new Error("production refused");

const client = new pg.Client({
  connectionString: env.ISSM_QA_DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});
await client.connect();
try {
  const id = await client.query("select current_user as u");
  if (String(id.rows[0].u).includes(PROD_REF)) throw new Error("production DB user");
  await client.query(`grant select on table public.users to authenticated`);
  await client.query(`grant select on table public.roles to authenticated`);
  await client.query(`grant select on table public.user_roles to authenticated`);
  console.log("AUTHENTICATED_SELECT_GRANTED=true");
} finally {
  await client.end();
}
