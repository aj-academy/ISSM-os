import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationsDir = path.resolve(root, "supabase/migrations");
const migrationName =
  "20261120142000_admissions_lead_source_attributions_service_role_grants.sql";
const priorMappingGrant =
  "20261120141000_admissions_programme_mappings_service_role_select.sql";
const priorSeed = "20261120140000_admissions_collegedunia_lead_source_seed.sql";
const foundationName =
  "20261003180000_admissions_lead_source_master_attribution.sql";
const duplicateFoundation =
  "20261003210000_admissions_closing_source_duplicate_inbox.sql";

const migration = readFileSync(path.join(migrationsDir, migrationName), "utf8").replace(
  /\r\n/g,
  "\n",
);

function activeSql(sql: string) {
  return sql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
}

describe("lead source attributions service_role grants migration", () => {
  it("uses a unique version after the two already-applied Collegedunia QA migrations", () => {
    const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
    expect(names).toContain(priorSeed);
    expect(names).toContain(priorMappingGrant);
    expect(names).toContain(migrationName);
    expect(names.filter((n) => n.startsWith("20261120142000"))).toEqual([migrationName]);
    expect(migrationName > priorMappingGrant).toBe(true);
    expect(migrationName > priorSeed).toBe(true);
  });

  it("grants only the privileges required by service-role intake paths", () => {
    const sql = activeSql(migration);
    // Attributions: SELECT (lookup) + INSERT (new) + UPDATE (re-touch) are all required.
    expect(sql).toContain(
      "grant select, insert, update on table public.admission_lead_source_attributions to service_role;",
    );
    // Duplicate inbox: INSERT + SELECT for insert().select('id'); no service_role UPDATE.
    expect(sql).toContain(
      "grant select, insert on table public.admission_lead_duplicate_submissions to service_role;",
    );
    expect(sql).not.toMatch(
      /grant\s+select,\s*insert,\s*update\s+on\s+table\s+public\.admission_lead_duplicate_submissions/i,
    );
    expect(sql).not.toMatch(/grant\s+delete\b/i);
    expect(sql).not.toMatch(/\b(alter|drop|truncate|create)\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+anon\b/i);
    expect(sql).not.toMatch(/grant[\s\S]*\bto\s+authenticated\b/i);
    expect(sql.trim().split(/;\s*/).filter(Boolean)).toHaveLength(2);
  });

  it("is additive, non-destructive, and safe to re-run (GRANT only)", () => {
    expect(migration).not.toMatch(/create\s+policy/i);
    expect(migration).not.toMatch(/alter\s+table[\s\S]*row\s+level\s+security/i);
    expect(migration).not.toMatch(/insert\s+into/i);
    expect(migration).not.toMatch(/update\s+public\.admission_leads/i);
    expect(migration).not.toMatch(/delete\s+from/i);
    expect(migration).not.toContain("ulfpefapjpglqrqbmgxp");
    expect(migration).toMatch(/Idempotent:\s*repeated GRANT/i);
  });

  it("preserves foundation authenticated grants and FORCE RLS", () => {
    const foundation = readFileSync(path.join(migrationsDir, foundationName), "utf8");
    expect(foundation).toMatch(/force row level security/i);
    expect(foundation).toContain(
      "grant select, insert, update on table public.admission_lead_source_attributions to authenticated;",
    );
    expect(foundation).not.toMatch(
      /grant[\s\S]*admission_lead_source_attributions[\s\S]*service_role/i,
    );

    const dupFoundation = readFileSync(
      path.join(migrationsDir, duplicateFoundation),
      "utf8",
    );
    expect(dupFoundation).toMatch(/force row level security/i);
    expect(dupFoundation).toContain(
      "grant select, insert, update on table public.admission_lead_duplicate_submissions to authenticated;",
    );
    expect(dupFoundation).not.toMatch(
      /grant[\s\S]*admission_lead_duplicate_submissions[\s\S]*service_role/i,
    );
  });

  it("does not rewrite or depend on the already-applied seed / mapping-grant migrations", () => {
    expect(activeSql(migration)).not.toContain("admission_lead_sources");
    expect(activeSql(migration)).not.toContain("admission_integration_programme_mappings");
    expect(activeSql(migration)).not.toContain("COLLEGEDUNIA");
  });
});

