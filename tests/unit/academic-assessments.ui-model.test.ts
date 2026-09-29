import { describe, expect, it } from "vitest";
import {
  ADMIN_ASSESSMENTS_PATH,
  ASSESSMENT_ACTION_LABELS,
  assessmentActionHref,
  assessmentListHref,
  assessmentRowActions,
  assessmentStudentVisibilityLabel,
  assessmentTypeLabel,
  availableAssessmentMutations,
  canCreateAssessment,
  EMPTY_ASSESSMENT_FILTERS,
  formatAssessmentMaximumMarks,
  hasActiveAssessmentFilters,
  parseAssessmentDialogAction,
  parseAssessmentListFilters,
  summarizeAssessments,
} from "@/lib/academic/assessment-ui";
import {
  ACADEMIC_ASSESSMENT_STATUSES,
  ACADEMIC_ASSESSMENT_TYPES,
} from "@/types/academic-assessments";

const PROGRAMME = "11111111-1111-4111-8111-111111111111";
const ROLES = ["ACADEMIC_ADMIN", "FACULTY_COORDINATOR"] as const;

describe("Assessment type labels", () => {
  it("AUI-01 uses exactly the seven approved labels", () => {
    expect(ACADEMIC_ASSESSMENT_TYPES.map(assessmentTypeLabel)).toEqual([
      "Internal Test",
      "Assignment",
      "Quiz",
      "Practical",
      "Project",
      "Model Exam",
      "Semester Exam",
    ]);
  });
});

describe("Lifecycle-derived row actions", () => {
  it.each(ROLES)("AUI-02 DRAFT offers View, Edit, Schedule, Cancel (%s)", (role) => {
    expect(assessmentRowActions("DRAFT", role).map((a) => ASSESSMENT_ACTION_LABELS[a])).toEqual([
      "View",
      "Edit",
      "Schedule",
      "Cancel",
    ]);
  });

  it.each(ROLES)("AUI-03 SCHEDULED offers View, Reschedule, Complete, Cancel (%s)", (role) => {
    expect(assessmentRowActions("SCHEDULED", role).map((a) => ASSESSMENT_ACTION_LABELS[a])).toEqual([
      "View",
      "Reschedule",
      "Complete",
      "Cancel",
    ]);
  });

  it.each(ROLES)("AUI-04 COMPLETED and CANCELLED are view-only (%s)", (role) => {
    expect(assessmentRowActions("COMPLETED", role)).toEqual(["VIEW"]);
    expect(assessmentRowActions("CANCELLED", role)).toEqual(["VIEW"]);
    expect(availableAssessmentMutations("COMPLETED", role)).toEqual([]);
    expect(availableAssessmentMutations("CANCELLED", role)).toEqual([]);
  });

  it("AUI-05 no status ever offers a delete action", () => {
    const labels = Object.values(ASSESSMENT_ACTION_LABELS).map((label) => label.toLowerCase());
    expect(labels).not.toContain("delete");
    for (const status of ACADEMIC_ASSESSMENT_STATUSES) {
      for (const role of ROLES) {
        expect(assessmentRowActions(status, role).join(",")).not.toMatch(/DELETE/i);
      }
    }
  });

  it("AUI-06 Faculty never gets Cancel, matching the role matrix", () => {
    expect(availableAssessmentMutations("DRAFT", "FACULTY")).not.toContain("CANCEL");
    expect(availableAssessmentMutations("SCHEDULED", "FACULTY")).not.toContain("CANCEL");
  });

  it("AUI-07 Admin and Coordinator may create", () => {
    expect(canCreateAssessment("ACADEMIC_ADMIN")).toBe(true);
    expect(canCreateAssessment("FACULTY_COORDINATOR")).toBe(true);
  });

  it("AUI-08 action hrefs target the detail page, never a delete route", () => {
    const id = "22222222-2222-4222-8222-222222222222";
    expect(assessmentActionHref(ADMIN_ASSESSMENTS_PATH, id, "VIEW")).toBe(`${ADMIN_ASSESSMENTS_PATH}/${id}`);
    expect(assessmentActionHref(ADMIN_ASSESSMENTS_PATH, id, "UPDATE_DRAFT")).toBe(
      `${ADMIN_ASSESSMENTS_PATH}/${id}?mode=edit`,
    );
    expect(assessmentActionHref(ADMIN_ASSESSMENTS_PATH, id, "CANCEL")).toBe(
      `${ADMIN_ASSESSMENTS_PATH}/${id}?action=cancel`,
    );
    expect(parseAssessmentDialogAction("reschedule")).toBe("RESCHEDULE");
    expect(parseAssessmentDialogAction("delete")).toBeNull();
    expect(parseAssessmentDialogAction(undefined)).toBeNull();
  });
});

