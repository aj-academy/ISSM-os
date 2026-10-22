/**
 * Seed MBA/PGPM client demo baseline and archive proven dummy programmes safely.
 *
 * - Creates MBA + PGPM structure when missing
 * - Moves Academics/Placement UI students onto MBA Sem 3
 * - Closes proven disposable TEST enrolments / ends TEST assignments
 * - Archives proven dummy masters (child → parent)
 * - Never deletes rows; never touches uncertain shared data without migration
 *
 * Usage:
 *   node scripts/academics-final-closure-seed-demo.mjs
 *   node scripts/academics-final-closure-seed-demo.mjs --apply
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { assertProductionIdentityWriterRefused } from "./lib/refuse-production-migration-writer.mjs";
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

function isProvenDummy(code, name) {
  const c = String(code ?? "").trim();
  const n = String(name ?? "").trim();
  if (/^(MBA|PGPM)$/i.test(c)) return false;
  if (/^TEST[_-]/i.test(c) || /^DEVTEST/i.test(c) || /^AAA$/i.test(c) || /^DUMMY/i.test(c) || /^UAT[_-]/i.test(c)) {
    return true;
  }
  if (/^TEST[_-]/i.test(n) || /^DEVTEST/i.test(n) || /^AAA$/i.test(n) || /^DUMMY/i.test(n)) return true;
  if (/devtest/i.test(n) && !/^(MBA|PGPM)$/i.test(c)) return true;
  return false;
}

function isUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    String(value ?? ""),
  );
}

async function upsertMaster(admin, table, match, row) {
  for (const value of Object.values(match)) {
    if (value != null && typeof value === "string" && value.startsWith("dry:")) {
      if (!APPLY) return `dry:${table}`;
    }
  }
  let q = admin.from(table).select("id").limit(1);
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
  const { data: existing, error } = await q.maybeSingle();
  if (error) throw new Error(`${table} lookup: ${error.message}`);
  if (existing?.id) return existing.id;
  if (!APPLY) return `dry:${table}`;
  const { data, error: insErr } = await admin.from(table).insert(row).select("id").single();
  if (insErr) throw new Error(`${table} insert: ${insErr.message}`);
  return data.id;
}

async function main() {
  const env = loadEnv();
  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_DB_URL].filter(
      (value) => typeof value === "string" && value.trim() !== "",
    ),
  });
  if (String(env.NEXT_PUBLIC_SUPABASE_URL || "").includes("ulfpefapjpglqrqbmgxp")) {
    assertProductionIdentityWriterRefused("ulfpefapjpglqrqbmgxp");
  }
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: inst } = await admin.from("institutions").select("id").limit(1).maybeSingle();
  if (!inst?.id) throw new Error("No institution");
  const institutionId = inst.id;

  const { data: actorRow } = await admin.from("users").select("id").eq("status", "ACTIVE").limit(1).maybeSingle();
  const actorId = actorRow?.id;
  if (!actorId) throw new Error("No actor user");

  const actions = [];
  const counts = {
    created: { programmes: 0, years: 0, batches: 0, semesters: 0, sections: 0, subjects: 0, specializations: 0, students: 0, enrolments: 0, assignments: 0 },
    closedEnrolments: 0,
    endedAssignments: 0,
    archived: { programmes: 0, batches: 0, semesters: 0, sections: 0, subjects: 0, specializations: 0, years: 0 },
  };

  const stamp = {
    institution_id: institutionId,
    created_by: actorId,
    updated_by: actorId,
    status: "ACTIVE",
  };

  // ---- Client programmes + structure ----
  const mbaId = await upsertMaster(admin, "programmes", { code: "MBA", institution_id: institutionId }, {
    ...stamp,
    code: "MBA",
    name: "Master of Business Administration",
    description: "ISSM MBA programme",
  });
  if (String(mbaId).startsWith("dry:") || APPLY) counts.created.programmes += String(mbaId).startsWith("dry:") ? 0 : 1;
  // recount properly
  const { data: mbaBefore } = await admin.from("programmes").select("id").eq("code", "MBA").maybeSingle();
  if (!mbaBefore && APPLY) counts.created.programmes += 1;

  const pgpmId = await upsertMaster(admin, "programmes", { code: "PGPM", institution_id: institutionId }, {
    ...stamp,
    code: "PGPM",
    name: "Post Graduate Programme in Management",
    description: "ISSM PGPM programme",
  });

  const yearId = await upsertMaster(admin, "academic_years", { code: "AY-2026-27", institution_id: institutionId }, {
    ...stamp,
    code: "AY-2026-27",
    name: "Academic Year 2026–27",
    starts_on: "2026-06-01",
    ends_on: "2027-05-31",
  });

  const resolvedMba = APPLY
    ? (await admin.from("programmes").select("id").eq("code", "MBA").single()).data.id
    : mbaId;
  const resolvedPgpm = APPLY
    ? (await admin.from("programmes").select("id").eq("code", "PGPM").single()).data.id
    : pgpmId;
  const resolvedYear = APPLY
    ? (await admin.from("academic_years").select("id").eq("code", "AY-2026-27").single()).data.id
    : yearId;

  const mbaBatchId = await upsertMaster(
    admin,
    "batches",
    { code: "MBA-2026-28", institution_id: institutionId },
    {
      ...stamp,
      programme_id: resolvedMba,
      academic_year_id: resolvedYear,
      code: "MBA-2026-28",
      name: "MBA 2026–28",
    },
  );

  const mbaSem1Id = await upsertMaster(
    admin,
    "semesters",
    { programme_id: resolvedMba, sequence_no: 1 },
    { ...stamp, programme_id: resolvedMba, name: "Semester 1", sequence_no: 1 },
  );
  const mbaSem3Id = await upsertMaster(
    admin,
    "semesters",
    { programme_id: resolvedMba, sequence_no: 3 },
    { ...stamp, programme_id: resolvedMba, name: "Semester 3", sequence_no: 3 },
  );

  const _pgpmSem1Id = await upsertMaster(
    admin,
    "semesters",
    { programme_id: resolvedPgpm, sequence_no: 1 },
    { ...stamp, programme_id: resolvedPgpm, name: "Semester 1", sequence_no: 1 },
  );
  void _pgpmSem1Id;

  const resolvedMbaBatch = APPLY
    ? (await admin.from("batches").select("id").eq("code", "MBA-2026-28").single()).data.id
    : mbaBatchId;
  const resolvedMbaSem1 = APPLY
    ? (await admin.from("semesters").select("id").eq("programme_id", resolvedMba).eq("sequence_no", 1).single()).data.id
    : mbaSem1Id;
  const resolvedMbaSem3 = APPLY
    ? (await admin.from("semesters").select("id").eq("programme_id", resolvedMba).eq("sequence_no", 3).single()).data.id
    : mbaSem3Id;

  const mbaSec1Id = await upsertMaster(
    admin,
    "sections",
    { batch_id: resolvedMbaBatch, semester_id: resolvedMbaSem1, code: "MBA-S1-A" },
    {
      ...stamp,
      batch_id: resolvedMbaBatch,
      semester_id: resolvedMbaSem1,
      code: "MBA-S1-A",
      name: "Section A",
    },
  );
  const mbaSec3Id = await upsertMaster(
    admin,
    "sections",
    { batch_id: resolvedMbaBatch, semester_id: resolvedMbaSem3, code: "MBA-S3-A" },
    {
      ...stamp,
      batch_id: resolvedMbaBatch,
      semester_id: resolvedMbaSem3,
      code: "MBA-S3-A",
      name: "Section A",
    },
  );

  const marketingSpecId = await upsertMaster(
    admin,
    "specializations",
    { programme_id: resolvedMba, code: "MBA-MKT" },
    {
      ...stamp,
      programme_id: resolvedMba,
      code: "MBA-MKT",
      name: "Marketing",
    },
  );

  const subjectDefs = [
    { code: "MBA-MKT-301", name: "Strategic Marketing", semester_id: resolvedMbaSem3 },
    { code: "MBA-MKT-302", name: "Consumer Behaviour", semester_id: resolvedMbaSem3 },
    { code: "MBA-FIN-301", name: "Corporate Finance", semester_id: resolvedMbaSem3 },
    { code: "MBA-HR-301", name: "People Management", semester_id: resolvedMbaSem3 },
    { code: "MBA-OPS-301", name: "Operations Strategy", semester_id: resolvedMbaSem3 },
    { code: "MBA-GEN-101", name: "Principles of Management", semester_id: resolvedMbaSem1 },
  ];
  const subjectIds = [];
  for (const def of subjectDefs) {
    const id = await upsertMaster(
      admin,
      "subjects",
      { programme_id: resolvedMba, code: def.code },
      {
        ...stamp,
        programme_id: resolvedMba,
        semester_id: def.semester_id,
        code: def.code,
        name: def.name,
      },
    );
    subjectIds.push({ ...def, id });
  }

  actions.push({ step: "structure", mbaId: resolvedMba, pgpmId: resolvedPgpm, yearId: resolvedYear });

  // ---- Demo students ----
  const demoStudents = [
    {
      register_number: "DEMO-MBA-001",
      full_name: "Ananya Sharma",
      official_email: "demo.mba.001@issm.test",
      mobile: "9000000001",
      semester: 3,
    },
    {
      register_number: "DEMO-MBA-002",
      full_name: "Rohan Mehta",
      official_email: "demo.mba.002@issm.test",
      mobile: "9000000002",
      semester: 3,
    },
    {
      register_number: "DEMO-MBA-003",
      full_name: "Priya Nair",
      official_email: "demo.mba.003@issm.test",
      mobile: "9000000003",
      semester: 1,
    },
  ];

  const resolvedSec1 = APPLY
    ? (await admin.from("sections").select("id").eq("code", "MBA-S1-A").single()).data.id
    : mbaSec1Id;
  const resolvedSec3 = APPLY
    ? (await admin.from("sections").select("id").eq("code", "MBA-S3-A").single()).data.id
    : mbaSec3Id;
  const resolvedSpec = APPLY
    ? (await admin.from("specializations").select("id").eq("code", "MBA-MKT").single()).data.id
    : marketingSpecId;

  async function ensureEnrolment(studentProfileId, semester) {
    const programme_id = resolvedMba;
    const batch_id = resolvedMbaBatch;
    const semester_id = semester === 1 ? resolvedMbaSem1 : resolvedMbaSem3;
    const section_id = semester === 1 ? resolvedSec1 : resolvedSec3;
    const specialization_id = semester >= 3 ? resolvedSpec : null;

    const { data: current } = await admin
      .from("student_academic_enrolments")
      .select("id, programme_id, batch_id, semester_id, section_id, specialization_id, status")
      .eq("student_profile_id", studentProfileId)
      .eq("status", "ACTIVE")
      .maybeSingle();

    if (
      current &&
      current.programme_id === programme_id &&
      current.section_id === section_id &&
      (semester < 3 || current.specialization_id === specialization_id)
    ) {
      return { id: current.id, created: false };
    }

    if (!APPLY) return { id: "dry-enrol", created: true };

    if (current) {
      const { error } = await admin
        .from("student_academic_enrolments")
        .update({
          status: "CLOSED",
          effective_to: new Date().toISOString().slice(0, 10),
        })
        .eq("id", current.id);
      if (error) throw new Error(`close enrolment: ${error.message}`);
      counts.closedEnrolments += 1;
    }

    const { data: created, error: e2 } = await admin
      .from("student_academic_enrolments")
      .insert({
        institution_id: institutionId,
        student_profile_id: studentProfileId,
        programme_id,
        batch_id,
        semester_id,
        section_id,
        specialization_id,
        status: "ACTIVE",
        effective_from: "2026-06-01",
      })
      .select("id")
      .single();
    if (e2) throw new Error(`create enrolment: ${e2.message}`);
    counts.created.enrolments += 1;
    return { id: created.id, created: true };
  }

  async function ensureDemoStudent(demo) {
    const existingByReg = (
      await admin.from("student_profiles").select("id").eq("register_number", demo.register_number).maybeSingle()
    ).data?.id;
    if (existingByReg) return existingByReg;
    const existingByEmail = (
      await admin.from("student_profiles").select("id").eq("official_email", demo.official_email).maybeSingle()
    ).data?.id;
    if (existingByEmail) return existingByEmail;

    if (!APPLY) {
      actions.push({ createStudent: demo.register_number });
      return `dry:${demo.register_number}`;
    }

    const password = `Demo-${demo.register_number}-2026!`;
    const created = await admin.auth.admin.createUser({
      email: demo.official_email,
      password,
      email_confirm: true,
      user_metadata: { full_name: demo.full_name },
    });
    if (created.error && !/already|exists/i.test(created.error.message)) {
      throw new Error(`auth create ${demo.official_email}: ${created.error.message}`);
    }
    const authUserId =
      created.data?.user?.id ||
      (
        await admin.auth.admin.listUsers({ page: 1, perPage: 200 })
      ).data?.users?.find((u) => String(u.email || "").toLowerCase() === demo.official_email.toLowerCase())?.id;
    if (!authUserId) throw new Error(`auth user missing for ${demo.official_email}`);

    // Ensure public.users row (id aligned with auth.users).
    const { data: pubUser } = await admin.from("users").select("id").eq("id", authUserId).maybeSingle();
    if (!pubUser) {
      const { error: userErr } = await admin.from("users").insert({
        id: authUserId,
        full_name: demo.full_name,
        status: "ACTIVE",
      });
      if (userErr) throw new Error(`public.users insert: ${userErr.message}`);
    }

    const { data: role } = await admin.from("roles").select("id").eq("code", "STUDENT").maybeSingle();
    if (role?.id) {
      await admin.from("user_roles").upsert(
        { user_id: authUserId, role_id: role.id, status: "ACTIVE", assigned_by: actorId },
        { onConflict: "user_id,role_id" },
      );
    }

    const { data: profile, error } = await admin
      .from("student_profiles")
      .insert({
        institution_id: institutionId,
        user_id: authUserId,
        register_number: demo.register_number,
        full_name: demo.full_name,
        official_email: demo.official_email,
        mobile: demo.mobile,
        status: "ACTIVE",
        created_by: actorId,
        updated_by: actorId,
      })
      .select("id")
      .single();
    if (error) throw new Error(`student insert ${demo.register_number}: ${error.message}`);
    counts.created.students += 1;
    return profile.id;
  }

  for (const demo of demoStudents) {
    const studentId = await ensureDemoStudent(demo);
    if (APPLY && isUuid(studentId)) await ensureEnrolment(studentId, demo.semester);
    else actions.push({ enrol: demo.register_number, semester: demo.semester });
  }

  // Remount UI identities onto MBA when present
  for (const email of ["academics-student-ui@issm.test", "placements-student-ui@issm.test"]) {
    const { data: profile } = await admin
      .from("student_profiles")
      .select("id, full_name, official_email")
      .eq("official_email", email)
      .maybeSingle();
    if (!profile) {
      actions.push({ remountSkipped: email, reason: "profile missing" });
      continue;
    }
    if (APPLY) {
      await ensureEnrolment(profile.id, 3);
      actions.push({ remounted: email, to: "MBA Sem 3 Marketing" });
    } else {
      actions.push({ wouldRemount: email, to: "MBA Sem 3 Marketing" });
    }
  }

  // Faculty multi-subject mapping
  const { data: facultyList } = await admin
    .from("faculty_profiles")
    .select("id, full_name, official_email, employee_id, status")
    .eq("status", "ACTIVE")
    .order("full_name");
  actions.push({ facultyActive: facultyList ?? [] });

  let primaryFaculty =
    (facultyList ?? []).find((f) => String(f.official_email || "").includes("academics-faculty")) ??
    (facultyList ?? [])[0];
  let secondaryFaculty =
    (facultyList ?? []).find((f) => f.id !== primaryFaculty?.id) ?? null;

  if (APPLY && primaryFaculty) {
    const resolvedSubjects = (
      await admin.from("subjects").select("id, code").eq("programme_id", resolvedMba).in(
        "code",
        subjectDefs.filter((s) => s.code.startsWith("MBA-MKT") || s.code.startsWith("MBA-FIN") || s.code.startsWith("MBA-HR") || s.code.startsWith("MBA-OPS")).map((s) => s.code),
      )
    ).data ?? [];

    for (const subject of resolvedSubjects) {
      const { data: existing } = await admin
        .from("faculty_assignments")
        .select("id")
        .eq("faculty_profile_id", primaryFaculty.id)
        .eq("subject_id", subject.id)
        .eq("section_id", resolvedSec3)
        .eq("status", "ACTIVE")
        .maybeSingle();
      if (existing) continue;
      const { error } = await admin.from("faculty_assignments").insert({
        institution_id: institutionId,
        faculty_profile_id: primaryFaculty.id,
        programme_id: resolvedMba,
        batch_id: resolvedMbaBatch,
        semester_id: resolvedMbaSem3,
        section_id: resolvedSec3,
        subject_id: subject.id,
        status: "ACTIVE",
        effective_from: "2026-06-01",
        created_by: actorId,
      });
      if (error) throw new Error(`assignment ${subject.code}: ${error.message}`);
      counts.created.assignments += 1;
    }

    if (secondaryFaculty) {
      const gen = (await admin.from("subjects").select("id").eq("code", "MBA-GEN-101").maybeSingle()).data;
      if (gen) {
        const { data: existing } = await admin
          .from("faculty_assignments")
          .select("id")
          .eq("faculty_profile_id", secondaryFaculty.id)
          .eq("subject_id", gen.id)
          .eq("section_id", resolvedSec1)
          .eq("status", "ACTIVE")
          .maybeSingle();
        if (!existing) {
          const { error } = await admin.from("faculty_assignments").insert({
            institution_id: institutionId,
            faculty_profile_id: secondaryFaculty.id,
            programme_id: resolvedMba,
            batch_id: resolvedMbaBatch,
            semester_id: resolvedMbaSem1,
            section_id: resolvedSec1,
            subject_id: gen.id,
            status: "ACTIVE",
            effective_from: "2026-06-01",
            created_by: actorId,
          });
          if (error) throw new Error(`secondary assignment: ${error.message}`);
          counts.created.assignments += 1;
        }
      }
    }
  }

  // ---- Close remaining proven dummy TEST enrolments (non-migrated) and end TEST assignments ----
  const { data: allProgrammes } = await admin.from("programmes").select("id, code, name, status");
  const dummyProgrammes = (allProgrammes ?? []).filter((p) => isProvenDummy(p.code, p.name));

  for (const prog of dummyProgrammes) {
    const { data: subjects } = await admin
      .from("subjects")
      .select("id")
      .eq("programme_id", prog.id)
      .eq("status", "ACTIVE");
    if (APPLY && (subjects ?? []).length) {
      const { data: assigns } = await admin
        .from("faculty_assignments")
        .select("id")
        .in(
          "subject_id",
          subjects.map((s) => s.id),
        )
        .eq("status", "ACTIVE");
      if ((assigns ?? []).length) {
        const { error } = await admin
          .from("faculty_assignments")
          .update({
            status: "ENDED",
            effective_to: new Date().toISOString().slice(0, 10),
            ended_by: actorId,
          })
          .in(
            "id",
            assigns.map((a) => a.id),
          );
        if (error) throw new Error(`end assignments: ${error.message}`);
        counts.endedAssignments += assigns.length;
      }
    }

    const { data: batches } = await admin.from("batches").select("id").eq("programme_id", prog.id);
    const batchIds = (batches ?? []).map((b) => b.id);
    if (batchIds.length) {
      const { data: sections } = await admin.from("sections").select("id").in("batch_id", batchIds).eq("status", "ACTIVE");
      if (APPLY && (sections ?? []).length) {
        const { data: enrols } = await admin
          .from("student_academic_enrolments")
          .select("id, student_profile_id")
          .in(
            "section_id",
            sections.map((s) => s.id),
          )
          .eq("status", "ACTIVE");
        // After remount, only leftover enrolments should remain on TEST sections.
        if ((enrols ?? []).length) {
          const { error } = await admin
            .from("student_academic_enrolments")
            .update({
              status: "CLOSED",
              effective_to: new Date().toISOString().slice(0, 10),
              closed_by: actorId,
            })
            .in(
              "id",
              enrols.map((e) => e.id),
            );
          if (error) throw new Error(`close leftover enrolments: ${error.message}`);
          counts.closedEnrolments += enrols.length;
        }
      }
    }
  }

  // Archive proven dummy masters child → parent
  async function archiveActive(table, ids) {
    if (!APPLY || !ids.length) return 0;
    const { error } = await admin
      .from(table)
      .update({ status: "ARCHIVED", updated_by: actorId, updated_at: new Date().toISOString() })
      .in("id", ids)
      .eq("status", "ACTIVE");
    if (error) throw new Error(`archive ${table}: ${error.message}`);
    return ids.length;
  }

  for (const prog of dummyProgrammes) {
    if (prog.status === "ARCHIVED") continue;
    const { data: subjects } = await admin.from("subjects").select("id").eq("programme_id", prog.id).eq("status", "ACTIVE");
    const { data: specs } = await admin.from("specializations").select("id").eq("programme_id", prog.id).eq("status", "ACTIVE");
    const { data: batches } = await admin.from("batches").select("id").eq("programme_id", prog.id).eq("status", "ACTIVE");
    const { data: semesters } = await admin.from("semesters").select("id").eq("programme_id", prog.id).eq("status", "ACTIVE");
    const batchIds = (batches ?? []).map((b) => b.id);
    const semesterIds = (semesters ?? []).map((s) => s.id);
    let sectionIds = [];
    if (batchIds.length || semesterIds.length) {
      let q = admin.from("sections").select("id").eq("status", "ACTIVE");
      const orParts = [];
      if (batchIds.length) orParts.push(`batch_id.in.(${batchIds.join(",")})`);
      if (semesterIds.length) orParts.push(`semester_id.in.(${semesterIds.join(",")})`);
      const { data: sections, error } = await q.or(orParts.join(","));
      if (error) throw new Error(error.message);
      sectionIds = (sections ?? []).map((s) => s.id);
    }

    // Final shared guard
    if (APPLY && sectionIds.length) {
      const { count } = await admin
        .from("student_academic_enrolments")
        .select("id", { count: "exact", head: true })
        .in("section_id", sectionIds)
        .eq("status", "ACTIVE");
      if ((count ?? 0) > 0) {
        actions.push({ archiveBlocked: prog.code, reason: `still has ${count} ACTIVE enrolments` });
        continue;
      }
    }

    counts.archived.subjects += await archiveActive(
      "subjects",
      (subjects ?? []).map((s) => s.id),
    );
    counts.archived.specializations += await archiveActive(
      "specializations",
      (specs ?? []).map((s) => s.id),
    );
    counts.archived.sections += await archiveActive("sections", sectionIds);
    counts.archived.batches += await archiveActive(
      "batches",
      (batches ?? []).map((b) => b.id),
    );
    counts.archived.semesters += await archiveActive(
      "semesters",
      (semesters ?? []).map((s) => s.id),
    );
    counts.archived.programmes += await archiveActive("programmes", [prog.id]);
    actions.push({ archivedProgramme: prog.code });
  }

  // Archive TEST academic year if no ACTIVE batches remain on it
  const { data: testYear } = await admin.from("academic_years").select("id, code, status").eq("code", "TEST_YEAR_2026").maybeSingle();
  if (testYear && testYear.status === "ACTIVE") {
    const { count } = await admin
      .from("batches")
      .select("id", { count: "exact", head: true })
      .eq("academic_year_id", testYear.id)
      .eq("status", "ACTIVE");
    if ((count ?? 0) === 0) {
      counts.archived.years += await archiveActive("academic_years", [testYear.id]);
    }
  }

  const { data: finalProgrammes } = await admin.from("programmes").select("id, code, name, status").order("code");
  const activeClientVisible = (finalProgrammes ?? []).filter(
    (p) => p.status === "ACTIVE" && !/^(MBA|PGPM)$/i.test(p.code),
  );

  const report = {
    timestamp: new Date().toISOString(),
    mode: APPLY ? "APPLY" : "DRY_RUN",
    counts,
    actions,
    programmes: finalProgrammes,
    activeNonClientProgrammes: activeClientVisible,
    uncertainRemoved: 0,
    realRemoved: 0,
  };

  const outDir = path.resolve("tmp/academics-uat");
  mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `closure-seed-${APPLY ? "apply" : "preview"}-${Date.now()}.json`);
  writeFileSync(outFile, JSON.stringify(report, null, 2));
  console.log(
    JSON.stringify(
      {
        mode: report.mode,
        counts,
        activeNonClient: activeClientVisible.map((p) => ({ code: p.code, name: p.name, status: p.status })),
        outFile,
      },
      null,
      2,
    ),
  );
}

main().catch((e) => {
  console.error(String(e?.message || e));
  process.exit(1);
});
