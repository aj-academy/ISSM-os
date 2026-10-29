/**
 * Ensure multi-subject faculty mappings on MBA demo structure.
 * Usage: node scripts/academics-final-closure-faculty-map.mjs --apply
 */
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const APPLY = process.argv.includes("--apply");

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

const { data: actor } = await admin.from("users").select("id").eq("status", "ACTIVE").limit(1).maybeSingle();
const { data: mba } = await admin.from("programmes").select("id").eq("code", "MBA").eq("status", "ACTIVE").single();
const { data: batch } = await admin.from("batches").select("id").eq("code", "MBA-2026-28").eq("status", "ACTIVE").single();
const { data: sem3 } = await admin
  .from("semesters")
  .select("id")
  .eq("programme_id", mba.id)
  .eq("sequence_no", 3)
  .eq("status", "ACTIVE")
  .single();
const { data: sem1 } = await admin
  .from("semesters")
  .select("id")
  .eq("programme_id", mba.id)
  .eq("sequence_no", 1)
  .eq("status", "ACTIVE")
  .single();
const { data: sec3 } = await admin.from("sections").select("id").eq("code", "MBA-S3-A").eq("status", "ACTIVE").single();
const { data: sec1 } = await admin.from("sections").select("id").eq("code", "MBA-S1-A").eq("status", "ACTIVE").single();

const { data: faculty, error: fErr } = await admin
  .from("faculty_profiles")
  .select("id, full_name, official_email, employee_id, status")
  .eq("status", "ACTIVE")
  .order("full_name");
if (fErr) throw new Error(fErr.message);
console.log("faculty", faculty);

let primary =
  (faculty ?? []).find((f) => String(f.official_email || "").includes("academics-faculty")) ??
  (faculty ?? [])[0];
let secondary = (faculty ?? []).find((f) => f.id !== primary?.id) ?? null;

if (!primary) {
  console.log("NO_ACTIVE_FACULTY");
  process.exit(1);
}

const { data: subjects } = await admin
  .from("subjects")
  .select("id, code")
  .eq("programme_id", mba.id)
  .eq("status", "ACTIVE")
  .in("code", ["MBA-MKT-301", "MBA-MKT-302", "MBA-FIN-301", "MBA-HR-301", "MBA-OPS-301", "MBA-GEN-101"]);

let created = 0;
for (const subject of subjects ?? []) {
  const isGen = subject.code === "MBA-GEN-101";
  const facultyId = isGen && secondary ? secondary.id : primary.id;
  const sectionId = isGen ? sec1.id : sec3.id;
  const semesterId = isGen ? sem1.id : sem3.id;
  const { data: existing } = await admin
    .from("faculty_assignments")
    .select("id")
    .eq("faculty_profile_id", facultyId)
    .eq("subject_id", subject.id)
    .eq("section_id", sectionId)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (existing) continue;
  if (!APPLY) {
    console.log("would_create", { faculty: facultyId, subject: subject.code });
    continue;
  }
  const { error } = await admin.from("faculty_assignments").insert({
    institution_id: (await admin.from("institutions").select("id").limit(1).single()).data.id,
    faculty_profile_id: facultyId,
    programme_id: mba.id,
    batch_id: batch.id,
    semester_id: semesterId,
    section_id: sectionId,
    subject_id: subject.id,
    status: "ACTIVE",
    effective_from: "2026-06-01",
    created_by: actor.id,
  });
  if (error) throw new Error(`${subject.code}: ${error.message}`);
  created += 1;
}

const { data: active } = await admin
  .from("faculty_assignments")
  .select("id, faculty_profile_id, subject_id, status")
  .eq("status", "ACTIVE");
console.log(JSON.stringify({ created, activeCount: active?.length ?? 0, primary: primary.official_email, secondary: secondary?.official_email ?? null }, null, 2));
