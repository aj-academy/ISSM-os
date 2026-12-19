import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  admissionCrmTaskInputSchema,
  admissionLeadCallLogSchema,
  admissionLeadFollowupInputSchema,
  admissionLeadNoteSchema,
  admissionLeadScheduledFollowupInputSchema,
} from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const mockRpc = vi.fn();
const mockSupabase = {
  rpc: mockRpc,
  from: vi.fn(),
};

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => mockSupabase,
}));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsUser: async () => ({
    session: {
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        institution_id: "22222222-2222-4222-8222-222222222222",
      },
      roles: ["COUNSELLOR"],
    },
    canManageLeads: true,
    canManageLeadOps: false,
    canAssignLeads: false,
  }),
  requireAdmissionsCrmWriter: async () => ({
    session: {
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        institution_id: "22222222-2222-4222-8222-222222222222",
      },
      roles: ["COUNSELLOR"],
    },
    canManageLeads: true,
    canManageLeadOps: false,
    canAssignLeads: false,
  }),
  requireAdmissionsLeadsWriter: async () => ({
    session: {
      user: {
        id: "11111111-1111-4111-8111-111111111111",
        institution_id: "22222222-2222-4222-8222-222222222222",
      },
      roles: ["COUNSELLOR"],
    },
    canManageLeads: true,
    canManageLeadOps: false,
    canAssignLeads: false,
  }),
  canAssignAdmissionsCrmTask: () => true,
}));
vi.mock("@/server/services/academic-masters/hierarchy", () => ({
  resolveInstitutionId: (inst: string) => inst,
}));
vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: vi.fn(),
}));

describe("P0 CRM persistence & validation schemas", () => {
  it("accepts clientRequestId on CRM schemas while remaining strict", () => {
    const leadId = "33333333-3333-4333-8333-333333333333";
    const reqId = "44444444-4444-4444-8444-444444444444";

    expect(
      admissionLeadCallLogSchema.parse({
        leadId,
        outcome: "CONNECTED",
        durationSeconds: "120",
        remarks: "Discussed fee structure",
        clientRequestId: reqId,
      }),
    ).toMatchObject({
      leadId,
      outcome: "CONNECTED",
      durationSeconds: 120,
      clientRequestId: reqId,
    });

    expect(
      admissionLeadNoteSchema.parse({
        leadId,
        note: "Student requested hostel fee breakdown",
        clientRequestId: reqId,
      }),
    ).toMatchObject({
      leadId,
      note: "Student requested hostel fee breakdown",
      clientRequestId: reqId,
    });

    expect(() =>
      admissionLeadNoteSchema.parse({
        leadId,
        note: "   ",
      }),
    ).toThrow();

    expect(() =>
      admissionLeadFollowupInputSchema.parse({
        leadId,
        followUpType: "CALL",
        summary: "Test",
        unexpectedField: true,
      }),
    ).toThrow();

    expect(
      admissionLeadScheduledFollowupInputSchema.parse({
        leadId,
        followUpType: "WHATSAPP",
        summary: "Send fee brochure",
        dueAt: "2026-12-10T10:00:00.000Z",
        clientRequestId: reqId,
      }).clientRequestId,
    ).toBe(reqId);

    expect(
      admissionCrmTaskInputSchema.parse({
        leadId,
        title: "Verify marksheet",
        clientRequestId: reqId,
      }).clientRequestId,
    ).toBe(reqId);
  });
});

