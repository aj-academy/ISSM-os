import { describe, expect, it } from "vitest";
import {
  classifyFeeDiscussionQueueStatus,
  feeDiscussionQueueLastActivity,
  feeDiscussionQueueNextAction,
} from "@/lib/admissions/fee-discussion-queue";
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
    counsellorDiscussionStatus: "COMPLETED",
    selectionDecision: "SELECTED",
    feeDiscussionStatus: null,
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
    ...overrides,
  };
}

describe("fee discussion queue classification", () => {
  it("marks R4-ready applications without a discussion row as AWAITING", () => {
    expect(classifyFeeDiscussionQueueStatus(baseSnapshot(), null)).toBe("AWAITING");
  });

  it("marks DRAFT discussion at R4 as AWAITING", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({ feeDiscussionStatus: "DRAFT" }),
        "DRAFT",
      ),
    ).toBe("AWAITING");
  });

  it("does not mark pre-R4 applications as AWAITING", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({
          counsellorDiscussionStatus: null,
          selectionDecision: null,
          feeDiscussionStatus: null,
        }),
        null,
      ),
    ).toBeNull();
  });

  it("does not mark counselling-complete without SELECTED as AWAITING", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({
          counsellorDiscussionStatus: "COMPLETED",
          selectionDecision: null,
          feeDiscussionStatus: null,
        }),
        null,
      ),
    ).toBeNull();
  });

  it("classifies SCHEDULED discussion rows", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({ feeDiscussionStatus: "SCHEDULED" }),
        "SCHEDULED",
      ),
    ).toBe("SCHEDULED");
  });

  it("classifies COMPLETED discussion rows", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({ feeDiscussionStatus: "COMPLETED" }),
        "COMPLETED",
      ),
    ).toBe("COMPLETED");
  });

  it("classifies CANCELLED discussion rows", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({ feeDiscussionStatus: "CANCELLED" }),
        "CANCELLED",
      ),
    ).toBe("CANCELLED");
  });

  it("excludes confirmed students from active AWAITING / SCHEDULED queues", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({ confirmationStatus: "CONFIRMED" }),
        null,
      ),
    ).toBeNull();
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({
          confirmationStatus: "CONFIRMED",
          feeDiscussionStatus: "SCHEDULED",
        }),
        "SCHEDULED",
      ),
    ).toBeNull();
  });

  it("excludes handed-over students from active queues but keeps COMPLETED history", () => {
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({
          handoverStatus: "COMPLETED",
          feeDiscussionStatus: "SCHEDULED",
        }),
        "SCHEDULED",
      ),
    ).toBeNull();
    expect(
      classifyFeeDiscussionQueueStatus(
        baseSnapshot({
          confirmationStatus: "CONFIRMED",
          handoverStatus: "COMPLETED",
          feeDiscussionStatus: "COMPLETED",
        }),
        "COMPLETED",
      ),
    ).toBe("COMPLETED");
  });

  it("keeps fee COMPLETED independent of offer acceptance", () => {
    const next = feeDiscussionQueueNextAction(
      baseSnapshot({
        feeDiscussionStatus: "COMPLETED",
        offerStatus: null,
      }),
      "COMPLETED",
    );
    expect(next.toLowerCase()).toMatch(/offer/);
  });

  it("picks the latest activity timestamp", () => {
    expect(
      feeDiscussionQueueLastActivity({
        discussionUpdatedAt: "2026-10-01T12:00:00.000Z",
        discussedAt: "2026-10-02T12:00:00.000Z",
        scheduledAt: "2026-09-30T12:00:00.000Z",
        applicationUpdatedAt: "2026-09-01T12:00:00.000Z",
      }),
    ).toBe("2026-10-02T12:00:00.000Z");
  });
});
