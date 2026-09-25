import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925150000_admissions_eligibility_assessment.sql";
const migration = read(migrationPath);
const phase4 = read(
  "supabase/migrations/20260925140000_admissions_documents_verification.sql",
);

describe("admissions eligibility + assessment migration", () => {
  it("creates eligibility and assessment tables without interview/offer scope", () => {
    expect(migration).toContain("create table public.admission_eligibility_rules");
    expect(migration).toContain("create table public.admission_eligibility_reviews");
    expect(migration).toContain("create table public.admission_eligibility_rule_results");
    expect(migration).toContain("create table public.admission_eligibility_events");
    expect(migration).toContain("create table public.admission_assessment_definitions");
    expect(migration).toContain("create table public.admission_program_assessments");
    expect(migration).toContain("create table public.admission_assessment_attempts");
    expect(migration).not.toMatch(/create table public\.admission_interview/i);
    expect(migration).not.toMatch(/create table public\.admission_offer/i);
    expect(phase4).toContain("admission_application_documents");
  });

  it("enforces statuses, uniqueness and institution composite FKs", () => {
    expect(migration).toContain("'ELIGIBLE'");
    expect(migration).toContain("'CONDITIONALLY_ELIGIBLE'");
    expect(migration).toContain("'NOT_ELIGIBLE'");
    expect(migration).toContain("'PENDING_INFORMATION'");
    expect(migration).toContain("admission_eligibility_reviews_application_uidx");
    expect(migration).toContain("admission_eligibility_rule_results_review_rule_uidx");
    expect(migration).toContain("admission_assessment_attempts_number_uidx");
    expect(migration).toContain("admission_eligibility_rules_offering_institution_fkey");
    expect(migration).toContain("admission_assessment_attempts_application_institution_fkey");
    expect(migration).toContain("conditions are required for conditional eligibility");
    expect(migration).toContain("decision reason is required when not eligible");
  });

  it("keeps attempt status separate from PASS/FAIL and validates scores", () => {
    expect(migration).toContain("attempt_status in ('SCHEDULED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')");
    expect(migration).toContain("result in ('PENDING', 'PASS', 'FAIL')");
    expect(migration).toContain("score is null or (score >= 0 and score <= maximum_marks)");
    expect(migration).toContain("score >= v_before.pass_marks");
  });

  it("enables forced RLS and eligibility-gated scheduling RPC", () => {
    expect(migration).toContain("is_admissions_eligibility_reviewer()");
    expect(migration).toContain("is_admissions_assessment_scheduler()");
    expect(migration).toContain("is_admissions_assessment_evaluator()");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("transition_admission_eligibility_review");
    expect(migration).toContain("schedule_admission_assessment_attempt");
    expect(migration).toContain("record_admission_assessment_result");
    expect(migration).toContain(
      "assessment can only be scheduled when eligibility is ELIGIBLE or CONDITIONALLY_ELIGIBLE",
    );
    expect(migration).toContain("maximum attempts");
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });
});