describe("P0 CRM atomic RPC runtime execution & failure propagation", () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockSupabase.from.mockReset();
  });

  it("logCall executes single atomic RPC with clientRequestId and surfaces full delta", async () => {
    const { logCall } = await import("@/server/services/admissions/lead-calls");
    const leadId = "33333333-3333-4333-8333-333333333333";
    const instId = "22222222-2222-4222-8222-222222222222";
    mockRpc.mockResolvedValueOnce({
      data: {
        call: {
          id: "call-1",
          institution_id: instId,
          lead_id: leadId,
          staff_user_id: "11111111-1111-4111-8111-111111111111",
          called_at: "2026-12-03T06:00:00.000Z",
          outcome: "CONNECTED",
          duration_seconds: 95,
          remarks: "Talked cleanly",
          created_by: "11111111-1111-4111-8111-111111111111",
          created_at: "2026-12-03T06:00:00.000Z",
        },
        staff_name: "Test Counsellor",
        lead_status: "CONTACTED",
        next_follow_up_at: "2026-12-04T06:00:00.000Z",
        created_followup: {
          id: "fu-1",
          lead_id: leadId,
          follow_up_type: "CALL",
          summary: "Callback",
          status: "OPEN",
        },
        crm_events: [
          { id: "ev-1", event_type: "CALL_LOGGED" },
          { id: "ev-2", event_type: "STATUS_CHANGED" },
        ],
        idempotent_replay: false,
      },
      error: null,
    });

    const result = await logCall(
      {
        leadId,
        outcome: "CONNECTED",
        durationSeconds: 95,
        remarks: "Talked cleanly",
        createFollowupAfterCall: true,
        followupDueAt: "2026-12-04T06:00:00.000Z",
        followupSummary: "Callback",
        clientRequestId: "req-123",
      },
      instId,
    );

    expect(mockRpc).toHaveBeenCalledTimes(1);
    expect(mockRpc).toHaveBeenCalledWith(
      "admissions_crm_log_call",
      expect.objectContaining({
        p_lead_id: leadId,
        p_outcome: "CONNECTED",
        p_duration_seconds: 95,
        p_client_request_id: "req-123",
      }),
    );
    expect(result.id).toBe("call-1");
    expect(result.createdFollowupId).toBe("fu-1");
    expect(result.leadStatus).toBe("CONTACTED");
    expect(result.crmEvents).toHaveLength(2);
    expect(result.staff_name).toBe("Test Counsellor");
  });

  it("logCall propagates database timeout 57014 cleanly instead of partial/false success", async () => {
    const { logCall } = await import("@/server/services/admissions/lead-calls");
    const leadId = "33333333-3333-4333-8333-333333333333";
    const instId = "22222222-2222-4222-8222-222222222222";
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "57014", message: "canceling statement due to statement timeout" },
    });

    await expect(
      logCall(
        {
          leadId,
          outcome: "BUSY",
          clientRequestId: "req-timeout",
        },
        instId,
      ),
    ).rejects.toThrow(/timed out before completing the save/i);
    expect(mockSupabase.from).not.toHaveBeenCalled();
  });

  it("addLeadNote persists via atomic RPC and does not mute errors", async () => {
    const { addLeadNote } = await import("@/server/services/admissions/leads");
    const leadId = "33333333-3333-4333-8333-333333333333";
    const instId = "22222222-2222-4222-8222-222222222222";
    mockRpc.mockResolvedValueOnce({
      data: {
        crm_event: { id: "ev-note-1", event_type: "NOTE_ADDED", remarks: "Note: Hi" },
        followup: null,
        staff_name: "Test Counsellor",
        idempotent_replay: false,
      },
      error: null,
    });

    const saved = await addLeadNote(
      { leadId, note: "Hi", clientRequestId: "req-note-1" },
      instId,
    );
    expect(saved.crmEvent?.event_type).toBe("NOTE_ADDED");
    expect(saved.idempotentReplay).toBe(false);

    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "42501", message: "ADMISSIONS_FORBIDDEN: access denied" },
    });
    await expect(
      addLeadNote({ leadId, note: "Denied note" }, instId),
    ).rejects.toThrow(/do not have access/i);
  });

  it("logLeadChannelOpened surfaces RPC failure instead of suppressing it", async () => {
    const { logLeadChannelOpened } = await import("@/server/services/admissions/leads");
    const leadId = "33333333-3333-4333-8333-333333333333";
    const instId = "22222222-2222-4222-8222-222222222222";
    mockRpc.mockResolvedValueOnce({
      data: null,
      error: { code: "P0001", message: "ADMISSIONS_NOT_FOUND: lead was not found" },
    });
    await expect(
      logLeadChannelOpened({ leadId, channel: "WHATSAPP", clientRequestId: "ch-1" }, instId),
    ).rejects.toThrow(/Lead was not found/i);
  });

  it("getLeadCrmSnapshot returns mapped 5-table payload in one RPC trip", async () => {
    const { getLeadCrmSnapshot } = await import("@/server/services/admissions/crm-events");
    const leadId = "33333333-3333-4333-8333-333333333333";
    mockRpc.mockResolvedValueOnce({
      data: {
        followups: [{ id: "f1" }],
        calls: [{ id: "c1" }],
        tasks: [{ id: "t1" }],
        crm_events: [{ id: "e1", event_type: "CALL_LOGGED" }],
        assignment_events: [{ id: "a1" }],
      },
      error: null,
    });

    const snap = await getLeadCrmSnapshot(leadId, { eventLimit: 100 });
    expect(snap).not.toBeNull();
    expect(snap?.calls).toHaveLength(1);
    expect(snap?.followups).toHaveLength(1);
    expect(snap?.tasks).toHaveLength(1);
    expect(snap?.crmEvents).toHaveLength(1);
    expect(snap?.assignmentEvents).toHaveLength(1);
  });
});

