import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION = path.resolve(
  process.cwd(),
  "supabase/migrations/20261111160000_hr_vendor_company_map_institution_campus_fk.sql",
);

describe("HR vendor company map institution/campus FK migration", () => {
  const sql = readFileSync(MIGRATION, "utf8");

  it("adds campuses (institution_id, id) uniqueness for composite FK target", () => {
    expect(sql).toMatch(/campuses_institution_id_id_uidx/);
    expect(sql).toMatch(/unique\s*\(\s*institution_id\s*,\s*id\s*\)/i);
  });

  it("replaces campus_id-only FK with institution-scoped composite FK", () => {
    expect(sql).toMatch(/hr_attendance_vendor_company_maps_institution_campus_fkey/);
    expect(sql).toMatch(
      /foreign key\s*\(\s*institution_id\s*,\s*campus_id\s*\)\s*references\s+public\.campuses\s*\(\s*institution_id\s*,\s*id\s*\)/i,
    );
    expect(sql).toMatch(/drop constraint if exists hr_attendance_vendor_company_maps_campus_id_fkey/i);
  });

  it("documents rollback without applying to shared QA/Production by default", () => {
    expect(sql).toMatch(/Rollback:/i);
    expect(sql).toMatch(/Do not apply to shared QA or Production/i);
  });
});
