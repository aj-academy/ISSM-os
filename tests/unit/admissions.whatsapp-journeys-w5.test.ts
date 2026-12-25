import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  WHATSAPP_JOURNEY_CATALOG,
  WHATSAPP_JOURNEY_KEYS,
  delaySecondsUntilOfficeHours,
  getWhatsAppJourney,
  isLeadStatusEligibleForJourney,
  journeyRuleInstallKey,
} from "@/lib/admissions/communications/whatsapp-journeys";

const root = resolve(process.cwd());
const read = (rel: string) => readFileSync(resolve(root, rel), "utf8");

describe("WhatsApp journeys catalog (W5)", () => {
  it("defines exactly 12 journeys covering required admissions use cases", () => {
    expect(WHATSAPP_JOURNEY_KEYS).toHaveLength(12);
    expect(WHATSAPP_JOURNEY_CATALOG).toHaveLength(12);
    expect(WHATSAPP_JOURNEY_KEYS).toEqual(
      expect.arrayContaining([
        "NEW_LEAD_ACK",
        "NEW_LEAD_COUNSELLOR_ASSIGNED",
        "COUNSELLOR_FOLLOW_UP_REMINDER",
        "NO_RESPONSE_FOLLOW_UP",
        "APPLICATION_STARTED_REMINDER",
        "INCOMPLETE_APPLICATION_REMINDER",
        "MISSING_DOCUMENT_REMINDER",
        "INTERVIEW_INVITATION",
        "INTERVIEW_REMINDER",
        "APPLICATION_STATUS_UPDATE",
        "ADMISSION_CONFIRMATION",
        "FINAL_NO_RESPONSE_ESCALATION",
      ]),
    );
  });

  it("keeps student WhatsApp separate from counsellor internal EMAIL escalations", () => {
    const student = WHATSAPP_JOURNEY_CATALOG.filter((j) => j.audience === "STUDENT");
    const internal = WHATSAPP_JOURNEY_CATALOG.filter((j) => j.audience === "COUNSELLOR_INTERNAL");
    expect(student.every((j) => j.channel === "WHATSAPP")).toBe(true);
    expect(internal.every((j) => j.channel === "EMAIL")).toBe(true);
    expect(internal.map((j) => j.key)).toEqual(
      expect.arrayContaining([
        "NEW_LEAD_COUNSELLOR_ASSIGNED",
        "COUNSELLOR_FOLLOW_UP_REMINDER",
        "FINAL_NO_RESPONSE_ESCALATION",
      ]),
    );
  });

  it("marks no-response / incomplete follow-ups as cancel-on-inbound-reply", () => {
    expect(getWhatsAppJourney("NO_RESPONSE_FOLLOW_UP")?.cancelOnInboundReply).toBe(true);
    expect(getWhatsAppJourney("APPLICATION_STARTED_REMINDER")?.cancelOnInboundReply).toBe(true);
    expect(getWhatsAppJourney("ADMISSION_CONFIRMATION")?.cancelOnInboundReply).toBe(false);
    expect(getWhatsAppJourney("INTERVIEW_INVITATION")?.cancelOnInboundReply).toBe(false);
  });

  it("never classifies journeys as marketing-as-utility placeholders", () => {
    for (const j of WHATSAPP_JOURNEY_CATALOG) {
      expect(j.messageCategory).not.toBe("MARKETING");
      expect(["UTILITY", "TRANSACTIONAL", "REMINDER", "INTERNAL_ALERT"]).toContain(
        j.messageCategory,
      );
    }
  });

  it("builds stable default_rule_key install ids", () => {
    expect(journeyRuleInstallKey("NEW_LEAD_ACK")).toBe("WHATSAPP_JOURNEY:NEW_LEAD_ACK");
  });
});

