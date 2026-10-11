import { describe, expect, it } from "vitest";
import {
  classifyCounsellingQueueStatus,
  counsellingQueueLastActivity,
  counsellingQueueNextAction,
} from "@/lib/admissions/counselling-queue";
import type { BusinessJourneySnapshot } from "@/lib/admissions/business-journey";

function baseSnapshot(
  overrides: Partial<BusinessJourneySnapshot> = {},
): BusinessJourneySnapshot {
  return {
    applicationStatus: "SUBMITTED",
    documentsState: "COMPLETE",
    documentsSummary: "2 / 2 required verified",
    eligibilityStatus: "ELIGIBLE",
    assessmentState: "completed",
    interviewState: "completed",
    counsellorDiscussionStatus: null,
    selectionDecision: null,
    feeDiscussionStatus: null,
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
    ...overrides,
  };
}

describe("counselling queue classification", () => {
  it("marks R3-ready applications without a discussion row as AWAITING", () => {
    expect(classifyCounsellingQueueStatus(baseSnapshot(), null)).toBe("AWAITING");
  });

  it("marks DRAFT discussion at R3 as AWAITING", () => {
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({ counsellorDiscussionStatus: "DRAFT" }),
        "DRAFT",
      ),
    ).toBe("AWAITING");
  });

  it("does not mark pre-R3 applications as AWAITING", () => {
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({
          interviewState: "pending",
          counsellorDiscussionStatus: null,
        }),
        null,
      ),
    ).toBeNull();
  });

  it("classifies SCHEDULED discussion rows", () => {
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({ counsellorDiscussionStatus: "SCHEDULED" }),
        "SCHEDULED",
      ),
    ).toBe("SCHEDULED");
  });

  it("classifies COMPLETED discussion rows", () => {
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({
          counsellorDiscussionStatus: "COMPLETED",
          selectionDecision: null,
        }),
        "COMPLETED",
      ),
    ).toBe("COMPLETED");
  });

  it("classifies CANCELLED discussion rows", () => {
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({ counsellorDiscussionStatus: "CANCELLED" }),
        "CANCELLED",
      ),
    ).toBe("CANCELLED");
  });

  it("excludes confirmed students from active AWAITING / SCHEDULED queues", () => {
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({ confirmationStatus: "CONFIRMED" }),
        null,
      ),
    ).toBeNull();
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({
          confirmationStatus: "CONFIRMED",
          counsellorDiscussionStatus: "SCHEDULED",
        }),
        "SCHEDULED",
      ),
    ).toBeNull();
  });

  it("excludes handed-over students from active queues but keeps COMPLETED history", () => {
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({
          handoverStatus: "COMPLETED",
          counsellorDiscussionStatus: "SCHEDULED",
        }),
        "SCHEDULED",
      ),
    ).toBeNull();
    expect(
      classifyCounsellingQueueStatus(
        baseSnapshot({
          confirmationStatus: "CONFIRMED",
          handoverStatus: "COMPLETED",
          counsellorDiscussionStatus: "COMPLETED",
        }),
        "COMPLETED",
      ),
    ).toBe("COMPLETED");
  });

  it("keeps counselling COMPLETED independent of selection/fees", () => {
    const next = counsellingQueueNextAction(
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: null,
      }),
      "COMPLETED",
    );
    expect(next.toLowerCase()).toContain("selection");
  });

  it("picks the latest activity timestamp", () => {
    expect(
      counsellingQueueLastActivity({
        discussionUpdatedAt: "2026-10-01T12:00:00.000Z",
        discussedAt: "2026-10-02T12:00:00.000Z",
        scheduledAt: "2026-09-30T12:00:00.000Z",
        applicationUpdatedAt: "2026-09-01T12:00:00.000Z",
      }),
    ).toBe("2026-10-02T12:00:00.000Z");
  });
});
