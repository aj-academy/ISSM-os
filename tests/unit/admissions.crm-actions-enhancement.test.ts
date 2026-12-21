import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  callIconColorClassName,
  callVisualStateFromOutcome,
  deriveLeadCallSummary,
  deriveLeadWhatsAppSummary,
  formatCallTooltip,
  formatWhatsAppTooltip,
  whatsAppIconColorClassName,
} from "@/lib/admissions/lead-communication-status";
import { buildLeadActivityEntries } from "@/lib/admissions/lead-activity-timeline";
import type { AdmissionLeadCrmEvent } from "@/server/services/admissions/crm-events";

const ROOT = path.resolve(__dirname, "../..");
function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

const mockRpc = vi.fn();
const mockFrom = vi.fn();
const mockSupabase = {
  rpc: mockRpc,
  from: mockFrom,
};

let mockRole: "COUNSELLOR" | "ADMISSIONS_ADMIN" = "COUNSELLOR";
const ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "99999999-9999-4999-8999-999999999999";
const INST_ID = "22222222-2222-4222-8222-222222222222";
const LEAD_ID = "33333333-3333-4333-8333-333333333333";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => mockSupabase,
}));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsLeadsWriter: async () => ({
    session: {
      user: {
        id: ACTOR_ID,
        institution_id: INST_ID,
        full_name: "Priya Counsellor",
      },
      roles: [mockRole],
    },
    admissionsRole: mockRole,
    canManageLeads: true,
    canManageLeadOps: mockRole === "ADMISSIONS_ADMIN",
    canAssignLeads: mockRole === "ADMISSIONS_ADMIN",
    canViewUnassignedLeads: mockRole === "ADMISSIONS_ADMIN",
  }),
  requireAdmissionsUser: async () => ({
    session: {
      user: {
        id: ACTOR_ID,
        institution_id: INST_ID,
        full_name: "Priya Counsellor",
      },
      roles: [mockRole],
    },
    admissionsRole: mockRole,
    canManageLeads: true,
    canManageLeadOps: mockRole === "ADMISSIONS_ADMIN",
    canAssignLeads: mockRole === "ADMISSIONS_ADMIN",
    canViewUnassignedLeads: mockRole === "ADMISSIONS_ADMIN",
  }),
  requireAdmissionsAssignLeads: async () => ({}),
}));
vi.mock("@/server/services/academic-masters/hierarchy", () => ({
  resolveInstitutionId: (inst: string) => inst,
}));
vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: vi.fn(),
}));

