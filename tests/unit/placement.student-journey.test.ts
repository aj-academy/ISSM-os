import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const dashboard = read("src/components/placement/student-placement-dashboard.tsx");
const dashboardPage = read("src/app/(protected)/placements/dashboard/page.tsx");
const drives = read("src/components/placement/student-my-drives-workspace.tsx");
const opportunityDetail = read(
  "src/components/placement/student-opportunity-detail-workspace.tsx",
);
const assessments = read("src/components/placement/student-my-assessments-workspace.tsx");
const selection = read("src/components/placement/student-my-selection-status-workspace.tsx");
const offers = read("src/components/placement/student-my-offers-workspace.tsx");
const journey = read("src/components/placement/student-journey.tsx");
const studentFiles = [
  dashboard,
  dashboardPage,
  drives,
  opportunityDetail,
  assessments,
  selection,
  offers,
  journey,
];

describe("placement UI-4 student journey", () => {
  it("uses the ISSM red, blue and white student palette", () => {
    expect(journey).toContain("#E31E24");
    expect(journey).toContain("#173B67");
    expect(journey).toContain("#102A43");
    expect(journey).toContain("#FFFFFF");
    expect(journey).toContain("#F6F8FB");
    expect(journey).toContain("#EAF2F8");
    expect(journey).toContain("#FDEBEC");
    expect(journey).toContain("#E5E7EB");
    expect(journey).toContain("#64748B");
    expect(dashboard).toContain("Your progress");
    expect(dashboard).not.toMatch(/#22c55e|#8b5cf6|#facc15|#118347/i);
  });

  it("connects dashboard, drives, assessments, selection status, and offers", () => {
    expect(dashboardPage).toContain("StudentPlacementDashboard");
    expect(dashboard).toContain("PLACEMENTS_MY_DRIVES");
    expect(dashboard).toContain("PLACEMENTS_MY_ASSESSMENTS");
    expect(dashboard).toContain("PLACEMENTS_MY_SELECTION_STATUS");
    expect(journey).toContain("StudentJourneyNav");
    expect(journey).toContain("PLACEMENTS_MY_OFFERS");
    expect(drives).toContain('current="my-drives"');
    expect(assessments).toContain("StudentJourneyNav");
    expect(selection).toContain('current="my-selection-status"');
    expect(offers).toContain('current="my-offers"');
  });

  it("uses student-friendly empty states", () => {
    expect(dashboard + drives).toContain(
      "No placement opportunities are available for you right now.",
    );
    expect(dashboard + assessments).toContain("You don't have any placement assessments yet.");
    expect(dashboard + selection).toContain(
      "No updates yet.",
    );
    expect(offers).toContain("No offers available yet.");
  });

  it("keeps registration on the existing student RPC action with confirmation", () => {
    // List cards route into the opportunity detail workspace for Apply / Not interested.
    expect(drives).toContain("${PLACEMENTS_MY_DRIVES}/${row.drive_id}");
    expect(drives).toContain("View Opportunity");
    expect(drives).toContain("is_eligible");
    expect(drives).toContain("Eligible");
    expect(drives).toContain("REGISTERED");
    expect(drives).toContain("Applied");

    expect(opportunityDetail).toContain("respondToPlacementDriveAction");
    expect(opportunityDetail).toContain("applyCompanyFormPlacementDriveAction");
    expect(opportunityDetail).toContain("REGISTERED");
    expect(opportunityDetail).toContain("NOT_INTERESTED");
    expect(opportunityDetail).toContain("StudentConfirmDialog");
    expect(opportunityDetail).toContain("is_eligible");
    expect(opportunityDetail).toContain("Eligible");
    expect(opportunityDetail).toContain("Apply");
    expect(opportunityDetail).toContain("Applied");
    expect(opportunityDetail).toContain("Not interested");
    expect(opportunityDetail).toContain('formData.set("response", response)');
  });

  it("hides unpublished assessment scores and maps outcomes to student labels", () => {
    expect(assessments).toContain("RESULTS_PUBLISHED");
    expect(assessments).toContain("studentAssessmentOutcomeLabel");
    expect(assessments).toContain('row.score == null ? "—" : String(row.score)');
    expect(assessments).not.toContain("Create assessment");
    expect(assessments).not.toContain("bulkImport");
  });

  it("renders actual selection stages as a journey and shows GD group when present", () => {
    expect(selection).toContain("groupByDrive");
    expect(selection).toContain("GROUP_DISCUSSION");
    expect(selection).toContain("gd_group_code");
    expect(selection).toContain("display_name");
    expect(selection).toContain("StageInterviewSection");
    expect(selection).not.toContain("Generate candidates");
  });

  it("does not expose staff controls or other-student data in student UI", () => {
    for (const source of studentFiles) {
      expect(source).not.toContain("Create company");
      expect(source).not.toContain("Create drive");
      expect(source).not.toContain("Mark Present");
      expect(source).not.toContain("canPublish");
      expect(source).not.toContain("register_number");
      expect(source).not.toContain("RECOMMEND_PROGRESS");
      expect(source).not.toContain("overall_rating");
      expect(source).not.toContain("operational_notes");
    }
  });

  it("keeps interview details inside My Selection Status without a My Interviews nav", () => {
    expect(selection).toContain("StageInterviewSection");
    expect(selection).toContain("Join Interview");
    expect(journey).not.toMatch(/My Interviews/i);
    expect(selection).not.toContain("Reschedule");
    expect(selection).not.toContain("useActionState");
  });
});
