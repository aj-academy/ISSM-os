import { describe, expect, it } from "vitest";
import { buildApplicationTimelineItems } from "@/lib/admissions/application-timeline";

describe("buildApplicationTimelineItems", () => {
  it("aggregates authoritative stage events newest-first without fabricating MET", () => {
    const items = buildApplicationTimelineItems({
      application: {
        id: "app-1",
        created_at: "2026-01-01T10:00:00.000Z",
        submitted_at: "2026-01-02T10:00:00.000Z",
        status: "SUBMITTED",
      },
      documentEvents: [
        {
          id: "d1",
          application_document_id: "doc-1",
          to_status: "VERIFIED",
          from_status: "UPLOADED",
          reason: null,
          remarks: "OK",
          performed_at: "2026-01-03T10:00:00.000Z",
          document_type_name: "ID Proof",
        },
      ],
      eligibilityEvents: [
        {
          id: "e1",
          to_status: "ELIGIBLE",
          reason: null,
          remarks: null,
          performed_at: "2026-01-04T10:00:00.000Z",
        },
      ],
      metAttempts: [],
      interviewEvents: [
        {
          id: "i1",
          interview_id: "int-1",
          event_type: "INTERVIEW_SCHEDULED",
          to_status: "SCHEDULED",
          reason: null,
          remarks: null,
          performed_at: "2026-01-05T10:00:00.000Z",
        },
      ],
      selectionEvents: [
        {
          id: "s1",
          event_type: "SELECTION_SELECTED",
          to_decision: "SELECTED",
          reason: null,
          remarks: null,
          performed_at: "2026-01-06T10:00:00.000Z",
        },
      ],
      offerEvents: [
        {
          id: "o1",
          offer_id: "off-1",
          event_type: "OFFER_ISSUED",
          to_status: "ISSUED",
          reason: null,
          remarks: null,
          performed_at: "2026-01-07T10:00:00.000Z",
        },
      ],
      confirmationEvents: [
        {
          id: "c1",
          event_type: "ADMISSION_CONFIRMED",
          reason: null,
          remarks: null,
          performed_at: "2026-01-08T10:00:00.000Z",
        },
      ],
      handoverEvents: [
        {
          id: "h1",
          event_type: "HANDOVER_COMPLETED",
          reason: null,
          remarks: null,
          performed_at: "2026-01-09T10:00:00.000Z",
        },
      ],
    });

    expect(items.map((item) => item.type)).toEqual([
      "HANDOVER_COMPLETED",
      "ADMISSION_CONFIRMED",
      "OFFER_ISSUED",
      "SELECTION_SELECTED",
      "INTERVIEW_SCHEDULED",
      "ELIGIBILITY_ELIGIBLE",
      "DOCUMENT_VERIFIED",
      "APPLICATION_SUBMITTED",
      "APPLICATION_CREATED",
    ]);
    expect(items.some((item) => item.type.startsWith("MET_"))).toBe(false);
    expect(items[0]?.occurredAt).toBe("2026-01-09T10:00:00.000Z");
  });

  it("derives document and eligibility history from authoritative rows when events are absent", () => {
    const items = buildApplicationTimelineItems({
      application: {
        id: "app-3",
        created_at: "2026-03-01T10:00:00.000Z",
        submitted_at: "2026-03-01T11:00:00.000Z",
        status: "SUBMITTED",
      },
      documents: [
        {
          id: "doc-a",
          document_status: "VERIFIED",
          document_type_name: "ID Proof",
          submitted_at: "2026-03-02T10:00:00.000Z",
          verified_at: "2026-03-02T11:00:00.000Z",
          created_at: "2026-03-02T10:00:00.000Z",
        },
      ],
      documentEvents: [],
      eligibilityReview: {
        id: "er-1",
        status: "ELIGIBLE",
        created_at: "2026-03-03T10:00:00.000Z",
        reviewed_at: "2026-03-03T10:00:00.000Z",
      },
      eligibilityEvents: [],
      metAttempts: [],
      interviewEvents: [],
      selectionEvents: [],
      offerEvents: [],
      confirmationEvents: [],
      handoverEvents: [],
    });

    expect(items.map((item) => item.type)).toEqual([
      "ELIGIBILITY_ELIGIBLE",
      "DOCUMENT_VERIFIED",
      "DOCUMENT_UPLOADED",
      "APPLICATION_SUBMITTED",
      "APPLICATION_CREATED",
    ]);
  });

  it("emits MET schedule/start/complete only from real attempt timestamps", () => {
    const items = buildApplicationTimelineItems({
      application: {
        id: "app-2",
        created_at: "2026-02-01T10:00:00.000Z",
        submitted_at: null,
        status: "IN_REVIEW",
      },
      documentEvents: [],
      eligibilityEvents: [],
      metAttempts: [
        {
          id: "m1",
          status: "SCORED",
          test_title: "QA MET",
          attempt_number: 1,
          created_at: "2026-02-02T10:00:00.000Z",
          started_at: "2026-02-02T11:00:00.000Z",
          submitted_at: "2026-02-02T12:00:00.000Z",
          result: "PASS",
          percentage: 88,
          auto_submitted: false,
        },
      ],
      interviewEvents: [],
      selectionEvents: [],
      offerEvents: [],
      confirmationEvents: [],
      handoverEvents: [],
    });

    const metTypes = items.filter((item) => item.type.startsWith("MET_")).map((item) => item.type);
    expect(metTypes).toEqual(["MET_COMPLETED", "MET_STARTED", "MET_SCHEDULED"]);
    expect(items.find((item) => item.type === "MET_COMPLETED")?.detail).toContain("PASS");
  });
});