describe("Admissions CRM Call & WhatsApp colour indicators and tooltips", () => {
  it("maps call outcomes to Grey / Blue / Green / Orange / Red states", () => {
    expect(callVisualStateFromOutcome(null)).toBe("NONE");
    expect(callVisualStateFromOutcome("ATTEMPTED")).toBe("INITIATED");
    expect(callVisualStateFromOutcome("CONNECTED")).toBe("CONNECTED");
    expect(callVisualStateFromOutcome("INTERESTED")).toBe("CONNECTED");
    expect(callVisualStateFromOutcome("NO_ANSWER")).toBe("RETRY");
    expect(callVisualStateFromOutcome("BUSY")).toBe("RETRY");
    expect(callVisualStateFromOutcome("CALLBACK_REQUESTED")).toBe("RETRY");
    expect(callVisualStateFromOutcome("FOLLOW_UP_REQUIRED")).toBe("RETRY");
    expect(callVisualStateFromOutcome("WRONG_NUMBER")).toBe("UNSUCCESSFUL");
    expect(callVisualStateFromOutcome("NOT_INTERESTED")).toBe("UNSUCCESSFUL");

    expect(callIconColorClassName("NONE")).toContain("#64748b");
    expect(callIconColorClassName("INITIATED")).toContain("#2563eb");
    expect(callIconColorClassName("CONNECTED")).toContain("#15803d");
    expect(callIconColorClassName("RETRY")).toContain("#d97706");
    expect(callIconColorClassName("UNSUCCESSFUL")).toContain("#dc2626");
  });

  it("derives call summary chronologically between dialer opens and call outcomes", () => {
    const initiated = deriveLeadCallSummary({
      latestCall: {
        outcome: "NO_ANSWER",
        called_at: "2026-12-16T04:00:00.000Z",
        staff_name: "Staff A",
      },
      latestPhoneOpen: {
        performed_at: "2026-12-16T05:00:00.000Z",
        performed_by_name: "Staff B",
      },
    });
    expect(initiated).toEqual({
      state: "INITIATED",
      outcome: null,
      occurredAt: "2026-12-16T05:00:00.000Z",
      staffName: "Staff B",
    });

    const connected = deriveLeadCallSummary({
      latestCall: {
        outcome: "CONNECTED",
        called_at: "2026-12-16T05:05:00.000Z",
        staff_name: "Staff B",
      },
      latestPhoneOpen: {
        performed_at: "2026-12-16T05:00:00.000Z",
        performed_by_name: "Staff B",
      },
    });
    expect(connected.state).toBe("CONNECTED");
    expect(connected.outcome).toBe("CONNECTED");

    const tooltip = formatCallTooltip(connected, { timeZone: "Asia/Kolkata" });
    expect(tooltip).toContain("Last call: Connected");
    expect(tooltip).toContain("16/12/26");
    expect(tooltip).toContain("Staff B");
  });

  it("derives WhatsApp summary states distinctly (Grey, Light Green, Dark Green, Red)", () => {
    expect(deriveLeadWhatsAppSummary({}).state).toBe("NONE");
    expect(whatsAppIconColorClassName("NONE")).toContain("#64748b");

    const opened = deriveLeadWhatsAppSummary({
      latestEvent: {
        from_value: "WHATSAPP_OPENED",
        to_value: "+919876543210",
        remarks: "MBA programme details composed.",
        performed_at: "2026-12-16T05:10:00.000Z",
        performed_by_name: "Priya Counsellor",
      },
    });
    expect(opened.state).toBe("PREPARED");
    expect(opened.statusCode).toBe("WHATSAPP_OPENED");
    expect(whatsAppIconColorClassName(opened.state)).toContain("#4ade80");
    expect(formatWhatsAppTooltip(opened, { timeZone: "Asia/Kolkata" })).toContain(
      "WhatsApp opened",
    );
    expect(formatWhatsAppTooltip(opened, { timeZone: "Asia/Kolkata" })).toContain(
      "Priya Counsellor",
    );

    const confirmed = deriveLeadWhatsAppSummary({
      latestEvent: {
        from_value: "WHATSAPP_SENT_MANUAL",
        to_value: "+919876543210",
        remarks: "MBA programme details sent.",
        performed_at: "2026-12-16T05:12:00.000Z",
        performed_by_name: "Priya Counsellor",
      },
    });
    expect(confirmed.state).toBe("SENT_CONFIRMED");
    expect(whatsAppIconColorClassName(confirmed.state)).toContain("#15803d");
    expect(formatWhatsAppTooltip(confirmed, { timeZone: "Asia/Kolkata" })).toContain(
      "Sent — manually confirmed",
    );

    const failedProvider = deriveLeadWhatsAppSummary({
      latestProviderJob: {
        status: "FAILED",
        sent_at: null,
        delivered_at: null,
        created_at: "2026-12-16T05:15:00.000Z",
      },
    });
    expect(failedProvider.state).toBe("ERROR");
    expect(whatsAppIconColorClassName(failedProvider.state)).toContain("#dc2626");
  });
});