describe("intake source attribution wiring for Collegedunia / partners", () => {
  it("attributes CREATED leads and sets primary_source_id via service-role path", () => {
    const engine = readFileSync(
      path.resolve(root, "src/server/services/admissions/intake/engine.ts"),
      "utf8",
    );
    const sources = readFileSync(
      path.resolve(root, "src/server/services/admissions/lead-sources.ts"),
      "utf8",
    );
    const collegedunia = readFileSync(
      path.resolve(root, "src/server/services/admissions/providers/collegedunia.ts"),
      "utf8",
    );

    expect(engine).toContain("attributeIntakeSource");
    expect(engine).toContain("recordLeadSourceAttribution");
    expect(engine).toContain("resolveSourceByCodeOrId");
    expect(engine).toContain("isDuplicate: false");
    expect(engine).toContain("Intake source attribution skipped");

    expect(sources).toContain("createServiceRoleClient");
    expect(sources).toContain("primary_source_id: source.id");
    expect(sources).toContain("const isPrimary = !primaryExisting");
    expect(sources).toContain("recordLeadSourceAttribution insert failed");
    // Tenant filters on every attribution DML.
    expect(sources).toMatch(
      /\.from\("admission_lead_source_attributions"\)[\s\S]*?\.eq\("institution_id", input\.institutionId\)/,
    );
    expect(sources).toMatch(
      /\.update\(\{[\s\S]*primary_source_id: source\.id[\s\S]*\}\)[\s\S]*?\.eq\("institution_id", input\.institutionId\)/,
    );

    expect(collegedunia).toContain("source: COLLEGEDUNIA_DEFAULT_SOURCE");
    expect(collegedunia).toContain("processAdmissionLeadIntake");
  });

  it("records duplicate attribution + inbox against existing lead without creating a second lead", () => {
    const engine = readFileSync(
      path.resolve(root, "src/server/services/admissions/intake/engine.ts"),
      "utf8",
    );
    const dupBlockStart = engine.indexOf("isDuplicate: true");
    expect(dupBlockStart).toBeGreaterThan(-1);
    const window = engine.slice(Math.max(0, dupBlockStart - 1200), dupBlockStart + 200);
    expect(window).toContain("attributeIntakeSource");
    expect(engine).toContain("recordDuplicateSubmission");
  });
});

describe("duplicate inbox service-role privilege necessity and tenant isolation", () => {
  const inbox = readFileSync(
    path.resolve(root, "src/server/services/admissions/lead-duplicate-inbox.ts"),
    "utf8",
  );
  const importChunks = readFileSync(
    path.resolve(root, "src/server/services/admissions/lead-import-chunks.ts"),
    "utf8",
  );

  it("requires SELECT+INSERT for service-role write path; UPDATE stays authenticated", () => {
    // Service-role writer: insert + select returning id.
    expect(inbox).toContain("createServiceRoleClient");
    expect(inbox).toMatch(
      /createServiceRoleClient\(\);[\s\S]*?\.from\("admission_lead_duplicate_submissions"\)[\s\S]*?\.insert\(payload\)[\s\S]*?\.select\("id"\)/,
    );
    // Staff resolve path updates via authenticated client only.
    expect(inbox).toMatch(
      /createAuthenticatedServerClient\(\);[\s\S]*?\.from\("admission_lead_duplicate_submissions"\)[\s\S]*?\.update\(/,
    );
    // Import path also inserts via service role without update.
    expect(importChunks).toMatch(
      /admission_lead_duplicate_submissions"\)\.insert\(/,
    );
  });

  it("scopes service-role and authenticated duplicate inbox queries by institution_id", () => {
    expect(inbox).toContain("institution_id: input.institutionId");
    expect(inbox).toMatch(
      /\.from\("admission_lead_duplicate_submissions"\)[\s\S]*?\.eq\("institution_id", ctx\.session\.user\.institution_id\)/,
    );
    expect(inbox).toMatch(
      /\.update\(\{[\s\S]*?\}\)[\s\S]*?\.eq\("institution_id", ctx\.session\.user\.institution_id\)/,
    );
    expect(importChunks).toContain("institution_id: batch.institution_id");
  });

  it("treats missing privileges as hard failures (unique conflict excluded)", () => {
    expect(inbox).toContain('if (error.code === "23505") return { id: null as string | null, created: false }');
    expect(inbox).toContain('throw new AppError("INTERNAL_ERROR")');
    expect(importChunks).toContain("Duplicate inbox insert failed for preview row");
  });
});
