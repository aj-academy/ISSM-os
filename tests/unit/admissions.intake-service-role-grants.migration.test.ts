import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const migrationName = "20261030180000_admissions_intake_service_role_grants.sql";
const migration = readFileSync(path.join(migrationsDir, migrationName), "utf8").replace(
  /\r\n/g,
  "\n",
);

describe("admissions intake service_role grants migration", () => {
  it("uses a unique version after monitoring and placement migration slots", () => {
    const names = readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));
    expect(names).toContain(migrationName);
    const samePrefix = names.filter((name) => name.startsWith("20261030180000"));
    expect(samePrefix).toEqual([migrationName]);
    // Must sort after origin/main tip migrations through 20261029120000.
    expect(migrationName > "20261029120000_academics_intake_unlinked_pending.sql").toBe(true);
    // Must not reuse Assessment Center monitoring (#286) or placement (#276) versions.
    expect(migrationName.startsWith("20261030120000")).toBe(false);
    expect(migrationName.startsWith("20261030130000")).toBe(false);
    expect(migrationName.startsWith("20261030140000")).toBe(false);
    expect(migrationName.startsWith("20261030150000")).toBe(false);
    expect(migrationName.startsWith("20261030160000")).toBe(false);
    expect(migrationName.startsWith("20261030170000")).toBe(false);
    expect(migrationName > "20261030170000_placement_opportunity_list_read_only.sql").toBe(true);
  });

  it("grants only the demonstrated New Lead service_role privileges", () => {
    expect(migration).toContain(
      "grant execute on function public.admissions_intake_resolve_and_create_lead(",
    );
    expect(migration).toContain(
      "uuid, text, text, text, text, text, uuid, uuid, text, text, text, text, text, timestamptz",
    );
    expect(migration).toContain(") to service_role;");
    expect(migration).toContain(
      "grant select, update on table public.admission_leads to service_role;",
    );
    expect(migration).toContain(
      "grant select on table public.admission_lead_sources to service_role;",
    );
    expect(migration).not.toMatch(/grant\s+insert\s+on\s+table\s+public\.admission_leads/i);
    expect(migration).not.toMatch(/grant[\s\S]*\bto\s+anon\b/i);
    expect(migration).not.toMatch(/grant[\s\S]*\bto\s+authenticated\b/i);
  });

  it("does not alter RLS, the RPC body, or seed lead sources", () => {
    expect(migration).not.toMatch(
      /create\s+or\s+replace\s+function\s+public\.admissions_intake_resolve_and_create_lead/i,
    );
    expect(migration).not.toMatch(
      /alter\s+table\s+public\.admission_leads\s+enable\s+row\s+level\s+security/i,
    );
    expect(migration).not.toMatch(/create\s+policy/i);
    expect(migration).not.toMatch(/insert\s+into\s+public\.admission_lead_sources/i);
    expect(migration).not.toContain("'OTHER'");
    expect(migration).not.toContain("issm_pr278_qa_apply_state");
    expect(migration).not.toContain("6131c818-b55b-4ca1-9c48-0d885c32bc8d");
    expect(migration).not.toContain("wfjfqrhrvfxhtehipnwv");
  });

  it("documents that EXECUTE still depends on application institution authorization", () => {
    expect(migration).toMatch(/p_institution_id/i);
    expect(migration).toMatch(/application code/i);
    expect(migration).toMatch(/SUPABASE_SECRET_KEY/);
  });
});
