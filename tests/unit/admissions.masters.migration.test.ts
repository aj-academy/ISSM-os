import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260918210000_admissions_core_masters.sql";
const migration = read(migrationPath);
const phase1 = read("supabase/migrations/20260916200000_admissions_access_foundation.sql");
const phase2a = read("supabase/migrations/20260918200000_admissions_remove_finance_officer.sql");
const academic = read("supabase/migrations/20260912160000_academic_masters.sql");

describe("admissions core masters migration", () => {
  it("is additive and leaves historical migrations unchanged", () => {
    expect(migrationPath).toContain("admissions_core_masters");
    expect(migration).toContain("create table public.admission_cycles");
    expect(migration).toContain("create table public.admission_intakes");
    expect(migration).toContain("create table public.admission_program_offerings");
    expect(phase1).not.toContain("admission_cycles");
    expect(phase2a).not.toContain("admission_cycles");
    expect(academic).toContain("create table public.programmes");
    expect(migration).toContain("references public.programmes (id)");
    expect(migration).not.toContain("create table public.admissions_programmes");
  });

  it("enforces institution scoping, uniqueness, date and capacity checks", () => {
    expect(migration).toContain("admission_cycles_institution_code_uidx");
    expect(migration).toContain("admission_intakes_cycle_code_uidx");
    expect(migration).toContain("admission_program_offerings_intake_programme_uidx");
    expect(migration).toContain("admission_cycles_date_range_check");
    expect(migration).toContain("admission_intakes_date_range_check");
    expect(migration).toContain("admission_program_offerings_window_check");
    expect(migration).toContain("seat_capacity > 0");
    expect(migration).toContain("waitlist_capacity >= 0");
    expect(migration).toContain("admission_intakes_cycle_institution_fkey");
    expect(migration).toContain("admission_program_offerings_intake_institution_fkey");
  });

  it("protects cross-table integrity with focused triggers", () => {
    expect(migration).toContain("admission_intakes_assert_cycle_bounds");
    expect(migration).toContain("admission_program_offerings_assert_parents");
    expect(migration).toContain("set search_path = public");
    expect(migration).toContain("archived cycles cannot receive new intakes");
    expect(migration).toContain("programme must belong to the same institution");
    expect(migration).toContain("application window must fall within the parent cycle dates");
  });

  it("enables forced RLS without USING (true), anonymous access, or DELETE policies", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_admissions_setup_manager()");
    expect(migration).toContain("is_admissions_active_staff()");
    expect(migration).not.toMatch(/using\s*\(\s*true\s*\)/i);
    expect(migration).not.toContain("to anon");
    expect(migration).not.toMatch(/create policy[\s\S]*for delete/i);
    expect(migration).not.toMatch(/grant delete on table public\.admission_/i);
    expect(migration).toContain("revoke all on table public.admission_cycles from public, anon, authenticated");
  });

  it("does not introduce payment or GD objects and does not alter Academics/Placements tables", () => {
    expect(migration).not.toMatch(/create table public\.\w*payment/i);
    expect(migration).not.toMatch(/GROUP_DISCUSSION|group_discussion/i);
    expect(migration).not.toContain("FINANCE_OFFICER");
    expect(migration).not.toMatch(/alter table public\.programmes/i);
    expect(migration).not.toMatch(/alter table public\.placement_/i);
    expect(migration).not.toMatch(/alter table public\.roles/i);
    expect(migration).not.toMatch(/alter table public\.users/i);
  });
});
