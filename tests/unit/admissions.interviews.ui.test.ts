import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const detail = read("src/components/admissions/application-detail.tsx");
const panel = read("src/components/admissions/application-interview-panel.tsx");
const setup = read("src/components/admissions/interview-setup-panel.tsx");
const workspace = read("src/components/admissions/interviews-workspace.tsx");
const detailWorkspace = read("src/components/admissions/interview-detail-workspace.tsx");
const detailPage = read(
  "src/app/(protected)/admissions/applications/[applicationId]/page.tsx",
);
const tabService = read("src/server/services/admissions/application-detail-tab.ts");
const settingsPage = read("src/app/(protected)/admissions/settings/page.tsx");
const interviewsPage = read("src/app/(protected)/admissions/interviews/page.tsx");

describe("admissions interview UI contracts", () => {
  it("shows interview panel on application detail with schedule lifecycle", () => {
    expect(detailPage).toContain("deferTabPanels");
    expect(detailPage).toContain("canScheduleInterviews");
    expect(detailPage).toContain("canManageInterviews");
    expect(tabService).toContain("getApplicationInterviewPanel");
    expect(detail).toContain("ApplicationInterviewPanel");
    expect(panel).toContain("Schedule interview");
    expect(panel).toContain("ADMISSION_INTERVIEW_STATUS_LABELS");
    expect(panel).toContain("scheduling locked");
    expect(panel).toContain("scheduleInterviewAction");
    expect(panel).toContain("Mark no-show");
    expect(panel).not.toMatch(/dummy|mock interview/i);
  });

  it("configures rounds and criteria in settings and lists interviews workspace", () => {
    expect(settingsPage).toContain("InterviewSetupPanel");
    expect(settingsPage).toContain("listInterviewRoundsForOffering");
    expect(settingsPage).toContain("listInterviewCriteriaForRound");
    expect(setup).toContain("Interview rounds");
    expect(setup).toContain("scoring criteria");
    expect(interviewsPage).toContain("AdmissionsInterviewsWorkspace");
    expect(interviewsPage).toContain("listInterviews");
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain("Interviewer");
    expect(workspace).toContain("Round");
    expect(workspace).toContain('label: "Date"');
    expect(workspace).toContain('label: "Time"');
    expect(workspace).toContain("AdmissionsProcessDeskChrome");
    expect(detailWorkspace).toContain("Finalize interview");
    expect(detailWorkspace).toContain("Submit evaluation");
  });
});
