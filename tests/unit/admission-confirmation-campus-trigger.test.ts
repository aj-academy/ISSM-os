import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(rel: string) {
  return readFileSync(join(root, rel), "utf8");
}

describe("admission confirmation campus trigger enablement", () => {
  it("ships a forward migration that re-enables the destination campus trigger", () => {
    const sql = read(
      "supabase/migrations/20261101160000_enable_admission_confirmation_campus_trigger.sql",
    );
    expect(sql).toMatch(
      /enable trigger admission_confirmations_require_application_campus/i,
    );
    expect(sql).toContain("admission_confirmations");
  });

  it("fixes enrolment update to avoid missing updated_by column", () => {
    const sql = read(
      "supabase/migrations/20261101170000_fix_update_confirmed_univ_enrolment_cols.sql",
    );
    expect(sql).toContain("update_confirmed_student_awarding_university");
    expect(sql).toContain("student_academic_enrolments");
    expect(sql).not.toMatch(
      /update public\.student_academic_enrolments[\s\S]*updated_by\s*=/,
    );
  });
});
