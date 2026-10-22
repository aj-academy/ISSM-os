/**
 * Seeds demo MBA/PGPM students for client review.
 * Writes tmp/academics-client-review/demo-students-manifest.json (local only).
 *
 *   node --env-file=.env.local scripts/seed-academics-client-review-demo.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { assertProductionIdentityWriterRefused } from "./lib/refuse-production-migration-writer.mjs";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) return;
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

loadEnvFile(path.resolve(".env.local"));
loadEnvFile(path.resolve(".env.identities.local"));

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assertIsolatedDevDatabaseWrite({
  verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
  targets: [url, process.env.SUPABASE_DB_URL].filter(
    (value) => typeof value === "string" && value.trim() !== "",
  ),
});
if (String(url || "").includes("ulfpefapjpglqrqbmgxp")) {
  assertProductionIdentityWriterRefused("ulfpefapjpglqrqbmgxp");
}
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

const DEMO = [
  { register: "CR-MBA-S1-01", name: "Ananya Krishnan", email: "ananya.krishnan.demo@issm.example", programme: "MBA", semester: 1 },
  { register: "CR-MBA-S1-02", name: "Rahul Menon", email: "rahul.menon.demo@issm.example", programme: "MBA", semester: 1 },
  { register: "CR-MBA-S1-03", name: "Sneha Nair", email: "sneha.nair.demo@issm.example", programme: "MBA", semester: 1 },
  { register: "CR-MBA-S1-04", name: "Vikram Iyer", email: "vikram.iyer.demo@issm.example", programme: "MBA", semester: 1 },
  { register: "CR-MBA-S3-01", name: "Meera Joseph", email: "meera.joseph.demo@issm.example", programme: "MBA", semester: 3 },
  { register: "CR-MBA-S3-02", name: "Arjun Pillai", email: "arjun.pillai.demo@issm.example", programme: "MBA", semester: 3 },
  { register: "CR-MBA-S3-03", name: "Divya Thomas", email: "divya.thomas.demo@issm.example", programme: "MBA", semester: 3 },
  { register: "CR-PGPM-S1-01", name: "Karthik Ramesh", email: "karthik.ramesh.demo@issm.example", programme: "PGPM", semester: 1 },
  { register: "CR-PGPM-S1-02", name: "Lakshmi Devi", email: "lakshmi.devi.demo@issm.example", programme: "PGPM", semester: 1 },
  { register: "CR-PGPM-S1-03", name: "Nikhil George", email: "nikhil.george.demo@issm.example", programme: "PGPM", semester: 1 },
  { register: "CR-PGPM-S3-01", name: "Priya Sebastian", email: "priya.sebastian.demo@issm.example", programme: "PGPM", semester: 3 },
  { register: "CR-PGPM-S3-02", name: "Sanjay Varma", email: "sanjay.varma.demo@issm.example", programme: "PGPM", semester: 3 },
];

const { data: institutions } = await supabase.from("institutions").select("id").limit(1);
const institutionId = institutions?.[0]?.id;
if (!institutionId) {
  console.error("No institution found");
  process.exit(1);
}

const created = [];
for (const row of DEMO) {
  const { data: existing } = await supabase
    .from("student_profiles")
    .select("id, register_number")
    .eq("institution_id", institutionId)
    .eq("register_number", row.register)
    .maybeSingle();
  if (existing) {
    created.push({ ...row, id: existing.id, reused: true });
    continue;
  }

  const { data: authUser, error: authError } = await supabase.auth.admin.createUser({
    email: row.email,
    email_confirm: true,
    user_metadata: { full_name: row.name },
  });
  if (authError) {
    console.warn("Auth create skipped/failed", row.register, authError.message);
    continue;
  }

  await supabase.from("users").upsert(
    {
      id: authUser.user.id,
      institution_id: institutionId,
      email: row.email,
      full_name: row.name,
      status: "ACTIVE",
    },
    { onConflict: "id" },
  );

  const { data: profile, error: profileError } = await supabase
    .from("student_profiles")
    .insert({
      institution_id: institutionId,
      user_id: authUser.user.id,
      register_number: row.register,
      full_name: row.name,
      official_email: row.email,
      mobile: null,
      status: "ACTIVE",
    })
    .select("id")
    .single();
  if (profileError) {
    console.warn("Profile create failed", row.register, profileError.message);
    continue;
  }
  created.push({ ...row, id: profile.id, reused: false, userId: authUser.user.id });
}

const outDir = path.resolve("tmp/academics-client-review");
mkdirSync(outDir, { recursive: true });
const manifestPath = path.join(outDir, "demo-students-manifest.json");
writeFileSync(
  manifestPath,
  JSON.stringify(
    {
      createdAt: new Date().toISOString(),
      institutionId,
      count: created.length,
      students: created,
      cleanupNote: "Delete student_profiles + auth users listed here after client review.",
    },
    null,
    2,
  ),
);
console.log(`Wrote ${created.length} demo students → ${manifestPath}`);
