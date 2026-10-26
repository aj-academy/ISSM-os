import { describe, expect, it } from "vitest";
import {
  admissionHandoverPhaseLabel,
  deriveConfirmedIntakeWorkspaceStatus,
} from "@/lib/academic/admissions-handover-status";

describe("confirmed intake classification", () => {
  it("keeps a confirmed admission with no linked user on pending intake", () => {
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: null,
        email: "student@example.com",
        identityConflict: false,
      }),
    ).toBe("READY");
    expect(admissionHandoverPhaseLabel(null)).toBe("Awaiting Academic Enrolment");
  });

  it("keeps an existing matching user on pending intake", () => {
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: null,
        email: "student@example.com",
        identityConflict: false,
      }),
    ).toBe("READY");
  });

  it("keeps a genuine identity conflict as an exception", () => {
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: true,
        handoverStatus: "NEEDS_REVIEW",
        failureCode: "IDENTITY_CONFLICT",
        email: "student@example.com",
        identityConflict: true,
      }),
    ).toBe("EXCEPTIONS");
    expect(admissionHandoverPhaseLabel("NEEDS_REVIEW", true)).toBe("Action Required");
  });

  it("keeps a failed retry in progress until it is an identity failure", () => {
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: "NEEDS_RETRY",
        email: "student@example.com",
        identityConflict: false,
      }),
    ).toBe("READY");
    expect(admissionHandoverPhaseLabel("NEEDS_RETRY")).toBe("Enrolment In Progress");
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: "FAILED",
        failureCode: "IDENTITY_CONFLICT",
        email: "student@example.com",
        identityConflict: true,
      }),
    ).toBe("EXCEPTIONS");
  });

  it("keeps a completed handover activated", () => {
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: "COMPLETED",
        email: "student@example.com",
        identityConflict: false,
      }),
    ).toBe("ACTIVATED");
    expect(admissionHandoverPhaseLabel("COMPLETED")).toBe("Handover Completed");
  });

  it("keeps a missing email and an unconfirmed admission as exceptions", () => {
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CONFIRMED",
        mappingPresent: false,
        handoverStatus: null,
        email: " ",
        identityConflict: false,
      }),
    ).toBe("EXCEPTIONS");
    expect(
      deriveConfirmedIntakeWorkspaceStatus({
        confirmationStatus: "CANCELLED",
        mappingPresent: true,
        handoverStatus: null,
        email: "student@example.com",
      }),
    ).toBe("EXCEPTIONS");
  });
});