describe("Lead Activity timeline communication history", () => {
  it("renders Call initiated, Call outcome, WhatsApp composed/opened/confirmed with DD/MM/YY", () => {
    const events: AdmissionLeadCrmEvent[] = [
      {
        id: "ev-phone",
        institution_id: INST_ID,
        lead_id: LEAD_ID,
        event_type: "PHONE_ACTION_OPENED",
        followup_id: null,
        call_id: null,
        task_id: null,
        from_value: null,
        to_value: "PHONE",
        remarks: "Phone dialer opened (outcome not verified).",
        performed_by: ACTOR_ID,
        performed_at: "2026-12-16T05:00:00.000Z",
        performed_by_name: "Priya Counsellor",
      },
      {
        id: "ev-wa-open",
        institution_id: INST_ID,
        lead_id: LEAD_ID,
        event_type: "WHATSAPP_OPENED",
        followup_id: null,
        call_id: null,
        task_id: null,
        from_value: "WHATSAPP_OPENED",
        to_value: "+919876543210",
        remarks: "MBA programme details composed.",
        performed_by: ACTOR_ID,
        performed_at: "2026-12-16T05:10:00.000Z",
        performed_by_name: "Priya Counsellor",
      },
      {
        id: "ev-wa-sent",
        institution_id: INST_ID,
        lead_id: LEAD_ID,
        event_type: "WHATSAPP_OPENED",
        followup_id: null,
        call_id: null,
        task_id: null,
        from_value: "WHATSAPP_SENT_MANUAL",
        to_value: "+919876543210",
        remarks: "MBA programme details composed.",
        performed_by: ACTOR_ID,
        performed_at: "2026-12-16T05:12:00.000Z",
        performed_by_name: "Priya Counsellor",
      },
    ];

    const entries = buildLeadActivityEntries({
      assignmentEvents: [],
      followups: [],
      calls: [
        {
          id: "call-1",
          institution_id: INST_ID,
          lead_id: LEAD_ID,
          staff_user_id: ACTOR_ID,
          staff_name: "Priya Counsellor",
          called_at: "2026-12-16T05:05:00.000Z",
          outcome: "CONNECTED",
          duration_seconds: 180,
          remarks: "Student interested in MBA; requested fee details.",
          created_by: ACTOR_ID,
          created_at: "2026-12-16T05:06:00.000Z",
        },
      ],
      crmEvents: events,
      timeZone: "Asia/Kolkata",
    });

    expect(entries.some((e) => e.title === "Call initiated" && e.meta.includes("16/12/26"))).toBe(
      true,
    );
    expect(
      entries.some(
        (e) =>
          e.title.includes("Connected") &&
          e.detail === "Student interested in MBA; requested fee details.",
      ),
    ).toBe(true);
    expect(
      entries.some(
        (e) =>
          e.title === "WhatsApp opened" &&
          e.detail?.includes("+919876543210") &&
          e.detail?.includes("MBA programme details composed."),
      ),
    ).toBe(true);
    const manualSendEntry = entries.find((e) => e.id === "crm-event-ev-wa-sent");
    expect(manualSendEntry, JSON.stringify(entries.filter((e) => e.kind === "crm"))).toMatchObject({
      title: "WhatsApp sent — manually confirmed",
      tone: "success",
    });
  });
});

