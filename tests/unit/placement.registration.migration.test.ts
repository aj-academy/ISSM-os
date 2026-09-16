import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916140000_placement_registrations.sql";
const migration = read(migrationPath);
const phase3 = read("supabase/migrations/20260916130000_placements_eligibility.sql");
const roles = read("src/types/roles.ts");

describe("placement registration migration", () => {
  it("is additive and creates placement_registrations with canonical student reference", () => {
    expect(migration).toContain("create table public.placement_registrations");
    expect(migration).toContain("student_id uuid not null references public.student_profiles (id) on delete restrict");
    expect(migration).toContain("eligibility_generation_id uuid not null references public.placement_eligibility_generations (id) on delete restrict");
    expect(phase3).not.toContain("placement_registrations");
    expect(migration).not.toMatch(/create table public\.placement_students/i);
  });

  it("enforces one response per student per drive and Phase 4 statuses only", () => {
    expect(migration).toContain("placement_registrations_drive_student_uidx");
    expect(migration).toContain("unique index placement_registrations_drive_student_uidx");
    expect(migration).toContain("status in ('REGISTERED', 'NOT_INTERESTED')");
    expect(migration).not.toContain("'EXPIRED'");
  });

  it("uses institution-consistent foreign keys", () => {
    expect(migration).toContain("placement_registrations_drive_institution_fkey");
    expect(migration).toContain("placement_registrations_student_institution_fkey");
    expect(migration).toContain("placement_registrations_generation_institution_fkey");
    expect(migration).toContain("student_profiles_id_institution_uidx");
  });

  it("uses forced RLS without broad authenticated write access", () => {
    expect(migration).toContain("force row level security");
    expect(migration).toContain("placement_registrations_select_super_admin");
    expect(migration).toContain("placement_registrations_select_own_student");
    expect(migration).not.toMatch(/grant insert on table public\.placement_registrations/i);
    expect(migration).not.toMatch(/grant update on table public\.placement_registrations/i);
    expect(migration).not.toMatch(/grant delete on table public\.placement_registrations/i);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_registrations[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });

  it("does not add Placement staff roles or notifications", () => {
    expect(migration).not.toMatch(/insert into public\.roles/i);
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(migration).not.toContain("enqueueNotification");
  });
});
