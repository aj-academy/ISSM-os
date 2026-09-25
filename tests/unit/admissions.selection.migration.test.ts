import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20260925170000_admissions_selection_offers.sql";
const migration = read(migrationPath);

describe("admissions selection + offers migration", () => {
  it("creates selection and offer tables with offer number counters", () => {
    expect(migration).toContain(
      "create table public.admission_selection_decisions",
    );
    expect(migration).toContain("create table public.admission_selection_events");
    expect(migration).toContain("create table public.admission_offers");
    expect(migration).toContain("create table public.admission_offer_events");
    expect(migration).toContain(
      "create table public.admission_offer_number_counters",
    );
  });

  it("enforces FORCE RLS and selection manager helper", () => {
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_admissions_selection_manager");
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
  });

  it("exposes selection and offer lifecycle RPCs with ISSM-OFFER numbering", () => {
    expect(migration).toContain("make_admission_selection_decision");
    expect(migration).toContain("create_admission_offer");
    expect(migration).toContain("issue_admission_offer");
    expect(migration).toContain("accept_admission_offer");
    expect(migration).toContain("decline_admission_offer");
    expect(migration).toContain("withdraw_admission_offer");
    expect(migration).toContain("reissue_admission_offer");
    expect(migration).toContain("admissions_next_offer_number");
    expect(migration).toContain("ISSM-OFFER");
    expect(migration).toMatch(/ISSM-OFFER-%s-%s/);
  });

  it("does not implement confirmation, students, or fees", () => {
    expect(migration).not.toMatch(/create table public\.admission_confirmation/i);
    expect(migration).not.toMatch(/create table public\.admissions_students/i);
    expect(migration).not.toMatch(/create table public\..*fees/i);
    expect(migration).toMatch(
      /Does not implement Admission Confirmation, Student creation, Fees/i,
    );
  });
});
