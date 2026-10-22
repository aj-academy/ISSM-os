import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

function loadEnv() {
  const map = {};
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    map[line.slice(0, i).trim()] = v;
  }
  return map;
}

const env = loadEnv();
assertIsolatedDevDatabaseWrite({
  verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
  targets: [env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_DB_URL].filter(
    (value) => typeof value === "string" && value.trim() !== "",
  ),
});
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const { data: p } = await admin.from("programmes").select("code,name,status").order("code");
console.log("programmes", p);
const { data: b } = await admin.from("batches").select("code,name,status");
console.log("batches", b);
const { data: s } = await admin.from("semesters").select("name,sequence_no,status");
console.log("semesters", s);
const { data: sec } = await admin.from("sections").select("code,name,status");
console.log("sections", sec);
const { data: sub } = await admin.from("subjects").select("code,name,status");
console.log("subjects", sub);
const { data: sp } = await admin.from("specializations").select("code,name,status");
console.log("specs", sp);
const { data: ay } = await admin.from("academic_years").select("code,name,status");
console.log("years", ay);
