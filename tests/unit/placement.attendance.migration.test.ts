import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916150000_placement_drive_attendance.sql";
const migration = read(migrationPath);
const phase4 = read("supabase/migrations/20260916140000_placement_registrations.sql");
const roles = read("src/types/roles.ts");

describe("placement drive attendance migration", () => {
  it("is additive and creates placement_drive_attendance with canonical FKs", () => {
    expect(migration).toContain("create table public.placement_drive_attendance");
    expect(migration).toContain("student_id uuid not null references public.student_profiles (id) on delete restrict");
    expect(migration).toContain("drive_id uuid not null references public.placement_drives (id) on delete restrict");
    expect(migration).toContain(
      "registration_id uuid not null references public.placement_registrations (id) on delete restrict",
    );
    expect(migration).toContain("marked_by_user_id uuid not null references public.users (id) on delete restrict");
    expect(phase4).not.toContain("placement_drive_attendance");
    expect(migration).not.toMatch(/create table public\.placement_students/i);
    expect(migration).not.toMatch(/academic.?attendance/i);
    expect(migration).not.toContain("subject_attendance");
    expect(migration).not.toContain("class_attendance");
  });

  it("enforces one attendance row per student per drive and Phase 5 statuses only", () => {
    expect(migration).toContain("placement_drive_attendance_drive_student_uidx");
    expect(migration).toContain("unique index placement_drive_attendance_drive_student_uidx");
    expect(migration).toContain("status in ('PRESENT', 'ABSENT')");
    expect(migration).not.toContain("'LATE'");
    expect(migration).not.toContain("'HALF_DAY'");
    expect(migration).not.toContain("'MEDICAL'");
  });

  it("uses institution-consistent and registration-consistency foreign keys", () => {
    expect(migration).toContain("placement_drive_attendance_drive_institution_fkey");
    expect(migration).toContain("placement_drive_attendance_student_institution_fkey");
    expect(migration).toContain("placement_drive_attendance_registration_consistency_fkey");
    expect(migration).toContain("placement_registrations_id_drive_student_institution_uidx");
    expect(migration).toContain(
      "foreign key (registration_id, drive_id, student_id, institution_id)",
    );
  });

  it("uses forced RLS without broad authenticated write access", () => {
    expect(migration).toContain("force row level security");
    expect(migration).toContain("placement_drive_attendance_select_super_admin");
    expect(migration).toContain("placement_drive_attendance_select_own_student");
    expect(migration).not.toMatch(/grant insert on table public\.placement_drive_attendance/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_drive_attendance/i);
    expect(migration).not.toMatch(/grant delete on table public\.placement_drive_attendance/i);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_drive_attendance[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });

  it("does not invent PLACEMENT_HEAD or add notifications", () => {
    expect(migration).not.toMatch(/insert into public\.roles/i);
    expect(migration).not.toContain("PLACEMENT_COORDINATOR");
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(roles).not.toContain("PLACEMENT_ADMIN");
    expect(migration).not.toContain("enqueueNotification");
  });
});
