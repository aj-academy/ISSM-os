import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/20261024120000_admissions_r1_progression.sql",
  ),
  "utf8",
);

describe("R1 progression migration", () => {
  it("copies MET evidence inside the database and does not grant updates", () => {
    expect(migration).toContain("new.evidence_score := v_attempt.score");
    expect(migration).toContain("new.evidence_submitted_at := v_attempt.submitted_at");
    expect(migration).toContain("v_attempt.percentage < v_test.pass_mark");
    expect(migration).toContain("status in ('SCHEDULED', 'IN_PROGRESS')");
    expect(migration).toContain("PENDING_REVIEW");
    expect(migration).toContain("is_admissions_r1_admin()");
    expect(migration).toContain("is_admissions_r1_closer()");
    expect(migration).not.toContain("grant update");
    expect(migration).not.toContain("grant delete");
    expect(migration).toContain("institution_id = public.current_app_user_institution_id()");
    expect(migration).toContain("admission_r1_decision_events");
  });
});
