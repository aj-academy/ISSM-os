import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const file = "20261013170000_student_campus_transfer_completion_and_placement_history.sql";
const startFile = "20261013160000_student_campus_transfers.sql";

function read(name: string) {
  return readFileSync(path.join(migrationsDir, name), "utf8");
}

function bodyOf(sql: string, signature: string) {
  const start = sql.indexOf(signature);
  const end = sql.indexOf("$$;", start);
  return sql.slice(start, end);
}

const sql = read(file);
const complete = bodyOf(sql, "function public.complete_student_campus_transfer(");
const fetchFn = bodyOf(sql, "function public.fetch_placement_students_from_academics(");
const reconcile = bodyOf(sql, "function public.reconcile_placement_campus_snapshots(");

describe("student campus transfer completion contract", () => {
  it("keeps a unique later migration and does not edit applied campus migrations", () => {
    const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
    const versions = names.map((name) => name.split("_")[0]);
    expect(new Set(versions).size).toBe(versions.length);
    expect(names.filter((name) => name.startsWith("2026101317"))).toEqual([file]);
    expect(file > startFile).toBe(true);
    const phase3 = names.filter((name) => name.startsWith("2026101316") || name.startsWith("2026101317"));
    expect(phase3).toHaveLength(2);
  });

  it("completes from the locked transfer without accepting identity or campus arguments", () => {
    expect(complete).toContain("p_transfer_id uuid");
    expect(complete).toContain("p_batch_id uuid");
    expect(complete).toContain("p_semester_id uuid");
    expect(complete).toContain("p_section_id uuid");
    expect(complete).toContain("p_house_id uuid");
    expect(complete).not.toContain("p_student_profile_id");
    expect(complete).not.toContain("p_campus_id");
    expect(complete).not.toContain("p_to_campus_id");
    expect(complete).not.toContain("p_mentor");
    expect(complete).not.toContain("p_class_teacher");
    expect(complete).toContain("if not public.is_academic_admin() then");
    expect(complete).toContain("raise exception 'FORBIDDEN'");
    expect(complete).toContain("assert_current_app_user_campus_access(v_transfer.to_campus_id)");
    expect(complete).not.toContain("is_admissions_module_admin()");
    expect(complete).not.toContain("is_placements_admin()");
    expect(complete).toContain("for update");
    expect(complete).toMatch(/from public\.student_profiles profile[\s\S]*for update/);
    expect(complete).toContain("if v_transfer.status = 'COMPLETED' then");
    expect(complete).toContain("return v_transfer");
  });

  it("allocates one active enrolment and house and does not move campus again", () => {
    expect(complete).toContain("insert into public.student_academic_enrolments");
    expect(complete).toContain("insert into public.student_house_assignments");
    expect(complete).toContain("status = 'COMPLETED'");
    expect(complete).toContain("'STUDENT_CAMPUS_TRANSFER_COMPLETED'");
    expect(complete).toContain("raise exception 'SECTION_CAMPUS_MISMATCH'");
    expect(complete).toContain("raise exception 'HOUSE_CAMPUS_MISMATCH'");
    expect(complete).toContain("raise exception 'BATCH_CAMPUS_MISMATCH'");
    expect(complete).toContain("raise exception 'PROGRAMME_INCOMPATIBLE'");
    expect(complete).toContain("raise exception 'ENROLMENT_ALREADY_ACTIVE'");
    expect(complete).toContain("raise exception 'HOUSE_ALREADY_ACTIVE'");
    expect(complete).toContain("v_programme := v_batch.programme_id");
    expect(complete).not.toContain("current_campus_id =");
    expect(complete).not.toContain("issm.campus_transfer");
    expect(complete).not.toMatch(/delete from public\.student_academic_enrolments/i);
    expect(complete).not.toMatch(/delete from public\.student_house_assignments/i);
    expect(complete).not.toContain("section_class_teacher_assignments");
    expect(complete).not.toContain("academic_house_mentor_assignments");
    expect(complete).not.toContain("admission_confirmations");
    expect(complete).not.toContain("academic_attendance");
    expect(complete).toContain("v_transfer.effective_on");
    expect(complete).toContain("v_transfer.effective_on::timestamptz");
    expect(complete).not.toMatch(/now\(\),\s*null,\s*'ACTIVE'/);
  });

  it("snapshots registration and offer campus and derives the other ten tables", () => {
    expect(sql).toContain("alter table public.placement_registrations");
    expect(sql).toContain("alter table public.placement_offers");
    expect(sql).toContain("campus_id uuid references public.campuses");
    expect(sql).toContain("campus_code is null or length(btrim(campus_code)) > 0");
    expect(sql).not.toContain("campus_code in ('ALU', 'MUST')");
    expect(sql).toContain("PLACEMENT_CAMPUS_SNAPSHOT_IMMUTABLE");
    expect(sql).not.toContain("alter table public.placement_drive_attendance");
    expect(sql).not.toContain("alter table public.placement_eligibility_snapshots");
    expect(sql).not.toContain("alter table public.placement_assessment_participants");
    expect(sql).not.toContain("alter table public.placement_assessment_results");
    expect(sql).not.toContain("alter table public.placement_selection_candidates");
    expect(sql).not.toContain("alter table public.placement_selection_decisions");
    expect(sql).not.toContain("alter table public.placement_interview_appointments");
    expect(sql).not.toContain("alter table public.placement_final_selections");
    expect(sql).not.toContain("alter table public.placement_final_selection_results");
    expect(sql).not.toContain("alter table public.placement_joinings");
    expect(sql).toContain("placement_participation_campus_code");
    expect(sql).toContain("placement_joining_historical_campus_code");
    const registrationStamp = sql.indexOf("update public.placement_registrations registration");
    const offerStamp = sql.indexOf("update public.placement_offers offer");
    const triggerAt = sql.indexOf("create trigger placement_registrations_snapshot_campus");
    expect(registrationStamp).toBeGreaterThan(-1);
    expect(offerStamp).toBeGreaterThan(registrationStamp);
    expect(triggerAt).toBeGreaterThan(offerStamp);
    expect(sql).toContain("institution.short_name = 'ISSM'");
    expect(sql).toContain("campus.code = 'ALU'");
    const stamp = sql.slice(registrationStamp, sql.indexOf("function public.placement_snapshot_campus_from_student("));
    expect(stamp).not.toContain("awarding_university");
    expect(stamp).not.toContain("current_campus_id");
    expect(sql).not.toMatch(/\bmin\s*\(/);
  });

  it("fetches new qualifications from the student current campus and reconciles read-only", () => {
    expect(fetchFn).toContain("profile.current_campus_id");
    expect(fetchFn).not.toContain("short_name");
    expect(fetchFn).toContain("'campus_source', 'student_current_campus'");
    expect(fetchFn).toContain("on conflict (institution_id, student_id) do nothing");
    expect(reconcile).toContain("is_global_super_admin()");
    expect(reconcile).toContain("current_app_user_institution_id()");
    expect(reconcile).toContain("registration.institution_id = v_inst");
    expect(reconcile).toContain("offer.institution_id = v_inst");
    expect(reconcile).toContain("raise exception 'FORBIDDEN'");
    expect(reconcile).not.toMatch(/\bupdate\b/i);
    expect(reconcile).not.toMatch(/\binsert\b/i);
    expect(sql).toContain("student_campus_transfers_select_target_completed");
    expect(sql).toContain("status = 'COMPLETED'");
    expect(sql).not.toContain("campus_id is null and");
  });
});
