import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationsDir = path.resolve(root, "supabase/migrations");
const migrationName =
  "20261120141000_admissions_programme_mappings_service_role_select.sql";
const collegeduniaSeed =
  "20261120140000_admissions_collegedunia_lead_source_seed.sql";
const foundationName = "20260926140100_admissions_lead_source_integrations.sql";

const migration = readFileSync(path.join(migrationsDir, migrationName), "utf8").replace(
  /\r\n/g,
  "\n",
);

describe("programme mappings service_role SELECT migration", () => {
  it("uses a unique version after the Collegedunia seed migration", () => {
    const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
    expect(names).toContain(migrationName);
    expect(names.filter((n) => n.startsWith("20261120141000"))).toEqual([migrationName]);
    expect(migrationName > collegeduniaSeed).toBe(true);
  });

  it("grants only service_role SELECT on programme mappings", () => {
    const sql = migration
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(sql).toContain(
      "grant select on table public.admission_integration_programme_mappings to service_role;",
    );
    expect(sql).not.toMatch(/grant\s+insert\b/i);
    expect(sql).not.toMatch(/grant\s+update\b/i);
    expect(sql).not.toMatch(/grant\s+delete\b/i);
    expect(sql).not.toMatch(/field_mappings/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+anon\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+authenticated\b/i);
    expect(sql.trim().split(/;\s*/).filter(Boolean)).toHaveLength(1);
  });

  it("does not alter RLS, policies, or seed data", () => {
    expect(migration).not.toMatch(/create\s+policy/i);
    expect(migration).not.toMatch(/alter\s+table[\s\S]*row\s+level\s+security/i);
    expect(migration).not.toMatch(/insert\s+into/i);
    expect(migration).not.toContain("ulfpefapjpglqrqbmgxp");
  });

  it("preserves foundation authenticated grants and FORCE RLS", () => {
    const foundation = readFileSync(
      path.join(migrationsDir, foundationName),
      "utf8",
    );
    expect(foundation).toMatch(/force row level security/i);
    expect(foundation).toContain(
      "grant select, insert, update, delete on table public.admission_integration_programme_mappings to authenticated;",
    );
  });
});

describe("intake programme mapping query scoping", () => {
  it("scopes institution_id and integration_id and reports lookup failures", () => {
    const intake = readFileSync(
      path.resolve(root, "src/server/services/admissions/lead-intake.ts"),
      "utf8",
    );
    const mappingBlock = intake.slice(
      intake.indexOf("admission_integration_programme_mappings"),
      intake.indexOf("admission_integration_programme_mappings") + 700,
    );
    expect(mappingBlock).toContain('.eq("institution_id", institutionId)');
    expect(mappingBlock).toContain('.eq("integration_id", input.integrationId)');
    expect(intake).toContain('reason: "MAPPING_LOOKUP_FAILED"');
  });
});
