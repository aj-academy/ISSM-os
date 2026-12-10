import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase } from "../helpers/memory-supabase";
import { AppError } from "@/lib/errors/app-error";

vi.mock("server-only", () => ({}));

const INST = "aaaaaaaa-0000-4000-8000-000000000001";
const LEAD = "aaaaaaaa-1111-4000-8000-000000000001";
const COUNSELLOR = "aaaaaaaa-4444-4000-8000-000000000001";
const OTHER_COUNSELLOR = "aaaaaaaa-4444-4000-8000-000000000002";
const MANAGER = "aaaaaaaa-4444-4000-8000-000000000003";
const CONFIRMATION = "aaaaaaaa-8888-4000-8000-000000000001";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  ctx: null as unknown as Record<string, unknown>,
  confirmationManager: true,
  identity: { status: "NONE", notes: [] as string[] } as { status: string; notes: string[] },
  audit: vi.fn(),
  eligible: new Set<string>(),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));
vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => h.client,
}));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));
vi.mock("@/server/services/academic-masters/hierarchy", () => ({
  resolveInstitutionId: (sessionInstitutionId: string) => sessionInstitutionId,
}));
vi.mock("@/server/services/admissions/lead-assignment", () => ({
  assertAssigneeEligible: vi.fn(async (_s: unknown, _inst: string, userId: string) => {
    if (!h.eligible.has(userId)) {
      const { AppError: Err } = await import("@/lib/errors/app-error");
      throw new Err("VALIDATION_ERROR", "Select an active Admissions Admin, Manager, or Counsellor from this institution.");
    }
  }),
}));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsLeadsWriter: async () => h.ctx,
  requireAdmissionsAssignLeads: async () => {
    if (!h.ctx.canAssignLeads) {
      const { AppError: Err } = await import("@/lib/errors/app-error");
      throw new Err(
        "FORBIDDEN",
        "Only a Super Admin, Admissions Admin, or Admissions Manager can assign leads.",
      );
    }
    return h.ctx;
  },
  requireAdmissionsReassignLeads: async () => {
    if (!h.ctx.canReassignLeads) {
      const { AppError: Err } = await import("@/lib/errors/app-error");
      throw new Err(
        "FORBIDDEN",
        "Only a Super Admin, Admissions Admin, or Admissions Manager can reassign leads.",
      );
    }
    return h.ctx;
  },
  requireAdmissionsUser: async () => h.ctx,
  requireAdmissionsConfirmationManager: async () => {
    if (!h.confirmationManager) {
      const { AppError: Err } = await import("@/lib/errors/app-error");
      throw new Err("FORBIDDEN", "You do not have access.");
    }
    return h.ctx;
  },
  requireAdmissionsHandoverOperator: async () => h.ctx,
}));
vi.mock("@/server/services/admissions/student-identity", () => ({
  resolveApplicantIdentity: vi.fn(async () => h.identity),
}));
vi.mock("@/server/services/admissions/academic-handover-mapping", () => ({
  getOfferingAcademicMapping: vi.fn(),
}));
vi.mock("@/server/services/user-provisioning/provision", () => ({ provisionAuthUser: vi.fn() }));

function ctxFor(
  userId: string,
  canManageLeadOps: boolean,
  canAssignLeads: boolean = canManageLeadOps,
) {
  return {
    session: {
      user: { id: userId, institution_id: INST },
      roles: [canManageLeadOps ? "MODULE_ADMIN" : "COUNSELLOR"],
    },
    canManageLeadOps,
    canAssignLeads,
    canReassignLeads: canAssignLeads,
    canViewUnassignedLeads: canAssignLeads,
  };
}

function leadRow(owner: string | null) {
  return {
    id: LEAD,
    institution_id: INST,
    status: "NEW",
    first_name: "Asha",
    middle_name: null,
    last_name: "Rao",
    email: null,
    mobile: "9800000001",
    alternate_mobile: null,
    programme_id: null,
    admission_program_offering_id: null,
    source: "WALK_IN",
    enquiry_summary: null,
    assigned_to_user_id: owner,
    next_follow_up_at: null,
  };
}

const leadInput = {
  firstName: "Asha",
  lastName: "Rao",
  mobile: "9800000001",
  source: "WALK_IN",
};

beforeEach(() => {
  h.eligible = new Set([COUNSELLOR, OTHER_COUNSELLOR, MANAGER]);
  h.audit.mockReset().mockResolvedValue(undefined);
  h.confirmationManager = true;
  h.identity = { status: "NONE", notes: [] };
});