describe("Summary counts", () => {
  it("AUI-09 counts by status and upcoming scheduled", () => {
    const now = "2026-10-01T00:00:00.000Z";
    const summary = summarizeAssessments(
      [
        { status: "DRAFT", startsAt: "2026-10-05T04:00:00.000Z" },
        { status: "SCHEDULED", startsAt: "2026-10-05T04:00:00.000Z" },
        { status: "SCHEDULED", startsAt: "2026-09-20T04:00:00.000Z" },
        { status: "COMPLETED", startsAt: "2026-09-10T04:00:00.000Z" },
        { status: "CANCELLED", startsAt: "2026-09-12T04:00:00.000Z" },
      ],
      now,
    );
    expect(summary).toEqual({
      total: 5,
      draft: 1,
      scheduled: 2,
      upcoming: 1,
      completionPending: 1,
      completed: 1,
      cancelled: 1,
    });
  });
});

describe("Formatting", () => {
  it("AUI-10 maximum marks show at most two decimals", () => {
    expect(formatAssessmentMaximumMarks(100)).toBe("100");
    expect(formatAssessmentMaximumMarks(12.5)).toBe("12.5");
    expect(formatAssessmentMaximumMarks(0.29)).toBe("0.29");
    expect(formatAssessmentMaximumMarks(Number.NaN)).toBe("—");
  });

  it("AUI-11 student visibility follows student_visible_at", () => {
    expect(assessmentStudentVisibilityLabel({ status: "DRAFT", studentVisibleAt: null })).toMatch(
      /Hidden from students until scheduled/,
    );
    expect(
      assessmentStudentVisibilityLabel({ status: "CANCELLED", studentVisibleAt: null }),
    ).toMatch(/cancelled before scheduling/);
    expect(
      assessmentStudentVisibilityLabel({
        status: "CANCELLED",
        studentVisibleAt: "2026-10-01T00:00:00.000Z",
      }),
    ).toBe("Visible to students");
  });
});

describe("List filters", () => {
  it("AUI-12 parses valid filters and drops malformed values", () => {
    const { filters, error } = parseAssessmentListFilters({
      q: "  unit test  ",
      status: "SCHEDULED",
      type: "QUIZ",
      programmeId: PROGRAMME,
      batchId: "not-a-uuid",
      from: "2026-10-01",
      to: "2026-10-31",
      page: "2",
    });
    expect(error).toBeNull();
    expect(filters).toMatchObject({
      search: "unit test",
      status: "SCHEDULED",
      assessmentType: "QUIZ",
      programmeId: PROGRAMME,
      batchId: "",
      fromDate: "2026-10-01",
      toDate: "2026-10-31",
      page: 2,
    });
  });

  it("AUI-13 rejects unknown status/type and invalid dates", () => {
    const { filters } = parseAssessmentListFilters({
      status: "ARCHIVED",
      type: "VIVA",
      from: "2026-02-30",
      page: "-4",
    });
    expect(filters.status).toBe("");
    expect(filters.assessmentType).toBe("");
    expect(filters.fromDate).toBe("");
    expect(filters.page).toBe(1);
  });

  it("AUI-14 flags an inverted date range", () => {
    expect(parseAssessmentListFilters({ from: "2026-10-31", to: "2026-10-01" }).error).toMatch(
      /From date cannot be after/,
    );
  });

  it("AUI-15 builds query hrefs and detects active filters", () => {
    expect(assessmentListHref(ADMIN_ASSESSMENTS_PATH, EMPTY_ASSESSMENT_FILTERS)).toBe(ADMIN_ASSESSMENTS_PATH);
    expect(hasActiveAssessmentFilters(EMPTY_ASSESSMENT_FILTERS)).toBe(false);
    const filters = { ...EMPTY_ASSESSMENT_FILTERS, status: "DRAFT" as const, programmeId: PROGRAMME };
    expect(hasActiveAssessmentFilters(filters)).toBe(true);
    expect(assessmentListHref(ADMIN_ASSESSMENTS_PATH, filters, { page: 3 })).toBe(
      `${ADMIN_ASSESSMENTS_PATH}?status=DRAFT&programmeId=${PROGRAMME}&page=3`,
    );
  });
});
