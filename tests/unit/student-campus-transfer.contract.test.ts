import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const file = "20261013160000_student_campus_transfers.sql";

function read(name: string) {
  return readFileSync(path.join(migrationsDir, name), "utf8");
}

function bodyOf(sql: string, signature: string) {
  const start = sql.indexOf(signature);
  const end = sql.indexOf("$$;", start);
  return sql.slice(start, end);
}

const sql = read(file);
const transfer = bodyOf(
  sql,
  "function public.transfer_student_campus(",
);

describe("student campus transfer contract", () => {
  it("uses a new unique migration version", () => {
    const versions = readdirSync(migrationsDir)
      .filter((name) => name.endsWith(".sql"))
      .map((name) => name.split("_")[0]);
    expect(new Set(versions).size).toBe(versions.length);
    expect(versions).toContain("20261013160000");
    expect(versions.filter((version) => version === "20261013160000")).toHaveLength(1);
    expect("20261013160000" > "20261013130000").toBe(true);
  });

  it("stores one open transfer and does not aggregate uuids", () => {
    expect(sql).toContain("create table public.student_campus_transfers");
    expect(sql).toContain("status in ('READY_FOR_ALLOCATION', 'COMPLETED', 'CANCELLED')");
    expect(sql).toContain("student_campus_transfers_one_open_uidx");
    expect(sql).toContain("where status = 'READY_FOR_ALLOCATION'");
    expect(sql).not.toMatch(/\bmin\s*\(/);
    expect(sql).not.toContain("awarding_university");
  });

  it("allows GSA and source academics or admissions admins only", () => {
    expect(transfer).toContain(
      "if not (public.is_academic_admin() or public.is_admissions_module_admin()) then",
    );
    expect(transfer).toContain("raise exception 'FORBIDDEN'");
    expect(transfer).not.toContain("is_placements_admin()");
    expect(transfer).not.toContain("is_faculty");
    expect(transfer).not.toContain("current_student_profile_id");
    const roleAt = transfer.indexOf(
      "if not (public.is_academic_admin() or public.is_admissions_module_admin()) then",
    );
    const campusAt = transfer.indexOf("assert_current_app_user_campus_access(v_from)");
    expect(roleAt).toBeGreaterThan(-1);
    expect(campusAt).toBeGreaterThan(roleAt);
  });

  it("derives the source campus and denies the wrong campus", () => {
    expect(transfer).not.toContain("p_from_campus_id");
    expect(transfer).not.toContain("p_institution_id");
    expect(transfer).not.toContain("p_section_id");
    expect(transfer).not.toContain("p_house_id");
    expect(transfer).toContain("v_from := v_student.current_campus_id");
    expect(transfer).toContain("assert_current_app_user_campus_access(v_from)");
    expect(transfer).not.toContain("assert_current_app_user_campus_access(p_to_campus_id)");
    const foundation = read("20261013101600_campuses_access_foundation.sql");
    const access = foundation.slice(
      foundation.indexOf("function public.assert_current_app_user_campus_access"),
      foundation.indexOf("$$;", foundation.indexOf("function public.assert_current_app_user_campus_access")),
    );
    expect(access).toContain("raise exception 'CAMPUS_FORBIDDEN'");
    expect(access).toContain("if public.is_global_super_admin() then");
    expect(transfer).toContain("v_student.institution_id is distinct from v_inst");
    expect(transfer).toContain("raise exception 'STUDENT_NOT_FOUND'");
    expect(transfer).toContain("raise exception 'CAMPUS_INACTIVE'");
    expect(transfer).toContain("raise exception 'SAME_CAMPUS'");
    expect(transfer).toContain("raise exception 'TRANSFER_ALREADY_OPEN'");
    expect(transfer).toContain("raise exception 'CAMPUS_REQUIRED'");
  });

  it("closes current enrolment and house inside the same function", () => {
    expect(transfer).toContain("for update");
    expect(transfer).toContain("status = 'CLOSED'");
    expect(transfer).toContain("change_reason = 'CAMPUS_TRANSFER'");
    expect(transfer).toContain("student_house_assignments");
    expect(transfer).toContain("'READY_FOR_ALLOCATION'");
    expect(transfer).toContain("set_config('issm.campus_transfer', '1', true)");
    expect(transfer).toContain("current_campus_id = p_to_campus_id");
    expect(transfer).not.toMatch(/delete from public\.student_academic_enrolments/i);
    expect(transfer).not.toMatch(/delete from public\.student_house_assignments/i);
    expect(transfer).not.toMatch(/insert into public\.student_profiles/i);
    expect(transfer).not.toMatch(/insert into public\.users/i);
    expect(transfer).not.toContain("academic_attendance");
    expect(transfer).not.toContain("academic_assessment_marks");
    expect(transfer).not.toContain("academic_assessments");
    expect(transfer).not.toContain("admission_confirmations");
    expect(transfer).not.toContain("admission_applications");
    expect(transfer).toContain("placement_student_qualifications");
    expect(transfer).toContain("campus_id = p_to_campus_id");
    expect(transfer).not.toContain("in ('ALU', 'MUST')");
    expect(transfer).toContain("section_name = null");
    expect(transfer).toContain("house = null");
    expect(transfer).toContain("mentor_id = null");
    expect(transfer).not.toContain("tenth_percentage");
    expect(transfer).not.toContain("placement_registrations");
    expect(transfer).not.toContain("placement_offers");
    expect(transfer).not.toContain("placement_student_identities");
    expect(transfer).not.toContain("timetable");
    expect(transfer).toContain("'STUDENT_CAMPUS_TRANSFER_STARTED'");
    expect(transfer).not.toContain("STUDENT_CAMPUS_TRANSFERRED");
    const closeAt = transfer.indexOf("change_reason = 'CAMPUS_TRANSFER'");
    const campusWriteAt = transfer.indexOf("current_campus_id = p_to_campus_id");
    expect(closeAt).toBeGreaterThan(-1);
    expect(campusWriteAt).toBeGreaterThan(closeAt);
    expect(transfer).toContain("effective_to = greatest(p_effective_on, effective_from)");
    expect(transfer).toContain("effective_to = greatest(p_effective_on::timestamptz, effective_from)");
    expect(transfer).not.toContain("effective_to = greatest(now(), effective_from)");
  });

  it("shows open target transfers to academics and history to the source campus", () => {
    expect(sql).toContain("student_campus_transfers_select_gsa");
    expect(sql).toContain("student_campus_transfers_select_source_admin");
    expect(sql).toContain("student_campus_transfers_select_target_academics");
    expect(sql).toContain("operational_row_campus_visible(from_campus_id)");
    expect(sql).toContain("operational_row_campus_visible(to_campus_id)");
    expect(sql).toContain("status = 'READY_FOR_ALLOCATION'");
    expect(sql).toContain("grant select on table public.student_campus_transfers to authenticated");
    expect(sql).not.toContain("grant insert on table public.student_campus_transfers");
    expect(sql).not.toContain("grant update on table public.student_campus_transfers");
    expect(sql).toContain("raise exception 'CAMPUS_TRANSFER_REQUIRED'");
  });
});