describe("WhatsApp journey office hours (W5)", () => {
  it("returns 0 when inside office hours on a weekday", () => {
    // Wednesday 2026-11-11 10:30 Asia/Kolkata ≈ use a fixed Instant that maps mid-day IST
    const now = new Date("2026-11-11T05:00:00.000Z"); // 10:30 IST
    const delay = delaySecondsUntilOfficeHours({
      now,
      timeZone: "Asia/Kolkata",
      startHour: 9,
      endHour: 18,
      officeHoursOnly: true,
    });
    expect(delay).toBe(0);
  });

  it("defers when outside office hours", () => {
    const now = new Date("2026-11-11T15:00:00.000Z"); // 20:30 IST
    const delay = delaySecondsUntilOfficeHours({
      now,
      timeZone: "Asia/Kolkata",
      startHour: 9,
      endHour: 18,
      officeHoursOnly: true,
    });
    expect(delay).toBeGreaterThan(0);
  });

  it("skips delay when officeHoursOnly is false", () => {
    const delay = delaySecondsUntilOfficeHours({
      now: new Date("2026-11-11T15:00:00.000Z"),
      timeZone: "Asia/Kolkata",
      startHour: 9,
      endHour: 18,
      officeHoursOnly: false,
    });
    expect(delay).toBe(0);
  });
});

describe("WhatsApp journey lead eligibility (W5)", () => {
  it("blocks closed / not-interested leads for student journeys", () => {
    expect(
      isLeadStatusEligibleForJourney({
        leadStatus: "CLOSED",
        messageCategory: "REMINDER",
        audience: "STUDENT",
      }),
    ).toBe(false);
    expect(
      isLeadStatusEligibleForJourney({
        leadStatus: "NOT_INTERESTED",
        messageCategory: "UTILITY",
        audience: "STUDENT",
      }),
    ).toBe(false);
  });

  it("allows transactional updates for converted leads but not reminders", () => {
    expect(
      isLeadStatusEligibleForJourney({
        leadStatus: "CONVERTED",
        messageCategory: "TRANSACTIONAL",
        audience: "STUDENT",
      }),
    ).toBe(true);
    expect(
      isLeadStatusEligibleForJourney({
        leadStatus: "CONVERTED",
        messageCategory: "REMINDER",
        audience: "STUDENT",
      }),
    ).toBe(false);
  });

  it("always allows counsellor-internal journeys", () => {
    expect(
      isLeadStatusEligibleForJourney({
        leadStatus: "CLOSED",
        messageCategory: "INTERNAL_ALERT",
        audience: "COUNSELLOR_INTERNAL",
      }),
    ).toBe(true);
  });
});

describe("WhatsApp journeys wiring (W5 static)", () => {
  it("ships additive migration with journeys default disabled and cancel RPC", () => {
    const sql = read("supabase/migrations/20261111180000_admissions_whatsapp_journeys.sql");
    expect(sql).toContain("admission_whatsapp_journey_configs");
    expect(sql).toContain("enabled boolean not null default false");
    expect(sql).toContain("admissions_cancel_whatsapp_journey_jobs");
    expect(sql).toContain("whatsapp_cancel_on_inbound_reply");
    expect(sql).toContain("is_admissions_lead_ops_manager()");
    expect(sql).not.toContain("live_enabled");
  });

  it("wires enqueue gates and lifecycle cancel into the automation engine", () => {
    const engine = read("src/server/services/admissions/communications/automation-engine.ts");
    expect(engine).toContain("evaluateWhatsAppAutomationEnqueue");
    expect(engine).toContain("cancelWhatsAppJourneysForLifecycleEvent");
  });

  it("cancels reply-sensitive journey jobs from inbound processor", () => {
    const inbound = read("src/server/services/admissions/communications/whatsapp-inbound.ts");
    expect(inbound).toContain("cancelWhatsAppJourneyJobsForLead");
    expect(inbound).toContain("replySensitiveOnly: true");
  });

  it("exposes automation UI route and Lead Ops actions", () => {
    const page = read("src/app/(protected)/admissions/communications/whatsapp-automation/page.tsx");
    const nav = read("src/components/admissions/automation/automation-nav.tsx");
    const actions = read("src/server/actions/admissions-communications.ts");
    expect(page).toContain("listWhatsAppJourneys");
    expect(nav).toContain("whatsapp-journeys");
    expect(read("src/app/(protected)/admissions/automation/whatsapp-journeys/page.tsx")).toContain(
      "redirectLegacyCommunicationsRoute",
    );
    expect(actions).toContain("saveWhatsAppJourneyAction");
    expect(actions).toContain("previewWhatsAppJourneyAction");
  });

  it("does not introduce a second automation engine module", () => {
    const service = read("src/server/services/admissions/communications/whatsapp-journeys.ts");
    expect(service).toContain("admission_automation_rules");
    expect(service).toContain("ensureWhatsAppJourneyCatalogInstalled");
    expect(service).not.toContain("createSecondAutomationEngine");
  });
});