describe("P0 CRM security, UI state sync, and migration invariants", () => {
  it("lead detail and workspace desk use single snapshot RPC and skip workload scan", () => {
    const page = read("src/app/(protected)/admissions/leads/[leadId]/page.tsx");
    const desk = read("src/server/services/admissions/lead-workspace-desk.ts");
    expect(page).toContain("getLeadCrmSnapshot(leadId");
    expect(page).toContain("includeWorkloadCounts: false");
    expect(desk).toContain("getLeadCrmSnapshot(leadId");
  });

  it("LeadCrmWorkspace syncs delta locally without router.refresh on CRM saves and preserves inputs", () => {
    const ui = read("src/components/admissions/lead-crm-workspace.tsx");
    const timeline = read("src/lib/admissions/lead-activity-timeline.ts");
    const contactActions = read("src/components/admissions/lead-list-contact-actions.tsx");

    expect(ui).toContain("applyCrmDelta");
    expect(ui).toContain("clientRequestId");
    expect(ui).toContain('name="durationSeconds"');
    expect(ui).toContain("addLeadNoteAction");
    expect(ui).toContain("buildLeadActivityEntries");
    expect(timeline).toContain("noteFollowupIds");
    expect(ui).not.toMatch(/TaskRowActions[\s\S]*router\.refresh/);
    expect(ui).not.toMatch(/function logChannel[\s\S]{0,600}router\.refresh/);
    expect(contactActions).not.toContain("void logLeadChannelInitiationAction");
    expect(contactActions).toContain('role="alert"');
  });

  it("SQL migration defines InitPlan RLS, composite indexes, idempotency keys, and strict SECURITY DEFINER grants", () => {
    const sql = read(
      "supabase/migrations/20261203120000_crm_activity_persistence_performance_p0.sql",
    );
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toContain("admission_lead_crm_events_inst_lead_perf_idx");
    expect(sql).toContain("admission_lead_calls_inst_lead_called_idx");
    expect(sql).toContain("admission_lead_followups_inst_lead_status_due_idx");
    expect(sql).toContain("client_request_id");
    expect(sql).toContain("get_lead_crm_snapshot");
    expect(sql).toContain("admissions_crm_log_call");
    expect(sql).toContain("admissions_crm_add_note");
    expect(sql).toContain("revoke all on function public.get_lead_crm_snapshot");
  });

  it("id-based CRM actions strip clientManaged and clientRequestId before strict schema validation", () => {
    const crmActions = read("src/server/actions/admissions-crm.ts");
    const leadActions = read("src/server/actions/admissions-leads.ts");
    expect(crmActions).toContain('omit: ["leadId", "clientManaged", "clientRequestId"]');
    expect(leadActions).toContain(
      'omit: ["clientManaged", "clientRequestId", "currentStatus", "leadStatus"]',
    );
  });
});