describe("Server-side WhatsApp & Call persistence security and validation", () => {
  beforeEach(() => {
    mockRole = "COUNSELLOR";
    mockRpc.mockReset();
    mockFrom.mockReset();
  });

  it("persists composed WhatsApp message + normalized recipient and blocks unassigned counsellor access", async () => {
    const { logLeadChannelOpened } = await import("@/server/services/admissions/leads");

    // 1. Counsellor blocked from another counsellor's lead
    mockFrom.mockImplementationOnce(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            is: () => ({
              maybeSingle: async () => ({
                data: { id: LEAD_ID, assigned_to_user_id: OTHER_USER_ID, mobile: "9876543210" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    await expect(
      logLeadChannelOpened(
        {
          leadId: LEAD_ID,
          channel: "WHATSAPP",
          recipient: "9876543210",
          messageBody: "Hello",
          whatsappStatus: "WHATSAPP_OPENED",
          clientRequestId: "wa-unauth-1",
        },
        INST_ID,
      ),
    ).rejects.toThrow(/Lead was not found|assigned to you|do not have access|forbidden/i);

    // 2. Counsellor succeeds on assigned lead with normalized +91 recipient and message text
    const insertMock = vi.fn(() => ({
      select: () => ({
        single: async () => ({
          data: {
            id: "ev-wa-1",
            institution_id: INST_ID,
            lead_id: LEAD_ID,
            event_type: "WHATSAPP_OPENED",
            from_value: "WHATSAPP_OPENED",
            to_value: "+919876543210",
            remarks: "Fee brochure link",
            performed_by: ACTOR_ID,
            performed_at: "2026-12-16T05:10:00.000Z",
          },
          error: null,
        }),
      }),
    }));

    mockFrom
      .mockImplementationOnce(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({
                  data: { id: LEAD_ID, assigned_to_user_id: ACTOR_ID, mobile: "9876543210" },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }))
      .mockImplementationOnce(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }))
      .mockImplementationOnce(() => ({
        insert: insertMock,
      }));

    const result = await logLeadChannelOpened(
      {
        leadId: LEAD_ID,
        channel: "WHATSAPP",
        recipient: "9876543210",
        messageBody: "Fee brochure link",
        whatsappStatus: "WHATSAPP_OPENED",
        clientRequestId: "wa-ok-1",
      },
      INST_ID,
    );

    expect(insertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        institution_id: INST_ID,
        lead_id: LEAD_ID,
        event_type: "WHATSAPP_OPENED",
        from_value: "WHATSAPP_OPENED",
        to_value: "+919876543210",
        remarks: "Fee brochure link",
        performed_by: ACTOR_ID,
        client_request_id: "wa-ok-1",
      }),
    );
    expect(result.whatsappSummary?.state).toBe("PREPARED");
    expect(result.whatsappSummary?.staffName).toBe("Priya Counsellor");
  });

  it("rejects invalid recipient and over-limit message text server-side", async () => {
    const { logLeadChannelOpened } = await import("@/server/services/admissions/leads");

    await expect(
      logLeadChannelOpened(
        {
          leadId: LEAD_ID,
          channel: "WHATSAPP",
          recipient: "9876543210",
          messageBody: "a".repeat(2001),
          whatsappStatus: "WHATSAPP_OPENED",
        },
        INST_ID,
      ),
    ).rejects.toThrow(/2000 characters/i);

    mockFrom.mockImplementationOnce(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            is: () => ({
              maybeSingle: async () => ({
                data: { id: LEAD_ID, assigned_to_user_id: ACTOR_ID, mobile: "" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    await expect(
      logLeadChannelOpened(
        {
          leadId: LEAD_ID,
          channel: "WHATSAPP",
          recipient: "not-a-phone",
          messageBody: "Hi",
          whatsappStatus: "WHATSAPP_OPENED",
        },
        INST_ID,
      ),
    ).rejects.toThrow(/valid WhatsApp recipient/i);
  });
});

describe("Lead Desk Actions UI & persistence invariants", () => {
  it("renders Call, WhatsApp, Dashboard, Convert, Delete in order without session-local source of truth", () => {
    const rowActions = read("src/components/admissions/lead-desk-row-actions.tsx");
    const callIdx = rowActions.indexOf('data-testid="lead-desk-action-call"');
    const waIdx = rowActions.indexOf('data-testid="lead-desk-action-whatsapp"');
    const dashIdx = rowActions.indexOf('title="Dashboard"');
    const convertIdx = rowActions.indexOf('title="Convert"');
    const deleteIdx = rowActions.indexOf('title="Delete"');
    expect(callIdx).toBeGreaterThan(-1);
    expect(waIdx).toBeGreaterThan(callIdx);
    expect(dashIdx).toBeGreaterThan(waIdx);
    expect(convertIdx).toBeGreaterThan(dashIdx);
    expect(deleteIdx).toBeGreaterThan(convertIdx);

    const workspace = read("src/components/admissions/leads-workspace.tsx");
    expect(workspace).not.toContain("rememberedCallOutcomes");
    expect(workspace).not.toContain("withRememberedCallOutcomes");
  });

  it("fixes call outcome modal optimistic bug and passes original initiation timestamp as calledAt", () => {
    const modal = read("src/components/admissions/lead-list-call-outcome-modal.tsx");
    expect(modal).toContain('form.set("calledAt", calledAtIso)');
    expect(modal).toContain("new Date(pending.startedAt).toISOString()");
    const actionIdx = modal.indexOf("await logLeadListCallOutcomeAction(form)");
    const closeIdx = modal.indexOf("onClose();", actionIdx);
    const savedIdx = modal.indexOf("onSaved?.(", actionIdx);
    expect(actionIdx).toBeGreaterThan(-1);
    expect(closeIdx).toBeGreaterThan(actionIdx);
    expect(savedIdx).toBeGreaterThan(actionIdx);
  });
});
