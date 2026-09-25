import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925160000_admissions_interview_management.sql";
const migration = read(migrationPath);
const phase5 = read(
  "supabase/migrations/20260925150000_admissions_eligibility_assessment.sql",
);

describe("admissions interview management migration", () => {
  it("creates interview tables without offer/selection or video scope", () => {
    expect(migration).toContain("create table public.admission_interview_rounds");
    expect(migration).toContain("create table public.admission_interview_criteria");
    expect(migration).toContain("create table public.admission_interviews");
    expect(migration).toContain(
      "create table public.admission_interview_panel_assignments",
    );
    expect(migration).toContain("create table public.admission_interview_evaluations");
    expect(migration).toContain(
      "create table public.admission_interview_evaluation_scores",
    );
    expect(migration).toContain("create table public.admission_interview_events");
    expect(migration).not.toMatch(/create table public\.admission_offer/i);
    expect(migration).not.toMatch(/create table public\.admission_selection/i);
    expect(migration).not.toMatch(/\bzoom\b/i);
    expect(migration).not.toMatch(/create table public\.admission_.*video/i);
    expect(migration).toMatch(/Does not implement Selection, Offer.*video platforms/i);
    expect(phase5).toContain("admission_eligibility_reviews");
  });

  it("enforces forced RLS and interview authorization helpers", () => {
    expect(migration).toContain("is_admissions_interview_manager()");
    expect(migration).toContain("is_assigned_interview_panel_member");
    expect(migration).toContain("force row level security");
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });

  it("exposes schedule, submit evaluation and finalize RPCs", () => {
    expect(migration).toContain("schedule_admission_interview");
    expect(migration).toContain("submit_admission_interview_evaluation");
    expect(migration).toContain("finalize_admission_interview");
    expect(migration).toMatch(/eligibility/i);
  });
});
