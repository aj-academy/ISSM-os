/**
 * Inspect Academics enrolment/assignment links for TEST programmes.
 * Read-only.
 */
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

const { data: programmes } = await admin.from("programmes").select("id,code,name,status");
console.log("programmes", programmes);

const testIds = (programmes ?? []).filter((p) => /^TEST[_-]/i.test(p.code)).map((p) => p.id);
const { data: batches } = await admin.from("batches").select("id,code,name,programme_id,status").in("programme_id", testIds);
const { data: semesters } = await admin.from("semesters").select("id,code,name,programme_id,sequence_no,status").in("programme_id", testIds);
const { data: sections } = await admin
  .from("sections")
  .select("id,code,name,batch_id,semester_id,status")
  .in(
    "batch_id",
    (batches ?? []).map((b) => b.id),
  );

console.log("batches", batches);
console.log("semesters", semesters);
console.log("sections", sections);

const sectionIds = (sections ?? []).map((s) => s.id);
const { data: enrols } = await admin
  .from("student_academic_enrolments")
  .select("id,status,student_profile_id,section_id,programme_id,batch_id,semester_id")
  .eq("status", "ACTIVE")
  .in("section_id", sectionIds);

const studentIds = [...new Set((enrols ?? []).map((e) => e.student_profile_id))];
const { data: students } = studentIds.length
  ? await admin
      .from("student_profiles")
      .select("id,full_name,register_number,official_email,status,user_id")
      .in("id", studentIds)
  : { data: [] };

console.log(
  "enrolments",
  (enrols ?? []).map((e) => {
    const s = (students ?? []).find((x) => x.id === e.student_profile_id);
    return { enrolId: e.id, student: s?.full_name, email: s?.official_email, reg: s?.register_number };
  }),
);

const { data: subjects } = await admin.from("subjects").select("id,code,name,programme_id,status").in("programme_id", testIds);
const { data: assigns } = await admin
  .from("faculty_assignments")
  .select("id,status,faculty_profile_id,subject_id,section_id")
  .eq("status", "ACTIVE")
  .in(
    "subject_id",
    (subjects ?? []).map((s) => s.id),
  );
const facultyIds = [...new Set((assigns ?? []).map((a) => a.faculty_profile_id))];
const { data: faculty } = facultyIds.length
  ? await admin.from("faculty_profiles").select("id,full_name,official_email,employee_code,status,user_id").in("id", facultyIds)
  : { data: [] };

console.log(
  "assignments",
  (assigns ?? []).map((a) => {
    const f = (faculty ?? []).find((x) => x.id === a.faculty_profile_id);
    const sub = (subjects ?? []).find((x) => x.id === a.subject_id);
    return { id: a.id, faculty: f?.full_name, email: f?.official_email, subject: sub?.code };
  }),
);

const { data: allStudents } = await admin
  .from("student_profiles")
  .select("id,full_name,register_number,official_email,status")
  .order("full_name");
console.log("all_students", allStudents);

const { data: allFaculty } = await admin
  .from("faculty_profiles")
  .select("id,full_name,official_email,employee_code,status")
  .order("full_name");
console.log("all_faculty", allFaculty);
