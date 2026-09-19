import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const HINT = "placement_companies!placement_drives_company_id_fkey";
const AMBIGUOUS = /placement_companies\((?:company_code,\s*)?company_name\)/;

describe("placement drive company embed disambiguation", () => {
  it("hints the company_id FK wherever drives embed placement_companies", () => {
    const files = [
      "src/server/services/placement/drives.ts",
      "src/server/services/placement/eligibility.ts",
      "src/server/services/placement/registrations.ts",
      "src/server/services/placement/attendance.ts",
      "src/server/services/placement/assessments.ts",
      "src/server/services/placement/selection-stages.ts",
    ];
    for (const file of files) {
      const source = read(file);
      expect(source, file).toContain(HINT);
      expect(source, file).not.toMatch(AMBIGUOUS);
    }
  });

  it("keeps both company FKs in the drives migration (app disambiguates; schema unchanged)", () => {
    const migration = read("supabase/migrations/20260916120000_placements_drives.sql");
    expect(migration).toContain("company_id uuid not null references public.placement_companies");
    expect(migration).toContain("placement_drives_company_institution_fkey");
  });
});
