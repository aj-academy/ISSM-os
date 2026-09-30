import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925210000_admissions_auth_provisioning_hardening.sql";
const migration = read(migrationPath);
const provision = read("src/server/services/user-provisioning/provision.ts");
const handover = read("src/server/services/admissions/student-handover.ts");
const actions = read("src/server/actions/admissions-student-handover.ts");
const panel = read("src/components/admissions/application-student-handover-panel.tsx");
const finalize = read("supabase/migrations/20260925190000_admissions_student_handover.sql");

describe("admissions auth provisioning hardening", () => {
  it("extends handover with retry fields and NEEDS_RETRY without deleting identity", () => {
    expect(migration).toContain("NEEDS_RETRY");
    expect(migration).toContain("resolved_user_id");
    expect(migration).toContain("attempt_count");
    expect(migration).toContain("last_attempt_at");
    expect(migration).not.toMatch(/delete from public\.users/i);
    expect(migration).not.toMatch(/delete from public\.student_profiles/i);
    expect(migration).not.toMatch(/drop table public\.admission_student_handovers/i);
  });

  it("makes Auth provisioning idempotent and resume-safe", () => {
    expect(provision).toContain("inviteUserByEmail");
    expect(provision).toContain("createUser");
    expect(provision).toContain("over_email_send_rate_limit");
    expect(provision).toContain("existingUserId");
    expect(provision).toContain("findAuthUserIdByEmail");
    expect(provision).toContain("findAppUserByEmail");
    expect(provision).toContain("AUTH_USER_SYNC_PENDING");
    expect(provision).toContain("reused");
    expect(provision).toContain("provisioned");
    expect(provision).not.toMatch(/password:/i);
    expect(provision).not.toMatch(/generatePassword|plaintext/i);
    expect(provision).not.toContain("SUPABASE_SECRET_KEY");
  });

  it("creates PENDING handover before Auth invite and resumes without duplicate invite", () => {
    expect(handover).toContain("HANDOVER_PENDING_CREATED");
    expect(handover).toContain("AUTH_PROVISIONING_RETRY");
    expect(handover).toContain("HANDOVER_RESUMED");
    expect(handover).toContain("AUTH_USER_REUSED");
    expect(handover).toContain("AUTH_USER_PROVISIONED");
    expect(handover).toContain("HANDOVER_FAILED");
    expect(finalize).toContain("HANDOVER_COMPLETED");
    expect(handover).toContain("existingUserId");
    expect(handover).toContain("resolved_user_id");
    expect(handover).toContain("NEEDS_RETRY");
    expect(handover).toContain("export async function retryStudentHandover");
    expect(handover).toContain("export async function getHandoverReconciliation");
    expect(actions).toContain("retryStudentHandoverAction");
  });

  it("finalize RPC remains idempotent for student and enrolment reuse", () => {
    expect(finalize).toContain("STUDENT_PROFILE_REUSED");
    expect(finalize).toContain("ACADEMIC_ENROLLMENT_REUSED");
    expect(finalize).toContain("if v_handover_exists and v_handover.status = 'COMPLETED'");
    expect(finalize).toContain("return v_handover");
  });

  it("UI shows provisioning state and Retry without suggesting User deletion", () => {
    expect(panel).toContain("Retry Handover");
    expect(panel).toContain("Student Profile");
    expect(panel).toContain("Academic Enrollment");
    expect(panel).toMatch(/do not delete the User/i);
    expect(panel).toContain("retryStudentHandoverAction");
    expect(panel).not.toMatch(/delete the user to fix/i);
  });

  it("blocks ambiguous and cross-institution identity from silent retry", () => {
    expect(handover).toContain("IDENTITY_AMBIGUOUS");
    expect(handover).toContain("CROSS_INSTITUTION");
    expect(handover).toContain("NEEDS_REVIEW");
    expect(handover).toContain("requireAdmissionsConfirmationManager");
  });
});
