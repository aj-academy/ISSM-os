import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const migrationName =
  "20261130184500_service_role_faculty_profiles_and_offerings_grants.sql";
const migration = readFileSync(path.join(migrationsDir, migrationName), "utf8").replace(
  /\r\n/g,
  "\n",
);

describe("service_role faculty_profiles and offerings grants migration", () => {
  it("uses a unique version after the student invite lease migration", () => {
    const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
    expect(names).toContain(migrationName);
    const samePrefix = names.filter((name) => name.startsWith("20261130184500"));
    expect(samePrefix).toEqual([migrationName]);
    expect(migrationName > "20261126170000_student_auth_invite_leases.sql").toBe(true);
    expect(migrationName > "20261130153000_admissions_lead_created_by_import_backfill.sql").toBe(
      true,
    );
  });

  it("grants only the demonstrated service_role privileges", () => {
    expect(migration).toContain(
      "grant select, insert, update on table public.faculty_profiles to service_role;",
    );
    expect(migration).toContain(
      "grant select on table public.admission_program_offerings to service_role;",
    );
    expect(migration).not.toMatch(
      /grant\s+delete\s+on\s+table\s+public\.faculty_profiles/i,
    );
    expect(migration).not.toMatch(
      /grant\s+(insert|update|delete)\s+on\s+table\s+public\.admission_program_offerings/i,
    );
    const grantLines = migration
      .split(/\n/)
      .map((line) => line.trim())
      .filter((line) => /^grant\b/i.test(line));
    expect(grantLines.every((line) => /\bto\s+service_role\s*;?\s*$/i.test(line))).toBe(true);
    expect(grantLines.some((line) => /\bto\s+(anon|authenticated|public)\b/i.test(line))).toBe(
      false,
    );
  });

  it("does not alter RLS, create SECURITY DEFINER functions, or seed data", () => {
    expect(migration).not.toMatch(/create\s+or\s+replace\s+function/i);
    expect(migration).not.toMatch(/^\s*[^-\n].*security\s+definer/im);
    expect(migration).not.toMatch(/enable\s+row\s+level\s+security/i);
    expect(migration).not.toMatch(/create\s+policy/i);
    expect(migration).not.toMatch(/insert\s+into\s+public\./i);
    expect(migration).not.toContain("wfjfqrhrvfxhtehipnwv");
    expect(migration).not.toContain("ulfpefapjpglqrqbmgxp");
  });

  it("documents that table grants still depend on application authorization", () => {
    expect(migration).toMatch(/requireAcademicAdmin|application authorization|application code/i);
    expect(migration).toMatch(/SUPABASE_SECRET_KEY/);
    expect(migration).toMatch(/42501/);
  });
});
