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
const actions = read("src/server/actions/placement.ts");
const markFn = migration.slice(
  migration.indexOf("create or replace function public.mark_placement_drive_attendance"),
);

describe("placement drive attendance security contracts", () => {
  it("denies unauthenticated and inactive callers and authorizes the placement operator", () => {
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_UNAUTHENTICATED");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_INACTIVE");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_FORBIDDEN");
    expect(markFn).toContain("public.is_super_admin()");
    expect(markFn).not.toContain("is_student()");
    expect(moduleAdminMigration).toContain("fn.sig::text like '%placement%'");
    expect(moduleAdminMigration).toContain(
      "replace(src, 'public.is_super_admin()', 'public.is_placements_admin()')",
    );
    expect(operatorMigration).toContain("'mark_placement_drive_attendance'");
    expect(operatorMigration).toContain(
      "replace(src, 'public.is_placements_admin()', 'public.is_placement_operator()')",
    );
    expect(operatorMigration).toContain("public.is_placements_admin()");
    expect(operatorMigration).toContain("r.code = 'PLACEMENT_COORDINATOR'");
    expect(moduleAdminMigration).toContain("public.is_global_super_admin()");
    expect(moduleAdminMigration).toContain("r.code = 'MODULE_ADMIN'");
  });

  it("rejects non-registered students and missing registrations", () => {
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_STUDENT_NOT_REGISTERED");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_REGISTRATION_NOT_FOUND");
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_STUDENT_NOT_FOUND");
    expect(markFn).toContain("status <> 'REGISTERED'");
  });

  it("rejects disallowed drive lifecycle states", () => {
    expect(markFn).toContain("PLACEMENT_ATTENDANCE_DRIVE_NOT_IN_PROGRESS");
    expect(markFn).toContain("status <> 'IN_PROGRESS'");
    expect(markFn).not.toContain("status = 'OPEN'");
    expect(markFn).not.toContain("status = 'DRAFT'");
    expect(markFn).not.toContain("status = 'COMPLETED'");
    expect(markFn).not.toContain("status = 'CANCELLED'");
  });

  it("scopes lookups to session institution and does not trust browser actor fields", () => {
    expect(markFn).toContain("and institution_id = v_inst");
    expect(service).not.toContain("p_institution_id");
    expect(service).not.toContain("p_actor_user_id");
    expect(service).not.toContain("p_marked_by_user_id");
    expect(actions).toContain("markPlacementDriveAttendanceAction");
    const markAction = actions.slice(actions.indexOf("markPlacementDriveAttendanceAction"));
    expect(markAction).toContain("driveId");
    expect(markAction).toContain("studentId");
    expect(markAction).toContain("status");
    expect(markAction).not.toContain("institutionId");
    expect(markAction).not.toContain("markedByUserId");
    expect(markAction).not.toContain("actorUserId");
  });

  it("keeps direct authenticated mutation off attendance and forces ownership on student select", () => {
    expect(migration).not.toMatch(
      /create policy\s+\w+\s+on public\.placement_drive_attendance\s+for (insert|update|delete)/i,
    );
    expect(migration).not.toMatch(/grant (insert|update|delete) on table public\.placement_drive_attendance/i);
    expect(migration).toContain("grant select on table public.placement_drive_attendance to authenticated");
    expect(migration).toContain("placement_drive_attendance_select_own_student");
    expect(migration).toContain("where sp.user_id = auth.uid()");
    expect(migration).toContain("'SUPER_ADMIN'");
    expect(migration).toContain("entity_type, entity_id");
    expect(migration).toContain("'PLACEMENT_DRIVE_ATTENDANCE'");
  });

  it("revokes public and anon execute on privileged functions", () => {
    expect(migration).toContain(
      "revoke all on function public.mark_placement_drive_attendance(uuid, uuid, text, text, text)",
    );
    expect(migration).toContain(
      "revoke all on function public.placement_attendance_write_required_audit(text, uuid, jsonb, jsonb, text)",
    );
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).toContain(
      "grant execute on function public.mark_placement_drive_attendance(uuid, uuid, text, text, text)",
    );
  });
});
