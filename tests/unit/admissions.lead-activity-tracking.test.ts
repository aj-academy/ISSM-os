import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  deriveFirstContactOperationalState,
  firstContactElapsedSeconds,
  isSuccessfulCallOutcome,
} from "@/lib/admissions/first-contact-sla";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions lead activity tracking", () => {
  const leadsService = read("src/server/services/admissions/leads.ts");
  const channelAction = read("src/server/actions/admissions-leads.ts");
  const workspace = read("src/components/admissions/lead-crm-workspace.tsx");
  const migration = read(
    "supabase/migrations/20261010160000_admissions_lead_activity_tracking_crm_events.sql",
  );
  const crmEvents = read("src/server/services/admissions/crm-events.ts");
  const workQueue = read("src/server/services/admissions/work-queue.ts");

  it("records assignment_events + CRM events from assignLead (manual/self-claim)", () => {
    expect(leadsService).toContain('.from("admission_lead_assignment_events")');
    expect(leadsService).toContain("eventType");
    expect(leadsService).toContain("LEAD_REASSIGNED");
    // First assignment may omit operator reason; system defaults persist authorship.
    expect(leadsService).toContain("System: self-claim.");
    expect(leadsService).toContain("System: manual first assignment.");
    // Reassignment requires an operator-authored reason (no silent fallback).
    expect(leadsService).toContain("A reason is required to reassign this lead.");
  });

  it("logs channel opens via CRM events without marking CONTACTED / SENT", () => {
    expect(leadsService).toContain("export async function logLeadChannelOpened");
    expect(leadsService).toContain("PHONE_ACTION_OPENED");
    expect(leadsService).toContain("EMAIL_COMPOSE_OPENED");
    expect(leadsService).toContain("WHATSAPP_OPENED");
    expect(channelAction).toContain("logLeadChannelOpened");
    expect(channelAction).not.toMatch(
      /logLeadChannelInitiationAction[\s\S]{0,200}addLeadFollowup/,
    );
    expect(leadsService).toContain("countsAsContact");
    expect(leadsService).toContain('data.outcome !== "INITIATED"');
  });

  it("does not treat notes as successful contact", () => {
    expect(leadsService).toContain("isInternalNote");
    expect(leadsService).toContain("NOTE_ADDED");
  });

  it("exposes honest Open Email / WhatsApp / Record Call Outcome labels", () => {
    expect(workspace).toContain("Open Email");
    // Personal WhatsApp composer entry (label is "WhatsApp", not legacy "Open WhatsApp").
    expect(workspace).toContain("WhatsApp");
    expect(workspace).toContain("Compose a personal WhatsApp message");
    expect(workspace).toContain("Record Call Outcome");
    expect(workspace).toContain("Log Call outcome");
    expect(workspace).toContain("Opens phone dialer only — not a completed call");
    expect(workspace).toContain("the call is not marked connected automatically");
  });

  it("extends CRM event types and migration check constraint", () => {
    for (const type of [
      "PHONE_ACTION_OPENED",
      "EMAIL_COMPOSE_OPENED",
      "WHATSAPP_OPENED",
      "NOTE_ADDED",
      "STATUS_CHANGED",
      "LEAD_ASSIGNED",
      "LEAD_REASSIGNED",
    ]) {
      expect(crmEvents).toContain(`"${type}"`);
      expect(migration).toContain(`'${type}'`);
    }
  });

  it("derives newly-assigned SLA from latest assignment clock", () => {
    expect(workQueue).toContain("assignedAt");
    expect(workQueue).toContain("operationalState");
    expect(workQueue).toContain("deriveFirstContactOperationalState");
    expect(workQueue).toContain("admission_lead_assignment_events");
  });

  it("computes operational first-contact states and contact semantics", () => {
    const now = Date.parse("2026-10-10T12:00:00.000Z");
    expect(
      deriveFirstContactOperationalState({
        assignedToUserId: "u1",
        hasSuccessfulContact: true,
        clockStartedAt: "2026-10-10T11:00:00.000Z",
        slaMinutes: 30,
        now,
      }),
    ).toBe("CONTACTED");
    expect(
      deriveFirstContactOperationalState({
        assignedToUserId: "u1",
        hasSuccessfulContact: false,
        clockStartedAt: "2026-10-10T11:50:00.000Z",
        slaMinutes: 30,
        now,
      }),
    ).toBe("WITHIN_SLA");
    expect(
      deriveFirstContactOperationalState({
        assignedToUserId: "u1",
        hasSuccessfulContact: false,
        clockStartedAt: "2026-10-10T11:36:00.000Z",
        slaMinutes: 30,
        now,
      }),
    ).toBe("SLA_DUE_SOON");
    expect(
      deriveFirstContactOperationalState({
        assignedToUserId: "u1",
        hasSuccessfulContact: false,
        clockStartedAt: "2026-10-10T11:00:00.000Z",
        slaMinutes: 30,
        now,
      }),
    ).toBe("SLA_BREACHED");
    expect(isSuccessfulCallOutcome("CONNECTED")).toBe(true);
    expect(isSuccessfulCallOutcome("NO_ANSWER")).toBe(false);
    expect(
      firstContactElapsedSeconds("2026-10-10T11:00:00.000Z", "2026-10-10T11:05:00.000Z"),
    ).toBe(300);
  });

  it("records status changes on the CRM timeline", () => {
    expect(leadsService).toContain('eventType: "STATUS_CHANGED"');
  });
});
