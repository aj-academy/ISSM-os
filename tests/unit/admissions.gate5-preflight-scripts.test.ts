import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string) {
  return readFileSync(path.resolve(process.cwd(), rel), "utf8");
}

describe("Gate5.1 preflight script contracts", () => {
  const officer = read("scripts/qa/gate5-officer-role-correction.plan.mjs");
  const mywork = read("scripts/qa/gate5-mywork-fixtures.plan.mjs");

  it("officer script scopes a single membership and refuses Production", () => {
    expect(officer).toContain("7d704052-f6b8-479c-8985-35a7b63bede7");
    expect(officer).toContain('fromRole: "ADMISSIONS_ADMIN"');
    expect(officer).toContain('toRole: "COUNSELLOR"');
    expect(officer).toContain("wfjfqrhrvfxhtehipnwv");
    expect(officer).toContain("ulfpefapjpglqrqbmgxp");
    expect(officer).toContain("REFUSED_ENV");
    expect(officer).toContain("update_admissions_staff_membership_role");
    expect(officer).toContain("p_membership_id");
    expect(officer).toContain("p_role_code");
    expect(officer).toContain("MEMBERSHIP_UNEXPECTED_ROLE");
    expect(officer).toContain("--rollback");
    expect(officer).toContain("CONFIRM_QA_OFFICER_ROLE_FIX");
    expect(officer).toContain("CONFIRM_QA_OFFICER_ROLE_ROLLBACK");
    expect(officer).toContain("mutating modes blocked in CI/Vercel/Next runtime");
    expect(officer).not.toMatch(/updateUserById|resetPassword|signUp/);
  });

  it("mywork script is marker-scoped, count-locked, and soft-cleans without DELETE", () => {
    expect(mywork).toContain("GATE5_MYWORK_");
    expect(mywork).toContain("tasks_planned: TASK_PLAN.length");
    expect(mywork).toContain("TASK_PLAN.length !== 17");
    expect(mywork).toContain("FOLLOWUP_PLAN.length !== 3");
    expect(mywork).toContain("wfjfqrhrvfxhtehipnwv");
    expect(mywork).toContain("ulfpefapjpglqrqbmgxp");
    expect(mywork).toContain("soft-cancel");
    expect(mywork).toContain("RETIRED");
    expect(mywork).toContain("tasksToInsert");
    expect(mywork).toContain("fusToInsert");
    expect(mywork).toContain("leads_touched");
    expect(mywork).not.toMatch(/\.from\("admission_leads"\)\s*\.update/);
    expect(mywork).not.toMatch(/auth\.admin|resend|whatsapp\.send|sendEmail/i);
    // Cleanup must not rely on DELETE grants (authenticated has none).
    expect(mywork).not.toMatch(/\.delete\(\)\s*\.like\(/);
    expect(mywork).toContain("mutating modes blocked in CI/Vercel/Next runtime");
  });
});
