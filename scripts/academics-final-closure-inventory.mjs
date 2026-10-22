/**
 * Academics final-closure inventory + optional proven-dummy archive.
 *
 * Safety:
 * - Never deletes rows (archive/status only)
 * - Never touches MBA / PGPM
 * - Only archives programmes matching proven dummy code patterns
 * - Archives child masters (subjects → specializations → sections → batches → semesters → programme)
 * - Leaves uncertain / shared / regression data alone
 *
 * Usage:
 *   node scripts/academics-final-closure-inventory.mjs
 *   node scripts/academics-final-closure-inventory.mjs --apply
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  ISOLATED_DEV_PROJECT_REF,
  assertIsolatedDevDatabaseWrite,
} from "./lib/isolated-dev-write-target.mjs";

const APPLY = process.argv.includes("--apply");
const CLIENT_CODES = new Set(["MBA", "PGPM"]);
const DUMMY_PATTERNS = [/^TEST[_-]/i, /^DEVTEST/i, /^AAA$/i, /^DUMMY/i, /^UAT[_-]/i];

function loadEnv() {
  const file = path.resolve(".env.local");
  const map = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    map[line.slice(0, i).trim()] = v;
  }
  return map;
}

function classifyProgramme(code) {
  const normalized = String(code ?? "").trim();
  const upper = normalized.toUpperCase();
  if (CLIENT_CODES.has(upper)) return "A_VALID_BUSINESS";
  if (DUMMY_PATTERNS.some((p) => p.test(normalized))) return "C_PROVEN_DUMMY";
  if (/REG|UAT|SMOKE|QA/i.test(normalized)) return "B_CONTROLLED_REGRESSION";
  return "E_UNCERTAIN";
}

async function countExact(admin, table, filters = {}) {
  let q = admin.from(table).select("id", { count: "exact", head: true });
  for (const [k, v] of Object.entries(filters)) q = q.eq(k, v);
  const { count, error } = await q;
  if (error) throw new Error(`${table}: ${error.message}`);
  return count ?? 0;
}

async function listRows(admin, table, columns, filters = {}) {
  let q = admin.from(table).select(columns);
  for (const [k, v] of Object.entries(filters)) q = q.eq(k, v);
  const { data, error } = await q;
  if (error) throw new Error(`${table}: ${error.message}`);
  return data ?? [];
}

async function archiveRows(admin, table, ids, actorId) {
  if (!ids.length) return 0;
  const { error } = await admin
    .from(table)
    .update({ status: "ARCHIVED", updated_by: actorId, updated_at: new Date().toISOString() })
    .in("id", ids)
    .eq("status", "ACTIVE");
  if (error) throw new Error(`archive ${table}: ${error.message}`);
  return ids.length;
}

async function main() {
  const env = loadEnv();
  const url = env.NEXT_PUBLIC_SUPABASE_URL || "";
  const secret = env.SUPABASE_SECRET_KEY || "";
  if (!url.startsWith("https://") || !secret) {
    console.error("NOT_CONFIGURED");
    process.exit(1);
  }

  assertIsolatedDevDatabaseWrite({
    verifiedProjectRef: ISOLATED_DEV_PROJECT_REF,
    targets: [url, env.SUPABASE_DB_URL].filter((value) => typeof value === "string" && value.trim() !== ""),
  });

  const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const tables = [
    "programmes",
    "academic_years",
    "batches",
    "semesters",
    "sections",
    "subjects",
    "specializations",
    "student_profiles",
    "faculty_profiles",
    "student_academic_enrolments",
    "faculty_assignments",
    "timetable_entries",
    "academic_attendance_sessions",
    "academic_attendance_entries",
    "academic_assessments",
    "academic_assessment_marks",
    "academic_documents",
    "academic_announcements",
  ];

  const summary = {};
  for (const table of tables) {
    try {
      summary[table] = { total: await countExact(admin, table) };
      try {
        summary[table].active = await countExact(admin, table, { status: "ACTIVE" });
      } catch {
        summary[table].active = null;
      }
    } catch (error) {
      summary[table] = { error: String(error.message || error) };
    }
  }

  const programmes = await listRows(admin, "programmes", "id, code, name, status, institution_id");
  const classified = programmes.map((p) => ({
    ...p,
    classification: classifyProgramme(p.code),
  }));

  const actor =
    (
      await admin
        .from("users")
        .select("id")
        .eq("status", "ACTIVE")
        .limit(1)
        .maybeSingle()
    ).data?.id ?? null;

  const archived = {
    subjects: 0,
    specializations: 0,
    sections: 0,
    batches: 0,
    semesters: 0,
    programmes: 0,
  };
  const blocked = [];
  const preserved = [];
  const alreadyArchived = [];

  for (const prog of classified) {
    if (prog.classification !== "C_PROVEN_DUMMY") {
      preserved.push({
        code: prog.code,
        name: prog.name,
        status: prog.status,
        classification: prog.classification,
        reason:
          prog.classification === "A_VALID_BUSINESS"
            ? "Client programme preserved."
            : "Not proven disposable; left unchanged.",
      });
      continue;
    }

    if (prog.status === "ARCHIVED") {
      alreadyArchived.push({ code: prog.code, name: prog.name });
      continue;
    }

    const batches = await listRows(admin, "batches", "id, status", {
      programme_id: prog.id,
      status: "ACTIVE",
    });
    const semesters = await listRows(admin, "semesters", "id, status", {
      programme_id: prog.id,
      status: "ACTIVE",
    });
    const subjects = await listRows(admin, "subjects", "id, status", {
      programme_id: prog.id,
      status: "ACTIVE",
    });
    const specializations = await listRows(admin, "specializations", "id, status", {
      programme_id: prog.id,
      status: "ACTIVE",
    });

    const batchIds = batches.map((b) => b.id);
    const semesterIds = semesters.map((s) => s.id);
    let sections = [];
    if (batchIds.length || semesterIds.length) {
      const { data: sectionRows, error } = await admin
        .from("sections")
        .select("id, status, batch_id, semester_id")
        .eq("status", "ACTIVE")
        .or(
          [
            batchIds.length ? `batch_id.in.(${batchIds.join(",")})` : null,
            semesterIds.length ? `semester_id.in.(${semesterIds.join(",")})` : null,
          ]
            .filter(Boolean)
            .join(","),
        );
      if (error) throw new Error(`sections lookup: ${error.message}`);
      sections = sectionRows ?? [];
    }

    // Shared-data guard: if enrolments or assignments still reference these ACTIVE children, block.
    let enrolCount = 0;
    let assignCount = 0;
    if (sections.length) {
      const sectionIds = sections.map((s) => s.id);
      const { count: ec, error: e1 } = await admin
        .from("student_academic_enrolments")
        .select("id", { count: "exact", head: true })
        .in("section_id", sectionIds)
        .eq("status", "ACTIVE");
      if (e1) throw new Error(e1.message);
      enrolCount = ec ?? 0;
    }
    if (subjects.length) {
      const subjectIds = subjects.map((s) => s.id);
      const { count: ac, error: e2 } = await admin
        .from("faculty_assignments")
        .select("id", { count: "exact", head: true })
        .in("subject_id", subjectIds)
        .eq("status", "ACTIVE");
      if (e2) throw new Error(e2.message);
      assignCount = ac ?? 0;
    }

    if (enrolCount > 0 || assignCount > 0) {
      blocked.push({
        code: prog.code,
        name: prog.name,
        reason: `Blocked: ACTIVE enrolments=${enrolCount}, assignments=${assignCount} (treat as shared/uncertain).`,
      });
      continue;
    }

    if (!APPLY) {
      blocked.push({
        code: prog.code,
        name: prog.name,
        reason: `Dry-run candidate: would archive subjects=${subjects.length}, specializations=${specializations.length}, sections=${sections.length}, batches=${batches.length}, semesters=${semesters.length}, programme=1`,
      });
      continue;
    }

    if (!actor) {
      blocked.push({ code: prog.code, name: prog.name, reason: "No actor user for updated_by." });
      continue;
    }

    archived.subjects += await archiveRows(
      admin,
      "subjects",
      subjects.map((r) => r.id),
      actor,
    );
    archived.specializations += await archiveRows(
      admin,
      "specializations",
      specializations.map((r) => r.id),
      actor,
    );
    archived.sections += await archiveRows(
      admin,
      "sections",
      sections.map((r) => r.id),
      actor,
    );
    archived.batches += await archiveRows(
      admin,
      "batches",
      batches.map((r) => r.id),
      actor,
    );
    archived.semesters += await archiveRows(
      admin,
      "semesters",
      semesters.map((r) => r.id),
      actor,
    );
    archived.programmes += await archiveRows(admin, "programmes", [prog.id], actor);
  }

  const activeClientVisible = classified.filter(
    (p) => p.status === "ACTIVE" && p.classification !== "A_VALID_BUSINESS",
  );

  const report = {
    timestamp: new Date().toISOString(),
    mode: APPLY ? "APPLY" : "DRY_RUN",
    summary,
    programmes: classified,
    activeNonClientProgrammes: activeClientVisible,
    preserved,
    alreadyArchived,
    blocked,
    archived,
    uncertainRemoved: 0,
    realRemoved: 0,
  };

  const outDir = path.resolve("tmp/academics-uat");
  mkdirSync(outDir, { recursive: true });
  const outFile = path.join(
    outDir,
    `closure-inventory-${APPLY ? "apply" : "preview"}-${Date.now()}.json`,
  );
  writeFileSync(outFile, JSON.stringify(report, null, 2));

  console.log(JSON.stringify({
    mode: report.mode,
    programmeCount: classified.length,
    activeNonClient: activeClientVisible.map((p) => ({ code: p.code, status: p.status, classification: p.classification })),
    archived,
    blockedCount: blocked.length,
    alreadyArchived: alreadyArchived.length,
    outFile,
  }, null, 2));
}

main().catch((error) => {
  console.error(String(error?.message || error));
  process.exit(1);
});
