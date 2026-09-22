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

  it("hints Phase 8 appointment session FK; student identifiers use narrow staff RPC (not nest)", () => {
    const interviews = read("src/server/services/placement/interviews.ts");
    const interviewMigration = read(
      "supabase/migrations/20260921120000_placement_interview_management.sql",
    );
    const hotfix = read(
      "supabase/migrations/20260921140000_placement_interview_staff_identifiers.sql",
    );

    expect(interviews).toContain(
      "placement_interview_sessions!placement_interview_appointments_session_id_fkey(title, starts_at, ends_at, mode, status)",
    );
    expect(interviews).toContain("list_placement_interview_appointment_identifiers");
    expect(interviews).not.toContain(
      "student_profiles!placement_interview_appointments_student_id_fkey",
    );
    expect(interviews).not.toMatch(
      /listPlacementInterviewAppointments[\s\S]*student_profiles\(register_number, full_name\)/,
    );
    expect(interviews).not.toContain("placement_selection_stages(");
    expect(interviews).not.toContain("placement_drives(");

    expect(interviewMigration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(interviewMigration).toContain(
      "placement_interview_appointments_candidate_consistency_fkey",
    );
    expect(hotfix).toContain("list_placement_interview_appointment_identifiers");
    expect(hotfix).toContain("join public.placement_selection_candidates c");
    const studentFkMatches = interviewMigration.match(
      /student_id uuid not null references public\.student_profiles \(id\)/g,
    );
    expect(studentFkMatches).toHaveLength(1);
  });

  it("hints Phase 9 final-selection lineage FKs; staff identifiers use narrow RPC (not nest)", () => {
    const finalSelection = read("src/server/services/placement/final-selection.ts");
    const finalMigration = read(
      "supabase/migrations/20260922120000_placement_final_selection.sql",
    );

    expect(finalSelection).toContain("list_placement_final_selection_result_identifiers");
    expect(finalSelection).toContain("list_placement_final_selection_pool");
    expect(finalSelection).not.toContain(
      "student_profiles!placement_final_selection_results_student_id_fkey",
    );
    expect(finalSelection).not.toMatch(
      /listPlacementFinalSelectionResults[\s\S]*student_profiles\(register_number, full_name\)/,
    );

    expect(finalMigration).toContain(
      "student_id uuid not null references public.student_profiles (id)",
    );
    expect(finalMigration).toContain(
      "placement_final_selection_results_candidate_consistency_fkey",
    );
    expect(finalMigration).toContain(
      "placement_final_selection_results_header_drive_institution_fkey",
    );
    expect(finalMigration).toContain("list_placement_final_selection_result_identifiers");
    expect(finalMigration).toContain(
      "placement_drives!placement_final_selections_drive_id_fkey",
    );
  });
});
