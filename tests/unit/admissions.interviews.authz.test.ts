import { describe, expect, it } from "vitest";
import {
  assertCanEvaluateAssignedAdmissionsInterviews,
  assertCanManageAdmissionsInterviews,
  assertCanScheduleAdmissionsInterviews,
  canEvaluateAssignedAdmissionsInterviews,
  canManageAdmissionsInterviews,
  canScheduleAdmissionsInterviews,
} from "@/lib/admissions/access";
import {
  admissionInterviewFinalizeSchema,
  admissionInterviewScheduleSchema,
} from "@/lib/validation/admissions";
import { AppError } from "@/lib/errors/app-error";
import {
  ADMISSIONS_INTERVIEW_MANAGER_ROLES,
  isAdmissionsPanelMemberRole,
  isEligibilityGateOpenForInterview,
} from "@/types/admissions";

const UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const UUID2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const UUID3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("admissions interview authz and validation", () => {
  it("separates manager, scheduler and assigned panel evaluator capabilities", () => {
    expect(canManageAdmissionsInterviews(["STUDENT"], true, [], "PANEL_MEMBER")).toBe(false);
    expect(canScheduleAdmissionsInterviews(["STUDENT"], true, [], "PANEL_MEMBER")).toBe(false);
    expect(
      canEvaluateAssignedAdmissionsInterviews(["STUDENT"], true, [], "PANEL_MEMBER"),
    ).toBe(true);

    expect(canManageAdmissionsInterviews(["STUDENT"], true, [], "COUNSELLOR")).toBe(false);
    expect(canScheduleAdmissionsInterviews(["STUDENT"], true, [], "COUNSELLOR")).toBe(true);
    expect(
      canEvaluateAssignedAdmissionsInterviews(["STUDENT"], true, [], "COUNSELLOR"),
    ).toBe(false);

    expect(canManageAdmissionsInterviews(["STUDENT"], true, [], "ADMISSIONS_MANAGER")).toBe(
      true,
    );
    expect(canScheduleAdmissionsInterviews(["STUDENT"], true, [], "ADMISSIONS_MANAGER")).toBe(
      true,
    );
    expect(
      canEvaluateAssignedAdmissionsInterviews(["STUDENT"], true, [], "ADMISSIONS_MANAGER"),
    ).toBe(true);

    expect(ADMISSIONS_INTERVIEW_MANAGER_ROLES).toContain("ADMISSIONS_MANAGER");
    expect(isAdmissionsPanelMemberRole("PANEL_MEMBER")).toBe(true);
    expect(() => assertCanManageAdmissionsInterviews(false)).toThrow(AppError);
    expect(() => assertCanScheduleAdmissionsInterviews(false)).toThrow(AppError);
    expect(() => assertCanEvaluateAssignedAdmissionsInterviews(false)).toThrow(AppError);
  });

  it("validates schedule and finalize payloads and eligibility gate", () => {
    expect(
      admissionInterviewScheduleSchema.safeParse({
        applicationId: UUID,
        interviewRoundId: UUID2,
        scheduledAt: "2026-10-01T10:00",
        mode: "OFFLINE",
        venue: "Block A Room 12",
        panelUserIds: [UUID3],
      }).success,
    ).toBe(true);
    expect(
      admissionInterviewScheduleSchema.safeParse({
        applicationId: UUID,
        interviewRoundId: UUID2,
        scheduledAt: "2026-10-01T10:00",
        mode: "ONLINE",
        panelUserIds: [UUID3],
      }).success,
    ).toBe(false);
    expect(
      admissionInterviewFinalizeSchema.safeParse({
        id: UUID,
        recommendation: "RECOMMENDED",
      }).success,
    ).toBe(true);
    expect(isEligibilityGateOpenForInterview("ELIGIBLE")).toBe(true);
    expect(isEligibilityGateOpenForInterview("CONDITIONALLY_ELIGIBLE")).toBe(true);
    expect(isEligibilityGateOpenForInterview("NOT_ELIGIBLE")).toBe(false);
    expect(isEligibilityGateOpenForInterview("PENDING")).toBe(false);
  });
});
