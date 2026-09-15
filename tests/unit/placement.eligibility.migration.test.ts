import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916130000_placements_eligibility.sql";
const migration = read(migrationPath);
const phase1 = read("supabase/migrations/20260916104500_placements_companies.sql");
const phase2 = read("supabase/migrations/20260916120000_placements_drives.sql");
const phase2Atomic = read("supabase/migrations/20260916121500_placement_drive_atomic_transition.sql");
const student = read("supabase/migrations/20260912180000_student_faculty_management.sql");
const enrolments = read("supabase/migrations/20260912200000_academic_enrolments_faculty_assignments.sql");
const roles = read("src/types/roles.ts");
const placementsDashboard = read("src/app/(protected)/placements/dashboard/page.tsx");

describe("placement eligibility migration", () => {
  it("is a new additive file and does not rewrite earlier migrations", () => {
    expect(migration).toContain("create table public.placement_eligibility_rules");
    expect(migration).toContain("create table public.placement_eligibility_snapshots");
    expect(migration).toContain("create table public.placement_eligibility_generations");
    expect(phase1).not.toContain("placement_eligibility_rules");
    expect(phase2).not.toContain("placement_eligibility_rules");
    expect(phase2Atomic).not.toContain("placement_eligibility_rules");
  });

  it("references canonical student_profiles.id and does not create a Placement student master", () => {
    expect(migration).toContain("student_id uuid not null references public.student_profiles (id) on delete restrict");
    expect(student).toContain("create table public.student_profiles");
    expect(enrolments).toContain("create table public.student_academic_enrolments");
    expect(migration).not.toMatch(/create table public\.placement_students/i);
    expect(migration).not.toMatch(/create table public\.placement_student_profiles/i);
    expect(migration).not.toContain("min_cgpa");
    expect(migration).not.toContain("max_backlogs");
    expect(migration).not.toContain("min_attendance");
  });

  it("versions rules per drive and uniquely snapshots drive+student+version", () => {
    expect(migration).toContain("placement_eligibility_rules_drive_version_uidx");
    expect(migration).toContain("placement_eligibility_snapshots_drive_student_version_uidx");
    expect(migration).toContain("placement_eligibility_generations_drive_version_uidx");
    expect(migration).toContain("(drive_id, student_id, rule_version)");
  });

  it("stores reason codes, criteria snapshot, academic snapshot, and evaluated_at", () => {
    expect(migration).toContain("reason_codes text[] not null");
    expect(migration).toContain("criteria_snapshot jsonb not null");
    expect(migration).toContain("academic_snapshot jsonb not null");
    expect(migration).toContain("evaluated_at timestamptz not null");
    expect(migration).toContain("STUDENT_NOT_ACTIVE");
    expect(migration).toContain("NO_ACTIVE_ENROLMENT");
    expect(migration).toContain("MULTIPLE_ACTIVE_ENROLMENTS");
    expect(migration).toContain("PROGRAMME_NOT_ELIGIBLE");
    expect(migration).toContain("SPECIALIZATION_NOT_ELIGIBLE");
    expect(migration).toContain("array['ELIGIBLE']::text[]");
  });

  it("uses empty UUID arrays as unrestricted and does not grant deletes or client rule/snapshot inserts", () => {
    expect(migration).toContain("default '{}'::uuid[]");
    expect(migration).toContain("cardinality(v_rule.programme_ids) > 0");
    expect(migration).not.toMatch(/grant delete on table public\.placement_eligibility_/i);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_eligibility_snapshots[\s\S]*for delete/i,
    );
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_eligibility_snapshots[\s\S]*for insert/i,
    );
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_eligibility_rules[\s\S]*for insert/i,
    );
    expect(migration).toContain("grant select on table public.placement_eligibility_rules to authenticated");
    expect(migration).toContain("grant select on table public.placement_eligibility_snapshots to authenticated");
    expect(migration).not.toMatch(/grant insert on table public\.placement_eligibility_rules/i);
    expect(migration).not.toMatch(/grant insert on table public\.placement_eligibility_snapshots/i);
  });

  it("enables forced Super Admin RLS and keeps other roles off the tables", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_super_admin()");
    expect(migration).not.toContain("is_faculty_coordinator()");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_eligibility_snapshots[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });

  it("does not add Placement staff roles, registrations, or notifications", () => {
    expect(migration).not.toMatch(/insert into public\.roles/i);
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("placement_drive_registrations");
    expect(migration).not.toContain("enqueueNotification");
    expect(placementsDashboard).toContain('guardModuleRoute("PLACEMENTS")');
  });
});
