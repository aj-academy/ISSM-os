import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925200000_admissions_post_handover_cancellation.sql";
const migration = read(migrationPath);
const enrolments = read(
  "supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql",
);
const placementEligibility = read(
  "supabase/migrations/20260916130000_placements_eligibility.sql",
);

describe("admissions post-handover cancellation migration", () => {
  it("replaces cancel_admission_confirmation with post-handover awareness", () => {
    expect(migration).toContain("drop function if exists public.cancel_admission_confirmation(uuid, text)");
    expect(migration).toContain("create or replace function public.cancel_admission_confirmation");
    expect(migration).toContain("p_acknowledge_academic_impact");
    expect(migration).toContain("p_academic_impact");
    expect(migration).toContain("CLOSE_ACTIVE_ENROLMENT");
    expect(migration).toContain("POST_HANDOVER_ACK_REQUIRED");
  });

  it("closes ACTIVE enrolment to CLOSED without inventing statuses or deletes", () => {
    expect(enrolments).toContain("status in ('ACTIVE', 'CLOSED')");
    expect(migration).toContain("status = 'CLOSED'");
    expect(migration).toContain("effective_to = greatest(effective_from, current_date)");
    expect(migration).toContain("closed_by = auth.uid()");
    expect(migration).not.toMatch(/delete from public\.users/i);
    expect(migration).not.toMatch(/delete from public\.student_profiles/i);
    expect(migration).not.toMatch(/delete from public\.student_academic_enrolments/i);
    expect(migration).not.toMatch(/delete from public\.admission_student_handovers/i);
    // Enrolment status must remain ACTIVE|CLOSED only (no invented values).
    expect(migration).not.toMatch(/student_academic_enrolments[\s\S]{0,200}status = 'WITHDRAWN'/i);
    expect(migration).not.toMatch(/student_academic_enrolments[\s\S]{0,200}status = 'CANCELLED'/i);
    expect(migration).toContain("set status = 'CLOSED'");
  });

  it("audits ADMISSION_CANCELLED, POST_HANDOVER_CANCELLATION, and enrolment close", () => {
    expect(migration).toContain("'ADMISSION_CANCELLED'");
    expect(migration).toContain("'POST_HANDOVER_CANCELLATION'");
    expect(migration).toContain("'ACADEMIC_ENROLLMENT_CLOSED'");
    expect(migration).toContain("'ENROLMENT_CLOSED'");
    expect(migration).toContain("admissions_crm_write_required_audit");
  });

  it("is idempotent for already-cancelled confirmations", () => {
    expect(migration).toContain("if v_before.status = 'CANCELLED' then");
    expect(migration).toContain("return v_before;");
  });

  it("exposes narrow cancellation context helper without generic academics bypass", () => {
    expect(migration).toContain("get_admission_cancellation_context");
    expect(migration).toContain("is_admissions_confirmation_manager");
    expect(migration).toMatch(/Does not grant generic Academics access/i);
  });

  it("placement eligibility already excludes non-ACTIVE enrolments", () => {
    expect(placementEligibility).toContain("NO_ACTIVE_ENROLMENT");
    expect(placementEligibility).toContain("e0.status = 'ACTIVE'");
    expect(placementEligibility).toContain("e.status = 'ACTIVE'");
  });
});
