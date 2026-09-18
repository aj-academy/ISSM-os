import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916120000_placements_drives.sql";
const migration = read(migrationPath);
const phase1 = read("supabase/migrations/20260916104500_placements_companies.sql");
const phase2Foundation = read("supabase/migrations/20260912100000_phase02_foundation.sql");
const roles = read("src/types/roles.ts");
const placementsDashboard = read("src/app/(protected)/placements/dashboard/page.tsx");

describe("placement drive migration", () => {
  it("is a new additive file and does not rewrite older migrations", () => {
    expect(migration).toContain("create table public.placement_drives");
    expect(phase1).not.toContain("placement_drives");
    expect(phase2Foundation).not.toContain("placement_drives");
  });

  it("uses UUID PK, institution FK, company FK, timestamps, and actor columns", () => {
    expect(migration).toContain("id uuid primary key default gen_random_uuid()");
    expect(migration).toContain("references public.institutions (id) on delete restrict");
    expect(migration).toContain("references public.placement_companies (id) on delete restrict");
    expect(migration).toContain("created_at timestamptz not null default now()");
    expect(migration).toContain("updated_at timestamptz not null default now()");
    expect(migration).toContain("created_by uuid references public.users");
    expect(migration).toContain("updated_by uuid references public.users");
  });

  it("protects cross-institution company references with a composite FK", () => {
    expect(migration).toContain("placement_companies_id_institution_uidx");
    expect(migration).toContain("foreign key (company_id, institution_id)");
    expect(migration).toContain("references public.placement_companies (id, institution_id)");
  });

  it("keeps drive codes unique per institution", () => {
    expect(migration).toContain("placement_drives_institution_code_uidx");
    expect(migration).toContain("lower(btrim(drive_code))");
  });

  it("restricts status and does not grant deletes", () => {
    expect(migration).toContain("'DRAFT'");
    expect(migration).toContain("'OPEN'");
    expect(migration).toContain("'REGISTRATION_CLOSED'");
    expect(migration).toContain("'IN_PROGRESS'");
    expect(migration).toContain("'COMPLETED'");
    expect(migration).toContain("'CANCELLED'");
    expect(migration).not.toMatch(/grant delete on table public\.placement_drives/i);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_drives[\s\S]*for delete/i,
    );
  });

  it("enables forced Super Admin RLS and keeps students off the table", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_super_admin()");
    expect(migration).not.toContain("is_faculty_coordinator()");
    expect(migration).not.toMatch(/current_user_has_role\('STUDENT'\)/);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_drives[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });

  it("adds useful institution-scoped indexes", () => {
    expect(migration).toContain("placement_drives_institution_status_idx");
    expect(migration).toContain("placement_drives_institution_company_idx");
    expect(migration).toContain("placement_drives_institution_updated_idx");
    expect(migration).toContain("placement_drives_registration_deadline_idx");
  });

  it("does not add eligibility, registration, or invent PLACEMENT_HEAD", () => {
    expect(migration).not.toMatch(/insert into public\.roles/i);
    expect(migration).not.toContain("placement_eligible");
    expect(migration).not.toContain("placement_drive_registrations");
    expect(migration).not.toContain("PLACEMENT_COORDINATOR");
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(roles).not.toContain("PLACEMENT_ADMIN");
    expect(placementsDashboard).toContain('guardModuleRoute("PLACEMENTS")');
  });
});