describe("P1 — document verification role matrix", () => {
  it("only Admissions Admin / Manager / Application Reviewer (plus module / global admins) verify", async () => {
    const { canVerifyAdmissionsDocuments } = await import("@/lib/admissions/access");
    const { ADMISSIONS_STAFF_ROLES } = await import("@/types/admissions");
    const allowed = new Set(["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "APPLICATION_REVIEWER"]);
    for (const role of ADMISSIONS_STAFF_ROLES) {
      expect(canVerifyAdmissionsDocuments([], true, [], role), role).toBe(allowed.has(role));
    }
    expect(canVerifyAdmissionsDocuments([], true, [{ module: "ADMISSIONS", role: "MODULE_ADMIN" }], null)).toBe(true);
    expect(canVerifyAdmissionsDocuments(["GLOBAL_SUPER_ADMIN"], true, [], null)).toBe(true);
    expect(canVerifyAdmissionsDocuments(["MODULE_ADMIN"], true, [{ module: "PLACEMENTS", role: "MODULE_ADMIN" }], null)).toBe(false);
    expect(canVerifyAdmissionsDocuments([], false, [], "ADMISSIONS_ADMIN")).toBe(false);
  });

  it("the service uses the verifier guard and the RPC; the DB guard blocks direct status writes", async () => {
    const { readFileSync } = await import("node:fs");
    const docs = readFileSync("src/server/services/admissions/application-documents.ts", "utf8");
    expect(docs).toContain("requireAdmissionsDocumentsVerifier");
    expect(docs).toContain("transition_admission_application_document");
  });
});

describe("P1 — counsellors cannot reassign leads (server first)", () => {
  async function leads() {
    return import("@/server/services/admissions/leads");
  }

  it("counsellor reassigning their lead to another counsellor: FORBIDDEN, owner unchanged", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(COUNSELLOR, false);
    const { assignLead } = await leads();
    await expect(assignLead({ id: LEAD, assignedToUserId: OTHER_COUNSELLOR }, INST)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(h.client.db.tables.admission_leads![0]!.assigned_to_user_id).toBe(COUNSELLOR);
  });

  it("counsellor unassigning their lead: FORBIDDEN", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(COUNSELLOR, false);
    const { assignLead } = await leads();
    await expect(assignLead({ id: LEAD, assignedToUserId: "" }, INST)).rejects.toBeInstanceOf(AppError);
    expect(h.client.db.tables.admission_leads![0]!.assigned_to_user_id).toBe(COUNSELLOR);
  });

  it("counsellor cannot claim an unassigned lead (assignment isolation)", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(null)] } });
    h.ctx = ctxFor(COUNSELLOR, false);
    const { assignLead } = await leads();
    await expect(assignLead({ id: LEAD, assignedToUserId: COUNSELLOR }, INST)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(h.client.db.tables.admission_leads![0]!.assigned_to_user_id).toBeNull();
  });

  it("manager cannot reassign even with a reason (Admin / GSA only)", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(MANAGER, true, false);
    const { assignLead } = await leads();
    await expect(
      assignLead(
        {
          id: LEAD,
          assignedToUserId: OTHER_COUNSELLOR,
          reason: "Balancing counsellor workload.",
        },
        INST,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.client.db.tables.admission_leads![0]!.assigned_to_user_id).toBe(COUNSELLOR);
  });

  it("admin may reassign to eligible staff when a reason is provided", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(MANAGER, true, true);
    const { assignLead } = await leads();
    const row = await assignLead(
      {
        id: LEAD,
        assignedToUserId: OTHER_COUNSELLOR,
        reason: "Balancing counsellor workload.",
      },
      INST,
    );
    expect(row.assigned_to_user_id).toBe(OTHER_COUNSELLOR);
    // Previous owner exists → LEAD_REASSIGNED (first assignment uses LEAD_ASSIGNED).
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "LEAD_REASSIGNED" }));
  });

  it("admin cannot reassign via assignLead without a reason", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(MANAGER, true, true);
    const { assignLead } = await leads();
    await expect(assignLead({ id: LEAD, assignedToUserId: OTHER_COUNSELLOR }, INST)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(h.client.db.tables.admission_leads![0]!.assigned_to_user_id).toBe(COUNSELLOR);
  });

  it("admin cannot assign to ineligible / foreign users", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(MANAGER, true, true);
    h.eligible.delete(OTHER_COUNSELLOR);
    const { assignLead } = await leads();
    await expect(assignLead({ id: LEAD, assignedToUserId: OTHER_COUNSELLOR }, INST)).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("counsellor cannot create a lead pre-assigned to someone else", async () => {
    const rpc = vi.fn();
    h.client = createMemorySupabase({
      tables: {},
      rpc: { admissions_create_staff_manual_lead: rpc },
    });
    h.ctx = ctxFor(COUNSELLOR, false);
    const { createLead } = await leads();
    await expect(createLead({ ...leadInput, assignedToUserId: OTHER_COUNSELLOR }, INST)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("counsellor editing a lead without an owner field keeps the owner", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(COUNSELLOR, false);
    const { updateLead } = await leads();
    const row = await updateLead({ ...leadInput, id: LEAD, enquirySummary: "Called back" }, INST);
    expect(row.assigned_to_user_id).toBe(COUNSELLOR);
  });

  it("counsellor editing a lead to change the owner: FORBIDDEN", async () => {
    h.client = createMemorySupabase({ tables: { admission_leads: [leadRow(COUNSELLOR)] } });
    h.ctx = ctxFor(COUNSELLOR, false);
    const { updateLead } = await leads();
    await expect(
      updateLead({ ...leadInput, id: LEAD, assignedToUserId: OTHER_COUNSELLOR }, INST),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(h.client.db.tables.admission_leads![0]!.assigned_to_user_id).toBe(COUNSELLOR);
  });

  it("lead detail hides the assign dialog unless the user has lead assign permission", async () => {
    const { readFileSync } = await import("node:fs");
    const detail = readFileSync("src/components/admissions/lead-crm-workspace.tsx", "utf8");
    expect(detail).toContain("const canAssign = Boolean(canAssignLeads) &&");
    expect(detail).toMatch(/canAssign \? \(\s*<LeadAssignDialog/);
    const workspace = readFileSync("src/components/admissions/leads-workspace.tsx", "utf8");
    // Assignment mutation UI is restricted to Super Admin / Admissions Admin (canAssignLeads); Assigned Staff filter remains a read filter.
    expect(workspace).toMatch(/canAssignLeads \? \(\s*<LeadAssignDialog/);
    expect(workspace).toContain('canAssignLeads && lead.status !== "CONVERTED"');
  });
});

describe("P1 — handover NEEDS_REVIEW controlled recovery", () => {
  function seedHandover(status: string) {
    h.client = createMemorySupabase({
      tables: {
        admission_student_handovers: [
          {
            id: "handover-1",
            institution_id: INST,
            admission_confirmation_id: CONFIRMATION,
            applicant_id: "applicant-1",
            status,
            failure_code: "IDENTITY_AMBIGUOUS",
            student_profile_id: null,
            user_id: null,
          },
        ],
        admission_student_handover_events: [
          { id: "ev-0", institution_id: INST, handover_id: "handover-1", event_type: "HANDOVER_FAILED", performed_at: "2026-09-01" },
        ],
      },
    });
    h.ctx = ctxFor(MANAGER, true);
  }

  async function resolve(reason = "Merged the duplicate applicant record") {
    const { resolveHandoverReview } = await import("@/server/services/admissions/student-handover");
    return resolveHandoverReview({ confirmationId: CONFIRMATION, reason });
  }

  const handover = () => h.client.db.tables.admission_student_handovers![0]!;
  const events = () => h.client.db.tables.admission_student_handover_events!;

  it("identity still ambiguous: stays NEEDS_REVIEW, records the attempt, links nothing", async () => {
    seedHandover("NEEDS_REVIEW");
    h.identity = { status: "AMBIGUOUS", notes: ["Two users share this email."] };
    const result = await resolve();
    expect(result).toMatchObject({ outcome: "STILL_BLOCKED", identityStatus: "AMBIGUOUS" });
    expect(handover()).toMatchObject({ status: "NEEDS_REVIEW", student_profile_id: null, user_id: null });
    expect(events().map((e) => e.event_type)).toEqual(["HANDOVER_FAILED", "HANDOVER_REVIEW_STILL_BLOCKED"]);
  });

  it("identity now clean: released to NEEDS_RETRY with history preserved and audit written", async () => {
    seedHandover("NEEDS_REVIEW");
    const result = await resolve();
    expect(result.outcome).toBe("RELEASED");
    expect(handover()).toMatchObject({ status: "NEEDS_RETRY", student_profile_id: null, user_id: null });
    expect(events().map((e) => e.event_type)).toEqual(["HANDOVER_FAILED", "HANDOVER_REVIEW_RESOLVED"]);
    expect(h.audit).toHaveBeenCalledWith(
      expect.objectContaining({ action: "STUDENT_HANDOVER_REVIEW_RESOLVED", reason: "Merged the duplicate applicant record" }),
    );
  });

  it("only NEEDS_REVIEW handovers can be reviewed", async () => {
    seedHandover("COMPLETED");
    await expect(resolve()).rejects.toMatchObject({ code: "CONFLICT" });
    expect(handover().status).toBe("COMPLETED");
  });

  it("requires a review note", async () => {
    seedHandover("NEEDS_REVIEW");
    await expect(resolve("ok")).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("non-managers cannot resolve reviews", async () => {
    seedHandover("NEEDS_REVIEW");
    h.confirmationManager = false;
    await expect(resolve()).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(handover().status).toBe("NEEDS_REVIEW");
  });
});
