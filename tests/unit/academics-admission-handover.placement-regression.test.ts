import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("academics admissions handover placement regression", () => {
  it("keeps Placement on canonical student_profiles.id and does not create a placement student master", () => {
    const migration = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261010120000_academics_admission_handover_auth_bridge.sql",
      ),
      "utf8",
    );
    const service = readFileSync(
      path.resolve(
        process.cwd(),
        "src/server/services/academic-mapping/admissions-handover.ts",
      ),
      "utf8",
    );
    expect(migration).toContain("student_profiles");
    expect(migration).toContain("student_academic_enrolments");
    expect(migration).not.toMatch(/placement_student/i);
    expect(migration).not.toMatch(/insert into public\.placement_/i);
    expect(service).toContain("studentProfileId");
    expect(service).not.toContain("placement_");
  });
});
