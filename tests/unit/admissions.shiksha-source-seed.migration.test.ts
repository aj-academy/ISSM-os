import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../..");
const MIGRATION = join(
  ROOT,
  "supabase/migrations/20261130120000_admissions_shiksha_lead_source_seed.sql",
);

describe("Shiksha lead source seed migration", () => {
  it("seeds SHIKSHA as PARTNER without destructive statements", () => {
    const sql = readFileSync(MIGRATION, "utf8");
    expect(sql).toContain("SHIKSHA");
    expect(sql).toContain("PARTNER");
    expect(sql).toMatch(/insert\s+into\s+public\.admission_lead_sources/i);
    expect(sql).not.toMatch(/\bdrop\s+table\b/i);
    expect(sql).not.toMatch(/\bdelete\s+from\b/i);
    expect(sql).not.toMatch(/\btruncate\b/i);
  });
});
