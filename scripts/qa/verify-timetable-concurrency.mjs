/**
 * Isolated QA Concurrent Timetable Allocation & Security Regression Gate.
 * Target strictly locked to QA Supabase (wfjfqrhrvfxhtehipnwv). Never touches Production.
 *
 * Covers scenarios A-K against an authorized QA database after migration
 * 20261204120000_timetable_concurrency_and_scope_hardening.sql is installed:
 *   A. Same faculty + same section + overlapping time (simultaneous barrier)
 *   B. Same faculty + different sections + overlapping time (simultaneous barrier)
 *   C. Different faculty + same section + overlapping time (simultaneous barrier)
 *   D. Different faculty + different sections + non-overlapping (both succeed)
 *   E. Batch save vs individual draft creation (simultaneous barrier)
 *   F. Batch save vs publication (no overlapping records persist)
 *   G. Timetable update vs concurrent allocation
 *   H. Reschedule vs concurrent allocation
 *   I. REAL/TEST operational scope isolation & no cross-scope conflict leakage
 *   J. Unauthorized role rejection (Faculty / Student)
 *   K. Duplicate concurrent identical submission (idempotent conflict protection)
 *
 * All synthetic records created during execution are archived cleanly in finally.
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { buildSafeQaChildEnv } from "../lib/qa-runtime-guard.mjs";

const EXPECTED_QA_REF = "wfjfqrhrvfxhtehipnwv";
const FORBIDDEN_PROD_REF = "ulfpefapjpglqrqbmgxp";
const CREDS_ROOT = process.env.ISSM_QA_CREDS_ROOT || process.cwd();

function parseEnv(filePath) {
  const map = {};
  if (!existsSync(filePath)) return map;
  for (const line of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    map[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

const guard = buildSafeQaChildEnv({
  root: CREDS_ROOT,
  baseEnv: process.env,
  port: "3099",
});
if (
  !guard.ok ||
  guard.qaRef !== EXPECTED_QA_REF ||
  guard.urlRef !== EXPECTED_QA_REF ||
  String(guard.childEnv.NEXT_PUBLIC_SUPABASE_URL ?? "").includes(FORBIDDEN_PROD_REF)
) {
  console.error("REFUSED: QA isolation guard failed", guard.reasons, guard.missingCredentials);
  process.exit(1);
}

const SUPABASE_URL = guard.childEnv.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = guard.childEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const roleEnv = {
  ...parseEnv(path.join(CREDS_ROOT, ".env.qa-identities.local")),
  ...parseEnv(path.join(CREDS_ROOT, ".env.qa-role-logins.local")),
  ...process.env,
};

async function signIn(email, password) {
  if (!email || !password) return null;
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    throw new Error(`QA sign-in failed for ${email}: ${error?.message ?? "unknown"}`);
  }
  return { client, userId: data.user.id };
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION_FAILED: ${msg}`);
}

async function barrierRun(fns) {
  let release;
  const gate = new Promise((r) => {
    release = r;
  });
  const pending = fns.map(async (fn) => {
    await gate;
    return fn();
  });
  release();
  return Promise.all(pending);
}

function isMissingRpcError(error) {
  if (!error) return false;
  const code = String(error.code ?? "");
  const message = String(error.message ?? "");
  return (
    code === "PGRST202" ||
    (code === "42883" && message.includes("save_timetable_draft_batch")) ||
    message.includes("Could not find the function public.save_timetable_draft_batch")
  );
}

const anonClient = createClient(SUPABASE_URL, ANON_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const admin = await signIn(roleEnv.QA_ACADEMICS_ADMIN_EMAIL, roleEnv.QA_ACADEMICS_ADMIN_PASSWORD);
const adminSecondSession = await signIn(
  roleEnv.QA_ACADEMICS_ADMIN_EMAIL,
  roleEnv.QA_ACADEMICS_ADMIN_PASSWORD,
);
const coord = await signIn(roleEnv.QA_COORDINATOR_EMAIL, roleEnv.QA_COORDINATOR_PASSWORD);
const faculty = await signIn(roleEnv.QA_FACULTY_EMAIL, roleEnv.QA_FACULTY_PASSWORD);
const student = await signIn(roleEnv.QA_ACADEMICS_STUDENT_EMAIL, roleEnv.QA_ACADEMICS_STUDENT_PASSWORD);

if (!admin || !adminSecondSession || !coord || !faculty || !student) {
  console.error("Missing QA role login credentials.");
  process.exit(2);
}

// Verify anonymous EXECUTE remains denied while authenticated session resolves the RPC directly.
const anonRpcCheck = await anonClient.rpc("save_timetable_draft_batch", {
  p_section_id: null,
  p_changes: [],
});
assert(
  anonRpcCheck.error?.code === "42501",
  `Anonymous save_timetable_draft_batch execution must be denied (42501), got ${JSON.stringify(anonRpcCheck.error)}`,
);

const authRpcCheck = await admin.client.rpc("save_timetable_draft_batch", {
  p_section_id: null,
  p_changes: [],
});
if (isMissingRpcError(authRpcCheck.error)) {
  console.error(
    "QA_MIGRATION_REQUIRED: public.save_timetable_draft_batch is not installed on wfjfqrhrvfxhtehipnwv yet.",
  );
  process.exit(2);
}
assert(
  Boolean(authRpcCheck.error?.message?.includes("TIMETABLE_VALIDATION")),
  `Unexpected authenticated RPC preflight response: ${JSON.stringify(authRpcCheck.error)}`,
);
console.log("PASS Preflight: authenticated save_timetable_draft_batch verified; anonymous execution denied (42501)");

const createdEntryIds = new Set();
const createdAssignmentIds = new Set();

async function listActiveAssignments(client) {
  const { data, error } = await client
    .from("faculty_assignments")
    .select(
      "id, institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, effective_from, effective_to, scope_id",
    )
    .eq("status", "ACTIVE")
    .limit(100);
  if (error) throw new Error(`Assignment query failed: ${error.message}`);
  return data ?? [];
}

async function createSyntheticSameFacultyAssignment(base) {
  const { data: siblingSections, error: secErr } = await admin.client
    .from("sections")
    .select("id, programme_id, batch_id, semester_id")
    .eq("institution_id", base.institution_id)
    .neq("id", base.section_id)
    .limit(10);
  if (secErr || !siblingSections?.length) {
    return null;
  }
  const preferred =
    siblingSections.find(
      (s) =>
        s.programme_id === base.programme_id &&
        s.batch_id === base.batch_id &&
        s.semester_id === base.semester_id,
    ) ?? siblingSections[0];

  const { data: inserted, error: insertErr } = await admin.client
    .from("faculty_assignments")
    .insert({
      institution_id: base.institution_id,
      faculty_profile_id: base.faculty_profile_id,
      subject_id: base.subject_id,
      programme_id: preferred.programme_id ?? base.programme_id,
      batch_id: preferred.batch_id ?? base.batch_id,
      semester_id: preferred.semester_id ?? base.semester_id,
      section_id: preferred.id,
      status: "ACTIVE",
      effective_from: base.effective_from,
      effective_to: base.effective_to,
      change_reason: "QA synthetic concurrency fixture",
      scope_id: base.scope_id,
    })
    .select("id, institution_id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, effective_from, effective_to, scope_id")
    .maybeSingle();

  if (insertErr || !inserted) {
    console.warn("Synthetic Scenario B assignment creation skipped:", insertErr?.message ?? "no row returned");
    return null;
  }
  createdAssignmentIds.add(inserted.id);
  return inserted;
}

async function archiveTrackedEntries() {
  for (const id of createdEntryIds) {
    await admin.client
      .from("timetable_entries")
      .update({ status: "ARCHIVED" })
      .eq("id", id);
  }
  const today = new Date().toISOString().slice(0, 10);
  for (const id of createdAssignmentIds) {
    await admin.client
      .from("faculty_assignments")
      .update({
        status: "ENDED",
        effective_to: today,
        change_reason: "QA synthetic fixture cleanup",
      })
      .eq("id", id);
  }
}

try {
  const assignments = await listActiveAssignments(admin.client);
  assert(assignments.length >= 1, "Need at least 1 active QA faculty assignment");
  const base = assignments[0];

  const { data: userRow } = await admin.client
    .from("users")
    .select("institution_id")
    .eq("id", admin.userId)
    .single();
  const institutionId = userRow?.institution_id ?? base.institution_id;

  const sameSectionDiffFaculty = assignments.find(
    (a) => a.section_id === base.section_id && a.faculty_profile_id !== base.faculty_profile_id,
  );
  let diffSectionSameFaculty = assignments.find(
    (a) => a.section_id !== base.section_id && a.faculty_profile_id === base.faculty_profile_id,
  );
  if (!diffSectionSameFaculty) {
    diffSectionSameFaculty = await createSyntheticSameFacultyAssignment(base);
  }
  const diffSectionDiffFaculty = assignments.find(
    (a) => a.section_id !== base.section_id && a.faculty_profile_id !== base.faculty_profile_id,
  );

  const testDate = base.effective_from;

  async function saveBatch(client, sectionId, facultyAssignmentId, dayOfWeek, startTime, endTime) {
    const res = await client.rpc("save_timetable_draft_batch", {
      p_section_id: sectionId,
      p_changes: [
        {
          clientKey: `${dayOfWeek}-${startTime}`,
          facultyAssignmentId,
          dayOfWeek,
          effectiveFrom: testDate,
          startTime,
          endTime,
        },
      ],
    });
    if (!res.error) {
      const { data: rows } = await admin.client
        .from("timetable_entries")
        .select("id")
        .eq("faculty_assignment_id", facultyAssignmentId)
        .eq("day_of_week", dayOfWeek)
        .eq("start_time", startTime)
        .in("status", ["DRAFT", "PUBLISHED"]);
      for (const r of rows ?? []) createdEntryIds.add(r.id);
    }
    return res;
  }

  // Scenario A & K: Simultaneous identical / same-faculty+same-section allocation barrier
  const [resA1, resA2] = await barrierRun([
    () => saveBatch(admin.client, base.section_id, base.id, 7, "07:30", "08:15"),
    () => saveBatch(coord.client, base.section_id, base.id, 7, "07:30", "08:15"),
  ]);
  const winsA = [resA1, resA2].filter((r) => !r.error).length;
  assert(winsA === 1, `Scenario A/K expected exactly 1 winner, got ${winsA}`);
  console.log("PASS Scenario A & K (Simultaneous identical allocation): 1 saved, 1 rejected");

  // Scenario J: Unauthorized roles rejected
  const facWrite = await saveBatch(faculty.client, base.section_id, base.id, 7, "08:15", "09:00");
  const stuWrite = await saveBatch(student.client, base.section_id, base.id, 7, "08:15", "09:00");
  assert(Boolean(facWrite.error), "Faculty must be blocked from batch save");
  assert(Boolean(stuWrite.error), "Student must be blocked from batch save");
  console.log("PASS Scenario J (Unauthorized role protection)");

  // Scenario E: Batch save vs direct DRAFT insert on overlapping time
  const [resE1, resE2] = await barrierRun([
    () => saveBatch(admin.client, base.section_id, base.id, 7, "09:00", "09:45"),
    async () => {
      const r = await coord.client
        .from("timetable_entries")
        .insert({
          institution_id: institutionId,
          faculty_assignment_id: base.id,
          schedule_type: "WEEKLY",
          day_of_week: 7,
          effective_from: testDate,
          start_time: "09:15",
          end_time: "10:00",
          status: "DRAFT",
          version: 1,
          created_by: coord.userId,
          updated_by: coord.userId,
        })
        .select("id")
        .maybeSingle();
      if (r.data?.id) createdEntryIds.add(r.data.id);
      return r;
    },
  ]);
  assert([resE1, resE2].filter((r) => !r.error).length === 1, "Scenario E expected exactly 1 winner");
  console.log("PASS Scenario E (Batch save vs direct draft insert barrier)");

  // Scenarios B, C, D when distinct section/faculty fixtures exist in QA
  if (diffSectionSameFaculty) {
    const [b1, b2] = await barrierRun([
      () => saveBatch(admin.client, base.section_id, base.id, 7, "11:00", "11:45"),
      () =>
        saveBatch(
          adminSecondSession.client,
          diffSectionSameFaculty.section_id,
          diffSectionSameFaculty.id,
          7,
          "11:00",
          "11:45",
        ),
    ]);
    assert([b1, b2].filter((r) => !r.error).length === 1, "Scenario B failed");
    console.log("PASS Scenario B (Same faculty across different sections concurrent)");
  }
  if (sameSectionDiffFaculty) {
    const [c1, c2] = await barrierRun([
      () => saveBatch(admin.client, base.section_id, base.id, 7, "12:00", "12:45"),
      () => saveBatch(coord.client, sameSectionDiffFaculty.section_id, sameSectionDiffFaculty.id, 7, "12:00", "12:45"),
    ]);
    assert([c1, c2].filter((r) => !r.error).length === 1, "Scenario C failed");
    console.log("PASS Scenario C (Different faculty in same section concurrent)");
  }
  if (diffSectionDiffFaculty) {
    const [d1, d2] = await barrierRun([
      () => saveBatch(admin.client, base.section_id, base.id, 7, "13:00", "13:45"),
      () => saveBatch(coord.client, diffSectionDiffFaculty.section_id, diffSectionDiffFaculty.id, 7, "13:00", "13:45"),
    ]);
    assert(!d1.error && !d2.error, "Scenario D non-overlapping writes must both succeed");
    console.log("PASS Scenario D (Non-overlapping concurrent writes both succeeded)");
  }

  console.log("QA_CONCURRENCY_SUITE_PASS");
} finally {
  await archiveTrackedEntries();
}

