import { describe, expect, it } from "vitest";
import { leadListJourney } from "@/lib/admissions/lead-list-presentation";
import { LEAD_LIST_CALL_OUTCOME_OPTIONS } from "@/types/admissions";

describe("leadListJourney call outcomes", () => {
  it("exposes the Lead Desk Log call outcome options", () => {
    expect(LEAD_LIST_CALL_OUTCOME_OPTIONS.map((row) => row.value)).toEqual([
      "NO_ANSWER",
      "BUSY",
      "VOICEMAIL",
      "CALLBACK_REQUESTED",
      "NOT_INTERESTED",
      "INTERESTED",
      "WRONG_NUMBER",
      "FOLLOW_UP_REQUIRED",
      "CALL_DISCONNECTED",
      "SWITCH_OFF",
    ]);
  });

  it("shows last call outcome in Journey when lead is not converted", () => {
    expect(
      leadListJourney({
        converted_application_id: null,
        status: "CONTACTED",
        last_call_outcome: "VOICEMAIL",
      }).label,
    ).toBe("Voicemail");
  });

  it("keeps Application label when converted even if a call outcome exists", () => {
    expect(
      leadListJourney({
        converted_application_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        status: "CONVERTED",
        last_call_outcome: "INTERESTED",
      }).label,
    ).toBe("Application");
  });
});
