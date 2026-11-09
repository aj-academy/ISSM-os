/**
 * Read-only inventory of QA @issm.test auth users. Loads .env.storage-qa.local only.
 * Never prints tokens. Refuses production.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const QA = "wfjfqrhrvfxhtehipnwv";
const PROD = "ulfpefapjpglqrqbmgxp";
const env = {};
for (const line of fs.readFileSync(path.join(ROOT, ".env.storage-qa.local"), "utf8").split(/\r?\n/)) {
  if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
  const i = line.indexOf("=");
  env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
}
if (env.ISSM_QA_PROJECT_REF !== QA) throw new Error("QA ref mismatch");
const url = env.NEXT_PUBLIC_SUPABASE_URL || "";
const secret = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SECRET_KEY || "";
if (!url.includes(QA) || url.includes(PROD) || !secret) throw new Error("refused");

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const listed = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
if (listed.error) {
  console.error("LIST_FAILED=" + listed.error.message);
  process.exit(1);
}
const wanted = [
  "gsa-ui@issm.test",
  "admissions-admin-ui@issm.test",
  "admissions-officer-ui@issm.test",
  "admissions-manager-ui@issm.test",
  "academics-admin-ui@issm.test",
];
const users = (listed.data.users || []).filter((u) =>
  String(u.email || "").toLowerCase().endsWith("@issm.test"),
);
const byEmail = new Map(users.map((u) => [String(u.email || "").toLowerCase(), u]));
console.log("QA_ISSM_TEST_USER_COUNT=" + users.length);
for (const email of wanted) {
  const u = byEmail.get(email);
  console.log(
    `USER ${email}=${u ? "PRESENT" : "MISSING"} confirmed=${u?.email_confirmed_at ? "YES" : "NO"}`,
  );
}
const extras = users
  .map((u) => String(u.email || "").toLowerCase())
  .filter((e) => e.includes("admission") || e.includes("gsa") || e.includes("academics-admin"));
console.log("RELATED=" + JSON.stringify(extras));
