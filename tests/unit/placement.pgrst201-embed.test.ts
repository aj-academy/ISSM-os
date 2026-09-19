import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const attendance = read("src/server/services/placement/attendance.ts");
const assessments = read("src/server/services/placement/assessments.ts");

describe("placement PGRST201 student/registration embed disambiguation", () => {
  it("hints student_id and registration_id FKs on the attendance roster queries", () => {
    expect(attendance).toContain(
      "student_profiles!placement_drive_attendance_student_id_fkey(register_number, full_name)",
    );
    expect(attendance).toContain(
      "placement_registrations!placement_drive_attendance_registration_id_fkey!inner(status)",
    );
    expect(attendance).toContain(
      "student_profiles!placement_registrations_student_id_fkey(register_number, full_name)",
    );
    expect(attendance).toContain(
      "placement_drive_attendance!placement_drive_attendance_registration_id_fkey(id, status, marked_at, marked_by_user_id, remarks)",
    );
    expect(attendance).not.toMatch(
      /listPlacementDriveAttendanceRoster[\s\S]*student_profiles\(register_number, full_name\)/,
    );
  });

  it("hints student_id FKs on assessment participant and result list queries", () => {
    expect(assessments).toContain(
      "student_profiles!placement_assessment_participants_student_id_fkey(register_number, full_name)",
    );
    expect(assessments).toContain(
      "student_profiles!placement_assessment_results_student_id_fkey(register_number, full_name)",
    );
    expect(assessments).not.toContain(
      "created_by, student_profiles(register_number, full_name)",
    );
    expect(assessments).not.toContain(
      "correction_reason, student_profiles(register_number, full_name)",
    );
  });

  it("keeps both student FKs in schema (app disambiguates; schema unchanged)", () => {
    const attendanceMigration = read("supabase/migrations/20260916150000_placement_drive_attendance.sql");
    const registrationMigration = read("supabase/migrations/20260916140000_placement_registrations.sql");
    const assessmentMigration = read("supabase/migrations/20260918140000_placement_assessments.sql");

    expect(attendanceMigration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(attendanceMigration).toContain("placement_drive_attendance_student_institution_fkey");
    expect(attendanceMigration).toContain(
      "registration_id uuid not null references public.placement_registrations (id)",
    );
    expect(attendanceMigration).toContain("placement_drive_attendance_registration_consistency_fkey");

    expect(registrationMigration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(registrationMigration).toContain("placement_registrations_student_institution_fkey");

    expect(assessmentMigration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(assessmentMigration).toContain("placement_assessment_participants_student_institution_fkey");
    expect(assessmentMigration).toContain("placement_assessment_results_student_institution_fkey");
  });
});
