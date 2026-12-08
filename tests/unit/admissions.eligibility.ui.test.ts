import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const detail = read("src/components/admissions/application-detail.tsx");
const eligibility = read("src/components/admissions/application-eligibility-panel.tsx");
const assessment = read("src/components/admissions/application-assessment-panel.tsx");
const setup = read("src/components/admissions/eligibility-assessment-setup-panel.tsx");
const detailPage = read("src/app/(protected)/admissions/applications/[applicationId]/page.tsx");
const tabService = read("src/server/services/admissions/application-detail-tab.ts");
const settingsPage = read("src/app/(protected)/admissions/settings/page.tsx");

describe("admissions eligibility + assessment UI contracts", () => {
  it("shows eligibility and assessment panels on application detail", () => {
    expect(detailPage).toContain("deferTabPanels");
    expect(detailPage).toContain("canReviewEligibility");
    expect(tabService).toContain("getEligibilityReview");
    expect(tabService).toContain("getApplicationAssessmentPanel");
    expect(detail).toContain("ApplicationEligibilityPanel");
    expect(detail).toContain("ApplicationAssessmentPanel");
    expect(eligibility).toContain("Start eligibility review");
    expect(eligibility).toContain("ADMISSION_ELIGIBILITY_REVIEW_STATUS_LABELS");
    expect(eligibility).toContain("Finalize decision");
    expect(eligibility).toContain("Conditions");
    expect(eligibility).toContain("Decision reason");
    expect(assessment).toContain("Schedule attempt");
    expect(assessment).toContain("Record result");
    expect(assessment).toContain("Mark no-show");
    expect(eligibility).not.toMatch(/dummy|mock eligibility/i);
  });

  it("configures eligibility rules and assessments in settings", () => {
    expect(settingsPage).toContain("EligibilityAssessmentSetupPanel");
    expect(settingsPage).toContain("listEligibilityRulesForOffering");
    expect(settingsPage).toContain("listAssessmentDefinitions");
    expect(setup).toContain("Eligibility rules");
    expect(setup).toContain("Assessment definitions");
    expect(setup).toContain("Programme assessment mapping");
  });
});
