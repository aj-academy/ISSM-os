import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { PRODUCTION_PROJECT_REF, QA_PROJECT_REF } from "../lib/production-identity-guard.mjs";

function load(file) {
  const map = {};
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    map[line.slice(0, i).trim()] = line.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const ROOT = process.cwd();
const qa = load(path.join(ROOT, ".env.qa.local"));
const ids = load(path.join(ROOT, ".env.identities.local"));
const url = String(qa.NEXT_PUBLIC_SUPABASE_URL || "").trim();
const secret = String(qa.SUPABASE_SECRET_KEY || "").trim();
const anon = String(qa.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || "").trim();
if (!url.includes(QA_PROJECT_REF) || url.includes(PRODUCTION_PROJECT_REF)) throw new Error("not QA");

const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
const { data: sign } = await pub.auth.signInWithPassword({
  email: String(ids.DEV_ADMISSIONS_ADMIN_EMAIL || "admissions-admin-ui@issm.test").toLowerCase(),
  password: ids.DEV_ADMISSIONS_ADMIN_PASSWORD,
});
const user = createClient(url, anon, {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { headers: { Authorization: `Bearer ${sign.session.access_token}` } },
});

const { data: visible } = await user
  .from("admission_leads")
  .select("*")
  .eq("id", "69d7a416-e1c5-45c0-8b87-8bf43060593a")
  .maybeSingle();

const { data: demo } = await admin
  .from("admission_leads")
  .select("*")
  .eq("id", "2e8c2549-1925-407d-ac01-3e0c0538646a")
  .maybeSingle();

function summarize(row) {
  if (!row) return null;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (v === null || v === undefined || v === "") continue;
    if (typeof v === "string" && v.length > 80) out[k] = v.slice(0, 80) + "…";
    else out[k] = v;
  }
  return out;
}

const visibleKeys = new Set(Object.keys(visible || {}));
const demoKeys = new Set(Object.keys(demo || {}));
const diffs = [];
for (const key of new Set([...visibleKeys, ...demoKeys])) {
  const a = visible?.[key] ?? null;
  const b = demo?.[key] ?? null;
  const aNorm = a === null || a === "" ? null : a;
  const bNorm = b === null || b === "" ? null : b;
  if (JSON.stringify(aNorm) !== JSON.stringify(bNorm)) {
    diffs.push({
      key,
      visible: aNorm,
      demo: typeof bNorm === "string" && bNorm.length > 60 ? bNorm.slice(0, 60) + "…" : bNorm,
    });
  }
}

await pub.auth.signOut().catch(() => {});
console.log(JSON.stringify({ visible: summarize(visible), demo: summarize(demo), diffs }, null, 2));
