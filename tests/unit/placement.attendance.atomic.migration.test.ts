import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read("supabase/migrations/20260916150000_placement_drive_attendance.sql");
const operatorMigration = read("supabase/migrations/20260918120000_pdemo_placement_operator_rls.sql");
const moduleAdminMigration = read("supabase/migrations/20260917180000_phase08f_global_super_admin.sql");
const service = read("src/server/services/placement/attendance.ts");

const markStart = migration.indexOf("create or replace function public.mark_placement_drive_attendance");
const markFn = migration.slice(markStart);

describe("placement drive attendance atomic migration", () => {
  it("defines mark_placement_drive_attendance with management target inputs only", () => {
    expect(migration).toContain("create or replace function public.mark_placement_drive_attendance");
    expect(migration).toContain("p_drive_id uuid");
    expect(migration).toContain("p_student_id uuid");
    expect(migration).toContain("p_status text");
    expect(migration).toContain("p_reason text default null");
    expect(migration).toContain("p_remarks text default null");
    expect(markFn).not.toContain("p_institution_id");
    expect(markFn).not.toContain("p_actor_user_id");
    expect(markFn).not.toContain("p_marked_by_user_id");
    expect(markFn).not.toContain("p_registration_id");
  });

  it("derives actor and institution from the session and authorizes the placement operator", () => {
    expect(markFn).toContain("public.is_super_admin()");
    expect(moduleAdminMigration).toContain(
      "replace(src, 'public.is_super_admin()', 'public.is_placements_admin()')",
    );
    expect(operatorMigration).toContain("'mark_placement_drive_attendance'");
    expect(operatorMigration).toContain("public.is_placement_operator()");
    expect(operatorMigration).toContain("r.code = 'PLACEMENT_COORDINATOR'");
    expect(moduleAdminMigration).toContain("public.is_global_super_admin()");
    expect(markFn).toContain("auth.uid()");
    expect(markFn).toContain("current_app_user_institution_id()");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_FORBIDDEN");
    expect(markFn).toContain("marked_by_user_id = auth.uid()");
  });

  it("requires REGISTERED registration and Drive IN_PROGRESS", () => {
    expect(markFn).toContain("v_drive.status <> 'IN_PROGRESS'");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_DRIVE_NOT_IN_PROGRESS");
    expect(markFn).toContain("v_registration.status <> 'REGISTERED'");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_STUDENT_NOT_REGISTERED");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_REGISTRATION_NOT_FOUND");
    expect(markFn).not.toContain("from public.subject_attendance");
    expect(markFn).not.toContain("student_academic_enrolments");
  });

  it("locks drive/registration/attendance and protects concurrent duplicates", () => {
    expect(markFn).toContain("for update");
    expect(markFn).toContain("unique_violation");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_ALREADY_MARKED");
    expect(migration).toContain("placement_drive_attendance_drive_student_uidx");
  });

  it("audits initial mark and corrections atomically with before/after", () => {
    expect(markFn).toContain("insert into public.placement_drive_attendance");
    expect(markFn).toContain("placement_attendance_write_required_audit");
    expect(markFn.indexOf("insert into public.placement_drive_attendance")).toBeLessThan(
      markFn.indexOf("PLACEMENT_DRIVE_ATTENDANCE_MARKED"),
    );
    expect(markFn).toContain("PLACEMENT_DRIVE_ATTENDANCE_MARKED");
    expect(markFn).toContain("PLACEMENT_DRIVE_ATTENDANCE_CORRECTED");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_CORRECTION_REASON_REQUIRED");
    expect(markFn).toContain("v_before");
  });

  it("wires the service to the RPC without direct table writes", () => {
    expect(service).toContain('rpc("mark_placement_drive_attendance"');
    expect(service).toContain("requirePlacementOperator");
    expect(service).not.toContain("createServiceRoleClient");
    expect(service).not.toMatch(/\.insert\(/);
    expect(service).not.toMatch(/\.update\(/);
    expect(service).not.toMatch(/\.delete\(/);
  });
});
