import { describe, expect, it } from "vitest";
import type { BusinessJourneySnapshot } from "@/lib/admissions/business-journey";
import {
  classifySelectedStudentScope,
  resolveAuthoritativeOffer,
  selectedStudentConfirmationLabel,
  selectedStudentNextAction,
} from "@/lib/admissions/selected-students-queue";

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
    feeDiscussionStatus: "COMPLETED",
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
    ...overrides,
  };
}

describe("selected students queue classification", () => {
  it("includes SELECTED + not confirmed as ACTIVE", () => {
    expect(
      classifySelectedStudentScope({
        selectionDecision: "SELECTED",
        applicationStatus: "SUBMITTED",
        confirmationStatus: null,
        handoverStatus: null,
      }),
    ).toBe("ACTIVE");
  });

  it("excludes PENDING / WAITLISTED / REJECTED / HOLD from selected queue", () => {
    for (const decision of ["PENDING", "WAITLISTED", "REJECTED", "HOLD"]) {
      expect(
        classifySelectedStudentScope({
          selectionDecision: decision,
          applicationStatus: "SUBMITTED",
          confirmationStatus: null,
          handoverStatus: null,
        }),
      ).toBeNull();
    }
  });

  it("moves CONFIRMED into HISTORY (leaves active Selected)", () => {
    expect(
      classifySelectedStudentScope({
        selectionDecision: "SELECTED",
        applicationStatus: "SUBMITTED",
        confirmationStatus: "CONFIRMED",
        handoverStatus: null,
      }),
    ).toBe("HISTORY");
  });

  it("keeps handed-over selected history accessible", () => {
    expect(
      classifySelectedStudentScope({
        selectionDecision: "SELECTED",
        applicationStatus: "SUBMITTED",
        confirmationStatus: "CONFIRMED",
        handoverStatus: "COMPLETED",
      }),
    ).toBe("HISTORY");
  });

  it("excludes cancelled applications from ACTIVE and keeps them in HISTORY", () => {
    expect(
      classifySelectedStudentScope({
        selectionDecision: "SELECTED",
        applicationStatus: "CANCELLED",
        confirmationStatus: null,
        handoverStatus: null,
      }),
    ).toBe("HISTORY");
  });

  it("treats cancelled confirmation as still ACTIVE when not reconfirmed", () => {
    expect(
      classifySelectedStudentScope({
        selectionDecision: "SELECTED",
        applicationStatus: "SUBMITTED",
        confirmationStatus: "CANCELLED",
        handoverStatus: null,
      }),
    ).toBe("ACTIVE");
  });

  it("excludes DRAFT applications", () => {
    expect(
      classifySelectedStudentScope({
        selectionDecision: "SELECTED",
        applicationStatus: "DRAFT",
        confirmationStatus: null,
        handoverStatus: null,
      }),
    ).toBeNull();
  });
});

describe("selected students authoritative offer resolution", () => {
  it("prefers ACCEPTED over ISSUED and DRAFT (no duplicate rows)", () => {
    const resolved = resolveAuthoritativeOffer([
      { id: "d1", offer_number: "O-1", status: "DRAFT" },
      { id: "i1", offer_number: "O-2", status: "ISSUED" },
      { id: "a1", offer_number: "O-3", status: "ACCEPTED" },
      { id: "w1", offer_number: "O-0", status: "WITHDRAWN" },
    ]);
    expect(resolved).toEqual({
      offerId: "a1",
      offerNumber: "O-3",
      offerStatus: "ACCEPTED",
      bucket: "OFFER_ACCEPTED",
    });
  });

  it("treats ISSUED as OFFER_OPEN without implying confirmed", () => {
    const resolved = resolveAuthoritativeOffer([
      { id: "i1", offer_number: "O-2", status: "ISSUED" },
    ]);
    expect(resolved.bucket).toBe("OFFER_OPEN");
    expect(resolved.offerStatus).toBe("ISSUED");
  });

  it("treats DRAFT as OFFER_OPEN", () => {
    expect(
      resolveAuthoritativeOffer([{ id: "d1", offer_number: "O-1", status: "DRAFT" }]).bucket,
    ).toBe("OFFER_OPEN");
  });

  it("marks withdrawn/expired-only applications as AWAITING_OFFER", () => {
    expect(
      resolveAuthoritativeOffer([
        { id: "w1", offer_number: "O-0", status: "WITHDRAWN" },
        { id: "e1", offer_number: "O-x", status: "EXPIRED" },
      ]).bucket,
    ).toBe("AWAITING_OFFER");
  });

  it("does not treat offer accepted as confirmation", () => {
    const scope = classifySelectedStudentScope({
      selectionDecision: "SELECTED",
      applicationStatus: "SUBMITTED",
      confirmationStatus: null,
      handoverStatus: null,
    });
    expect(scope).toBe("ACTIVE");
    const offer = resolveAuthoritativeOffer([
      { id: "a1", offer_number: "O-3", status: "ACCEPTED" },
    ]);
    expect(offer.bucket).toBe("OFFER_ACCEPTED");
    expect(
      selectedStudentConfirmationLabel({
        confirmationStatus: null,
        handoverStatus: null,
      }),
    ).toBe("Not confirmed");
  });
});

describe("selected students next action and confirmation labels", () => {
  it("returns confirm admission next action for accepted offers", () => {
    expect(
      selectedStudentNextAction({
        scope: "ACTIVE",
        offerBucket: "OFFER_ACCEPTED",
        snapshot: baseSnapshot({ offerStatus: "ACCEPTED" }),
      }),
    ).toBe("Confirm admission");
  });

  it("labels handed-over history correctly", () => {
    expect(
      selectedStudentConfirmationLabel({
        confirmationStatus: "CONFIRMED",
        handoverStatus: "COMPLETED",
      }),
    ).toBe("Handed over");
    expect(
      selectedStudentNextAction({
        scope: "HISTORY",
        offerBucket: "OFFER_ACCEPTED",
        snapshot: baseSnapshot({
          confirmationStatus: "CONFIRMED",
          handoverStatus: "COMPLETED",
        }),
      }),
    ).toBe("Handed over");
  });
});
