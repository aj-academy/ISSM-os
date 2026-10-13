import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const ownershipFile = "20261013120000_campus_admissions_academic_scope.sql";
const housesFile = "20261013130000_academic_houses_and_assignments.sql";

function readMigration(file: string) {
  return readFileSync(path.join(migrationsDir, file), "utf8");
}

const ownership = readMigration(ownershipFile);
const houses = readMigration(housesFile);
const contract = `${ownership}\n${houses}`;

describe("campus admissions and academic scope contract", () => {
  it("uses unique migration versions after the campus foundation", () => {
    const files = readdirSync(migrationsDir).filter((file) => file.endsWith(".sql"));
    const versions = files.map((file) => file.split("_")[0]);
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions).toContain("20261013101600");
    expect(versions).toContain("20261013120000");
    expect(versions).toContain("20261013130000");
    expect(ownershipFile.startsWith("20261013120000")).toBe(true);
    expect(housesFile.startsWith("20261013130000")).toBe(true);
    for (const version of ["20261013120000", "20261013130000"]) {
      expect(version > "20261013101600").toBe(true);
      expect(version).not.toBe("20261013101600");
    }
  });

  it("adds campus and snapshot columns without awarding-university backfill", () => {
    expect(ownership).toContain("alter table public.admission_applications");
    expect(ownership).toContain("add column campus_id uuid");
    expect(ownership).toContain("alter table public.admission_confirmations");
    expect(ownership).toContain("snapshot_campus_code");
    expect(ownership).toContain("snapshot_campus_name");
    expect(ownership).toContain("alter table public.admission_offering_academic_mappings");
    expect(ownership).toContain("add column current_campus_id uuid");
    expect(ownership).toContain("alter table public.batches");
    expect(ownership).toContain("alter table public.sections");
    expect(ownership).toContain("current_campus_id = v_conf.campus_id");
    expect(ownership).not.toMatch(/update\s+public\.admission_applications\b[^;]*campus_id/i);
    expect(ownership).not.toMatch(/update\s+public\.batches\b[^;]*\bcampus_id\b/i);
    expect(ownership).not.toMatch(/update\s+public\.sections\b[^;]*\bcampus_id\b/i);
    expect(contract).not.toMatch(/campus_id\s*=\s*[^;\n]*awarding_university/i);
    expect(contract).not.toMatch(/current_campus_id\s*=\s*[^;\n]*awarding_university/i);
    expect(contract).not.toMatch(/set\s+campus_id\s*=\s*[^;\n]*awarding_university/i);
  });

  it("defines section and house uniqueness, one active assignment, and handover campus equality", () => {
    expect(ownership).toContain("sections_batch_semester_name_uidx");
    expect(ownership).not.toContain("drop index if exists public.sections_batch_semester_name_uidx");
    expect(ownership).toContain("sections_campus_batch_semester_code_uidx");
    expect(ownership).toContain("admission_offering_academic_mappings_active_campus_uidx");
    expect(ownership).toContain("and campus_id is null");
    expect(ownership).toContain("and campus_id is not null");
    expect(houses).toContain("academic_houses_campus_code_lower_uidx");
    expect(houses).toContain("Peregrine");
    expect(houses).toContain("Phoenix");
    expect(houses).toContain("Loxodont");
    expect(houses).toContain("Raptors");
    expect(houses).toContain("Pegasus");
    expect(houses).toContain("Cerberus");
    expect(houses).toContain("Leviathans");
    expect(houses).toContain("Cretanbull");
    expect(houses).toContain("T-Rex");
    expect(houses).toContain("Centaurs");
    expect(houses).toMatch(
      /student_house_assignments\s*\(\s*student_profile_id\s*\)\s*where\s+status\s*=\s*'ACTIVE'/i,
    );
    expect(houses).toMatch(
      /academic_house_mentor_assignments\s*\(\s*house_id\s*\)\s*where\s+status\s*=\s*'ACTIVE'/i,
    );
    expect(houses).toMatch(
      /section_class_teacher_assignments\s*\(\s*section_id\s*\)\s*where\s+status\s*=\s*'ACTIVE'/i,
    );
    expect(ownership).toContain("CAMPUS_REQUIRED");
    expect(ownership).toContain("v_conf.campus_id is distinct from p_campus_id");
    expect(ownership).toContain("c.campus_id = p_campus_id");
    expect(ownership).toContain("and c.campus_id is not null");
    expect(ownership).toContain("and campus_id = v_conf.campus_id");
    expect(ownership).toContain("m.campus_id = c.campus_id");
    expect(ownership).not.toContain("drop function if exists public.academics_finalize_admission_student_handover");
    expect(ownership).not.toContain("drop function if exists public.academics_list_admission_handovers");
    expect(ownership).not.toContain("drop function if exists public.academics_get_admission_handover");
    expect(houses).toContain("v_house.campus_id is distinct from p_campus_id");
    expect(contract).not.toContain("transfer_student_campus");
    expect(contract).not.toMatch(/\bmin\s*\(/i);
  });

  it("exposes the reconciliation report as a read-only count and sample", () => {
    expect(ownership).toContain("campus_admissions_academic_scope_reconciliation");
    expect(ownership).toContain("applications_without_campus");
    expect(ownership).toContain("confirmations_without_campus");
    expect(ownership).toContain("student_profiles_without_current_campus");
    expect(ownership).toContain("batches_without_campus");
    expect(ownership).toContain("sections_without_campus");
    expect(ownership).toContain("offering_mappings_campus_disagrees");
    expect(ownership).toContain("limit 1");
    const reportStart = ownership.indexOf("function public.campus_admissions_academic_scope_reconciliation");
    const report = ownership.slice(reportStart);
    expect(report).not.toMatch(/\bupdate\s+/i);
    expect(report).not.toMatch(/\binsert\s+/i);
    expect(report).not.toMatch(/\bdelete\s+/i);
  });
});
