import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath = "supabase/migrations/20260916104500_placements_companies.sql";
const migration = read(migrationPath);
const phase2 = read("supabase/migrations/20260912100000_phase02_foundation.sql");
const gateway = read("supabase/migrations/20260915160000_phase08c_module_gateway.sql");
const roles = read("src/types/roles.ts");
const placementsDashboard = read("src/app/(protected)/placements/dashboard/page.tsx");
const placementsLayout = read("src/app/(protected)/placements/layout.tsx");
const placementsLogin = read("src/app/(auth)/placements/login/page.tsx");

describe("placement company migration", () => {
  it("is a new additive file and does not rewrite older migrations", () => {
    expect(migration).toContain("create table public.placement_companies");
    expect(phase2).not.toContain("placement_companies");
    expect(gateway).not.toContain("placement_companies");
    expect(gateway).toContain("user_module_access");
  });

  it("uses UUID PK, institution FK, timestamps, and actor columns", () => {
    expect(migration).toContain("id uuid primary key default gen_random_uuid()");
    expect(migration).toContain("references public.institutions (id) on delete restrict");
    expect(migration).toContain("created_at timestamptz not null default now()");
    expect(migration).toContain("updated_at timestamptz not null default now()");
    expect(migration).toContain("created_by uuid references public.users");
    expect(migration).toContain("updated_by uuid references public.users");
  });

  it("protects duplicate company codes and names per institution", () => {
    expect(migration).toContain("placement_companies_institution_code_uidx");
    expect(migration).toContain("lower(btrim(company_code))");
    expect(migration).toContain("placement_companies_institution_name_uidx");
    expect(migration).toContain("lower(btrim(company_name))");
  });

  it("restricts status to ACTIVE/INACTIVE and does not grant deletes", () => {
    expect(migration).toContain("status in ('ACTIVE', 'INACTIVE')");
    expect(migration).not.toMatch(/grant delete on table public\.placement_companies/i);
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_companies[\s\S]*for delete/i,
    );
  });

  it("enables forced Super Admin RLS and keeps other roles off the table", () => {
    expect(migration).toContain("enable row level security");
    expect(migration).toContain("force row level security");
    expect(migration).toContain("is_super_admin()");
    expect(migration).not.toContain("is_faculty_coordinator()");
    expect(migration).not.toMatch(
      /create policy[\s\S]*on public\.placement_companies[\s\S]*using\s*\(\s*true\s*\)/i,
    );
  });

  it("does not create a second student master or invent PLACEMENT_HEAD", () => {
    expect(migration).not.toMatch(/insert into public\.roles/i);
    expect(migration).not.toMatch(/create table public\.placement_students/i);
    expect(migration).not.toMatch(/create table public\.students\b/i);
    expect(migration).not.toContain("PLACEMENT_COORDINATOR");
    expect(roles).not.toContain("PLACEMENT_HEAD");
    expect(roles).not.toContain("PLACEMENT_ADMIN");
    expect(roles).toContain("PLACEMENT_COORDINATOR");
  });

  it("leaves the /placements gateway files intact", () => {
    expect(placementsLayout).toContain('guardModuleRoute("PLACEMENTS")');
    expect(placementsLayout).toContain('module="PLACEMENTS"');
    expect(placementsDashboard).toContain('guardModuleRoute("PLACEMENTS")');
    expect(placementsDashboard).not.toContain('module="PLACEMENTS"');
    expect(placementsDashboard).not.toContain("Placements module is being developed.");
    expect(placementsDashboard).toContain("PlacementStaffSummaryCards");
    expect(placementsDashboard).toContain("StudentPlacementDashboard");
    expect(placementsDashboard).not.toContain("DashboardShell");
    expect(placementsLogin).toContain('module="PLACEMENTS"');
  });
});
