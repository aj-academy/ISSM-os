import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/20261024150000_admissions_r1_progression.sql",
  ),
  "utf8",
);

const repair = readFileSync(
  path.join(
    process.cwd(),
    "supabase/migrations/20261025130000_admissions_r1_required_assessment_enforcement.sql",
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

  it("rejects an R1 completion while any required programme assessment is unmet", () => {
    expect(repair).toContain("admission_required_assessments_satisfied");
    expect(repair).toContain("requirement_level = 'REQUIRED'");
    expect(repair).toContain("attempt_status = 'COMPLETED'");
    expect(repair).toContain("order by attempt.attempt_number desc");
    expect(repair).toContain("v_attempt.score < v_attempt.pass_marks");
    expect(repair).toContain("v_attempt.applicant_id is distinct from v_app.applicant_id");
    expect(repair).toContain("required programme assessments are not all passed");
    expect(repair).toContain("assessment pass evidence is stale");
    expect(repair).not.toContain("grant update");
    expect(repair).not.toContain("grant delete");
    const metCheck = repair.indexOf("if new.basis = 'MET_PASS' then");
    const metReturn = repair.indexOf("return new;", metCheck);
    expect(repair.indexOf("admission_required_assessments_satisfied", metCheck)).toBeLessThan(
      metReturn,
    );
    const legacyCheck = repair.indexOf("if new.basis = 'LEGACY_ASSESSMENT_PASS' then");
    const legacyReturn = repair.indexOf("return new;", legacyCheck);
    expect(repair.indexOf("admission_required_assessments_satisfied", legacyCheck)).toBeLessThan(
      legacyReturn,
    );
  });

  it("keeps one version per file and runs progression before enforcement", () => {
    const files = readdirSync(path.join(process.cwd(), "supabase/migrations")).filter((name) =>
      name.endsWith(".sql"),
    );
    const versions = files.map((name) => name.slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
    const progression = "20261024150000_admissions_r1_progression.sql";
    const enforcement = "20261025130000_admissions_r1_required_assessment_enforcement.sql";
    expect(files).toContain(progression);
    expect(files).toContain(enforcement);
    expect(files).not.toContain("20261025120000_admissions_r1_required_assessment_enforcement.sql");
    expect(progression < enforcement).toBe(true);
  });
});
