import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canViewOwnPlacementInterviewSchedule,
  canManagePlacementInterviews,
} from "@/server/authz/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/my-selection-status/page.tsx";
const workspacePath = "src/components/placement/student-my-selection-status-workspace.tsx";
const navPath = "src/lib/navigation/module-links.ts";
const journeyPath = "src/components/placement/student-journey.tsx";
const interviewService = read("src/server/services/placement/interviews.ts");
const page = read(pagePath);
const workspace = read(workspacePath);
const nav = read(navPath);
const journey = read(journeyPath);

describe("placement student interview experience (Phase 8 Step 3)", () => {
  it("loads own interview schedule on My Selection Status without a My Interviews nav", () => {
    expect(page).toContain("listStudentOwnPlacementInterviewSchedule");
    expect(page).toContain("listStudentOwnPlacementSelectionStatus");
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]');
    expect(page).toContain("interviewLoadError");
    expect(nav).not.toMatch(/My Interviews/i);
    expect(journey).not.toMatch(/My Interviews/i);
    expect(journey).toContain("My Placement Journey");
    expect(canViewOwnPlacementInterviewSchedule(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementInterviewSchedule(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canManagePlacementInterviews(["STUDENT"])).toBe(false);
  });

  it("associates interviews with P7 stages and keeps company/drive human-readable", () => {
    expect(workspace).toContain("groupInterviewsByStage");
    expect(workspace).toContain("stage_id");
    expect(workspace).toContain("StageInterviewSection");
    expect(workspace).toContain("companyName");
    expect(workspace).toContain("driveTitle");
    expect(workspace).toContain("display_name");
    expect(workspace).toContain("PLACEMENT_SELECTION_STAGE_TYPE_LABELS");
    expect(page).not.toContain("placement_interview_appointments");
    expect(workspace).not.toContain("placement_interview_appointments");
    expect(workspace).not.toContain("placement_interview_panelists");
  });

  it("renders appointment statuses without treating SUPERSEDED as current", () => {
    expect(workspace).toContain('item.status === "SCHEDULED"');
    expect(workspace).toContain("NO_SHOW");
    expect(workspace).toContain('item.status === "SUPERSEDED"');
    expect(workspace).toContain("partitionStageInterviews");
    expect(workspace).toContain("Earlier interview updates");
    expect(workspace).toContain("PlacementInterviewAppointmentStatusBadge");
  });

  it("keeps NO_SHOW factual and does not imply rejection", () => {
    expect(workspace).toContain("interview attendance only");
    expect(workspace).toContain("published stage results");
    expect(workspace).not.toMatch(/Rejected because absent/i);
    expect(workspace).not.toMatch(/you have been rejected/i);
  });

  it("shows mode-specific fields only", () => {
    expect(workspace).toContain('item.mode === "IN_PERSON"');
    expect(workspace).toContain("Venue");
    expect(workspace).toContain('item.mode === "ONLINE"');
    expect(workspace).toContain("Join Interview");
    expect(workspace).toContain("meeting_url");
    expect(workspace).toContain('item.mode === "PHONE"');
    expect(workspace).toContain("Call instructions");
    expect(workspace).toContain("joining_instructions");
  });

  it("never exposes recommendation, ratings, feedback, or panel contacts", () => {
    expect(workspace).not.toContain("recommendation");
    expect(workspace).not.toContain("RECOMMEND_PROGRESS");
    expect(workspace).not.toContain("overall_rating");
    expect(workspace).not.toContain("technical_rating");
    expect(workspace).not.toContain("strengths");
    expect(workspace).not.toContain("concerns");
    expect(workspace).not.toContain('"comments"');
    expect(workspace).not.toContain("panelist");
    expect(workspace).not.toContain("operational_notes");
    expect(workspace).not.toMatch(/panelist\.email|panelist\.phone|interviewer email/i);
    expect(interviewService).toContain("list_own_placement_interview_schedule");
    expect(interviewService).not.toMatch(
      /listStudentOwnPlacementInterviewSchedule[\s\S]*recommendation/,
    );
  });

  it("is read-only for students and preserves published P7 outcome rules", () => {
    expect(workspace).not.toContain("Reschedule");
    expect(workspace).not.toContain("Cancel interview");
    expect(workspace).not.toContain("Mark Present");
    expect(workspace).not.toContain("useActionState");
    expect(workspace).not.toContain("formAction");
    expect(page).not.toContain("student_id");
    expect(workspace).toContain('row.status === "RESULTS_PUBLISHED" || row.status === "CLOSED"');
    expect(workspace).toContain("Pending");
    expect(workspace).toContain("selectionDecisionLabelForStage");
  });

  it("supports multi-stage empty/loading/error patterns and responsive layout", () => {
    expect(workspace).toContain("No interview has been scheduled for this stage.");
    expect(workspace).toContain("INTERVIEW_CAPABLE_STAGE_TYPES");
    expect(workspace).toContain("Unable to load interview schedule");
    expect(workspace).toContain("Unable to load selection status");
    expect(workspace).toContain("Database is not configured");
    expect(workspace).toContain("break-all");
    expect(workspace).toContain("w-full sm:w-auto");
    expect(workspace).toContain("min-w-0");
    expect(workspace).toContain("StudentMetaList");
    expect(workspace).toContain("StudentSurface");
    expect(journey).toContain("break-words");
    expect(workspace).not.toContain("createAcademicYear");
    expect(workspace).not.toContain("AcademicWorkspace");
  });

  it("uses auth-derived student schedule service without client identity input", () => {
    expect(interviewService).toContain('requireRole(["STUDENT"])');
    expect(interviewService).toContain("assertCanViewOwnPlacementInterviewSchedule");
    expect(interviewService).toContain("list_own_placement_interview_schedule");
    expect(interviewService).not.toMatch(
      /listStudentOwnPlacementInterviewSchedule[\s\S]{0,400}studentId/,
    );
    expect(page).not.toContain("searchParams");
    expect(page).not.toContain("studentId");
  });
});
