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

const { data: programmes } = await admin.from("programmes").select("code,name,status").order("code");
console.log("programmes", programmes);

const { data: faculty } = await admin.from("faculty_profiles").select("id,full_name,official_email,status,employee_code");
console.log("faculty", faculty);

const { data: assigns } = await admin
  .from("faculty_assignments")
  .select("id,status,faculty_profile_id,subject_id,section_id")
  .eq("status", "ACTIVE");
console.log("active_assignments", assigns);

const { data: subjects } = await admin.from("subjects").select("id,code,name,status").eq("status", "ACTIVE");
console.log("active_subjects", subjects);

const { data: enrols } = await admin
  .from("student_academic_enrolments")
  .select("id,status,student_profile_id,programme_id,semester_id,section_id,specialization_id")
  .eq("status", "ACTIVE");
const studentIds = [...new Set((enrols ?? []).map((e) => e.student_profile_id))];
const { data: students } = studentIds.length
  ? await admin.from("student_profiles").select("id,full_name,register_number,official_email,status").in("id", studentIds)
  : { data: [] };
console.log(
  "active_enrolments",
  (enrols ?? []).map((e) => {
    const s = (students ?? []).find((x) => x.id === e.student_profile_id);
    return {
      student: s?.full_name,
      reg: s?.register_number,
      email: s?.official_email,
      specialization: e.specialization_id ? "yes" : "no",
    };
  }),
);

const mba = (programmes ?? []).find((p) => p.code === "MBA" && p.status === "ACTIVE");
const pgpm = (programmes ?? []).find((p) => p.code === "PGPM" && p.status === "ACTIVE");
const otherActive = (programmes ?? []).filter((p) => p.status === "ACTIVE" && !["MBA", "PGPM"].includes(p.code));
console.log("VALID", { mba: Boolean(mba), pgpm: Boolean(pgpm), otherActive: otherActive.length });
