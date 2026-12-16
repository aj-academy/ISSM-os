import { describe, expect, it } from "vitest";
import {
  buildLeadActivityEntries,
  formatLatestLeadActivityLabel,
} from "@/lib/admissions/lead-activity-timeline";
import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";

describe("lead activity timeline", () => {
  it("shows NOTE_ADDED content once and dedupes note follow-ups", () => {
    const crmEvents = [
      {
        id: "crm-1",
        institution_id: "inst",
        lead_id: "lead",
        event_type: "NOTE_ADDED",
        followup_id: "fu-1",
        call_id: null,
        task_id: null,
        from_value: null,
        to_value: null,
        remarks: "Note: Client asked about fees",
        performed_by: "user-1",
        performed_at: "2026-12-15T10:00:00.000Z",
        performed_by_name: "Tester",
      },
    ] as AdmissionLeadCrmEvent[];

    const entries = buildLeadActivityEntries({
      assignmentEvents: [],
      followups: [
        {
          id: "fu-1",
          institution_id: "inst",
          lead_id: "lead",
          follow_up_type: "OTHER",
          summary: "Note: Client asked about fees",
          due_at: "2026-12-15T10:00:00.000Z",
          occurred_at: "2026-12-15T10:00:00.000Z",
          status: "COMPLETED",
          created_at: "2026-12-15T10:00:00.000Z",
          created_by_name: "Tester",
        } as never,
      ],
      calls: [],
      crmEvents,
      timeZone: "Asia/Kolkata",
    });

    const notes = entries.filter((e) => e.title === "Note Added");
    expect(notes).toHaveLength(1);
    expect(notes[0]?.detail).toBe("Client asked about fees");
    expect(notes[0]?.meta).toContain("Tester");
    expect(entries.some((e) => e.id.startsWith("followup-fu-1"))).toBe(false);
  });

  it("labels successful WhatsApp/email jobs without inventing lifecycle statuses", () => {
    const entries = buildLeadActivityEntries({
      assignmentEvents: [],
      followups: [],
      calls: [],
      crmEvents: [],
      communicationJobs: [
        {
          id: "job-wa",
          channel: "WHATSAPP",
          status: "SENT",
          created_at: "2026-12-15T11:00:00.000Z",
          sent_at: "2026-12-15T11:00:00.000Z",
          delivered_at: null,
          custom_subject: null,
          last_error_message: null,
        } as never,
        {
          id: "job-em",
          channel: "EMAIL",
          status: "DELIVERED",
          created_at: "2026-12-15T11:05:00.000Z",
          sent_at: "2026-12-15T11:05:00.000Z",
          delivered_at: "2026-12-15T11:06:00.000Z",
          custom_subject: "Offer",
          last_error_message: null,
        } as never,
      ],
      timeZone: "Asia/Kolkata",
    });

    expect(entries.some((e) => e.title === "Message Sent")).toBe(true);
    expect(entries.some((e) => e.title === "Email Sent")).toBe(true);
    const label = formatLatestLeadActivityLabel(entries[0], "Asia/Kolkata");
    expect(label).toMatch(/^Last activity: /);
  });
});
