import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createMemorySupabase } from "../helpers/memory-supabase";
import { AppError } from "@/lib/errors/app-error";

vi.mock("server-only", () => ({}));

const INST = "aaaaaaaa-0000-4000-8000-000000000001";
const LEAD_A = "aaaaaaaa-1111-4000-8000-000000000001";
const LEAD_B = "aaaaaaaa-1111-4000-8000-000000000002";
const COUNSELLOR_A = "aaaaaaaa-4444-4000-8000-000000000001";
const COUNSELLOR_B = "aaaaaaaa-4444-4000-8000-000000000002";
const MANAGER = "aaaaaaaa-4444-4000-8000-000000000003";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  ctx: null as unknown as Record<string, unknown>,
  audit: vi.fn(),
  eligible: new Set<string>(),
  leadOpsAllowed: true,
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));
vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => h.client,
  isServiceRoleConfigured: () => false,
}));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/audit/write-audit", () => ({ writeAuditLog: h.audit }));
vi.mock("@/server/services/academic-masters/hierarchy", () => ({
  resolveInstitutionId: (sessionInstitutionId: string) => sessionInstitutionId,
}));
vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: async () => "Asia/Kolkata",
}));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsLeadsWriter: async () => h.ctx,
  requireAdmissionsUser: async () => h.ctx,
  requireAdmissionsLeadOpsManager: async () => {
    if (!h.leadOpsAllowed) {
      throw new AppError("FORBIDDEN", "Only a lead-ops manager can manage assignment settings.");
    }
    return h.ctx;
  },
  requireAdmissionsAssignLeads: async () => {
    if (!h.leadOpsAllowed) {
      throw new AppError(
        "FORBIDDEN",
        "Only a Global Super Admin or Admissions Admin can assign or reassign leads.",
      );
    }
    return h.ctx;
  },
  requireAdmissionsReassignLeads: async () => {
    if (!h.leadOpsAllowed) {
      throw new AppError(
        "FORBIDDEN",
        "Only a Global Super Admin or Admissions Admin can assign or reassign leads.",
      );
    }
    return h.ctx;
  },
}));

function ctxFor(
  userId: string,
  canManageLeadOps: boolean,
  options: { canViewUnassignedLeads?: boolean; admissionsRole?: string } = {},
) {
  const canViewUnassignedLeads =
    options.canViewUnassignedLeads ?? false;
  const admissionsRole =
    options.admissionsRole ??
    (canManageLeadOps ? "ADMISSIONS_MANAGER" : "COUNSELLOR");
  return {
    session: {
      user: { id: userId, institution_id: INST },
      roles: [canManageLeadOps ? "MODULE_ADMIN" : "COUNSELLOR"],
    },
    canManageLeadOps,
    canAssignLeads: canViewUnassignedLeads,
    canViewUnassignedLeads,
    admissionsRole,
  } as {
    session: { user: { id: string; institution_id: string }; roles: string[] };
    canManageLeadOps: boolean;
    canAssignLeads: boolean;
    canViewUnassignedLeads: boolean;
    admissionsRole: string;
  };
}

function leadRow(id: string, owner: string | null, extras: Record<string, unknown> = {}) {
  return {
    id,
    institution_id: INST,
    lead_number: `L-${id.slice(-4)}`,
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
    deleted_at: null,
    created_at: "2026-11-01T00:00:00.000Z",
    updated_at: "2026-11-01T00:00:00.000Z",
    ...extras,
  };
}

beforeEach(() => {
  h.eligible = new Set([COUNSELLOR_A, COUNSELLOR_B, MANAGER]);
  h.audit.mockReset().mockResolvedValue(undefined);
  h.leadOpsAllowed = true;
  h.ctx = ctxFor(COUNSELLOR_A, false);
  h.client = createMemorySupabase({
    tables: {
      admission_leads: [
        leadRow(LEAD_A, COUNSELLOR_A),
        leadRow(LEAD_B, COUNSELLOR_B, { first_name: "Bina", mobile: "9800000002" }),
        leadRow("aaaaaaaa-1111-4000-8000-000000000003", null, { first_name: "Unassigned" }),
      ],
      admission_lead_assignment_events: [],
      admission_crm_tasks: [],
    },
  });
});

describe("counsellor lead access helpers", () => {
  it("limits portfolio browse to Admissions Admin / GSA and the current assignee", async () => {
    const {
      canAccessAssignedLead,
      assertCanAccessAssignedLead,
      resolveCounsellorListOwnerFilter,
      isCounsellorLeadScoped,
    } = await import("@/server/services/admissions/lead-access");

    type ScopeCtx = Parameters<typeof canAccessAssignedLead>[0];
    const counsellor = ctxFor(COUNSELLOR_A, false) as unknown as ScopeCtx;
    const manager = ctxFor(MANAGER, true, {
      canViewUnassignedLeads: false,
      admissionsRole: "ADMISSIONS_MANAGER",
    }) as unknown as ScopeCtx;
    const admin = ctxFor(MANAGER, true, {
      canViewUnassignedLeads: true,
      admissionsRole: "ADMISSIONS_ADMIN",
    }) as unknown as ScopeCtx;

    expect(canAccessAssignedLead(counsellor, COUNSELLOR_A)).toBe(true);
    expect(canAccessAssignedLead(counsellor, COUNSELLOR_B)).toBe(false);
    expect(canAccessAssignedLead(counsellor, null)).toBe(false);
    expect(canAccessAssignedLead(manager, COUNSELLOR_B)).toBe(false);
    expect(canAccessAssignedLead(manager, MANAGER)).toBe(true);
    expect(canAccessAssignedLead(manager, null)).toBe(false);
    expect(canAccessAssignedLead(admin, null)).toBe(true);
    expect(canAccessAssignedLead(admin, COUNSELLOR_B)).toBe(true);

    expect(() => assertCanAccessAssignedLead(counsellor, COUNSELLOR_B)).toThrowError(AppError);
    expect(isCounsellorLeadScoped(counsellor)).toBe(true);
    expect(isCounsellorLeadScoped(manager)).toBe(true);
    expect(resolveCounsellorListOwnerFilter(counsellor).forcedOwnerId).toBe(COUNSELLOR_A);
    expect(resolveCounsellorListOwnerFilter(counsellor).rejectUnassignedQueue).toBe(true);
    expect(resolveCounsellorListOwnerFilter(manager).forcedOwnerId).toBe(MANAGER);
    expect(resolveCounsellorListOwnerFilter(manager).rejectUnassignedQueue).toBe(true);
    expect(resolveCounsellorListOwnerFilter(admin).rejectUnassignedQueue).toBe(false);
  });
});

describe("list/get lead isolation", () => {
  it("listLeads returns only the counsellor portfolio even when queue=ALL", async () => {
    h.ctx = ctxFor(COUNSELLOR_A, false);
    const { listLeads } = await import("@/server/services/admissions/leads");
    const result = await listLeads({ page: 1, pageSize: 50, queue: "ALL" });
    expect(result.rows.every((row) => row.assigned_to_user_id === COUNSELLOR_A)).toBe(true);
    expect(result.rows.some((row) => row.id === LEAD_B)).toBe(false);
  });

  it("listLeads returns empty for counsellor UNASSIGNED queue", async () => {
    h.ctx = ctxFor(COUNSELLOR_A, false);
    const { listLeads } = await import("@/server/services/admissions/leads");
    const result = await listLeads({ page: 1, pageSize: 50, queue: "UNASSIGNED" });
    expect(result.rows).toEqual([]);
    expect(result.total).toBe(0);
  });

  it("getLead hides another counsellor's lead", async () => {
    h.ctx = ctxFor(COUNSELLOR_A, false);
    const { getLead } = await import("@/server/services/admissions/leads");
    await expect(getLead(LEAD_B)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("getLead allows the assigned counsellor", async () => {
    h.ctx = ctxFor(COUNSELLOR_A, false);
    const { getLead } = await import("@/server/services/admissions/leads");
    const lead = await getLead(LEAD_A);
    expect(lead.id).toBe(LEAD_A);
  });

  it("manager cannot read another counsellor's lead without admin grant", async () => {
    h.ctx = ctxFor(MANAGER, true, {
      canViewUnassignedLeads: false,
      admissionsRole: "ADMISSIONS_MANAGER",
    });
    const { getLead, listLeads } = await import("@/server/services/admissions/leads");
    await expect(getLead(LEAD_B)).rejects.toMatchObject({ code: "NOT_FOUND" });
    const listed = await listLeads({ page: 1, pageSize: 50, queue: "ALL" });
    expect(listed.rows.every((row) => row.assigned_to_user_id === MANAGER)).toBe(true);
  });

  it("admissions admin can read any institution lead", async () => {
    h.ctx = ctxFor(MANAGER, true, {
      canViewUnassignedLeads: true,
      admissionsRole: "ADMISSIONS_ADMIN",
    });
    const { getLead, listLeads } = await import("@/server/services/admissions/leads");
    await expect(getLead(LEAD_B)).resolves.toMatchObject({ id: LEAD_B });
    const listed = await listLeads({ page: 1, pageSize: 50, queue: "ALL" });
    expect(listed.rows.length).toBeGreaterThanOrEqual(2);
  });
});

describe("reassignment authorization", () => {
  it("blocks counsellor direct reassignment API", async () => {
    h.leadOpsAllowed = false;
    h.ctx = ctxFor(COUNSELLOR_A, false);
    const { reassignLead } = await import("@/server/services/admissions/lead-assignment");
    await expect(
      reassignLead({
        leadId: LEAD_A,
        newAssigneeUserId: COUNSELLOR_B,
        reason: "Should be denied",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("manager reassignment preserves lead id and writes audit event", async () => {
    h.leadOpsAllowed = true;
    h.ctx = ctxFor(MANAGER, true);
    vi.doMock("@/server/services/admissions/lead-assignment", async (orig) => {
      const mod = await orig<typeof import("@/server/services/admissions/lead-assignment")>();
      return {
        ...mod,
        assertAssigneeEligible: vi.fn(async () => undefined),
      };
    });
    // assertAssigneeEligible is imported by lead-assignment itself; mock via eligible membership table.
    h.client = createMemorySupabase({
      tables: {
        admission_leads: [leadRow(LEAD_A, COUNSELLOR_A)],
        admission_lead_assignment_events: [],
        admission_crm_tasks: [
          {
            id: "aaaaaaaa-5555-4000-8000-000000000001",
            institution_id: INST,
            lead_id: LEAD_A,
            title: "Call back",
            assigned_to_user_id: COUNSELLOR_A,
            status: "OPEN",
          },
        ],
        admissions_staff_memberships: [
          {
            user_id: COUNSELLOR_B,
            institution_id: INST,
            status: "ACTIVE",
            role_code: "COUNSELLOR",
            users: { id: COUNSELLOR_B, status: "ACTIVE" },
          },
        ],
      },
    });

    const { reassignLead } = await import("@/server/services/admissions/lead-assignment");
    const row = await reassignLead({
      leadId: LEAD_A,
      newAssigneeUserId: COUNSELLOR_B,
      reason: "Workload balancing",
      adminRemarks: "10-day inactivity",
      expectedPreviousOwnerUserId: COUNSELLOR_A,
    });
    expect(row.id).toBe(LEAD_A);
    expect(row.assigned_to_user_id).toBe(COUNSELLOR_B);
    expect(h.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "LEAD_REASSIGNED" }));
  });
});

describe("migration + UI contracts", () => {
  it("RLS migration scopes counsellor visibility to assigned_to_user_id", () => {
    const sql = readFileSync(
      "supabase/migrations/20261113130000_admissions_counsellor_lead_assignment_scope.sql",
      "utf8",
    );
    expect(sql).toContain("admissions_lead_row_visible");
    expect(sql).toContain("role_code = 'COUNSELLOR'");
    expect(sql).toContain("p_assigned_to_user_id = auth.uid()");
    expect(sql).toContain("operation_batch_id");
    expect(sql).toContain("inactivity_threshold_days");
  });

  it("fail-closed RLS migration removes institution-wide else-true for non-ops readers", () => {
    const sql = readFileSync(
      "supabase/migrations/20261113140000_admissions_lead_visibility_fail_closed.sql",
      "utf8",
    );
    expect(sql).toContain("admissions_lead_row_visible");
    expect(sql).toContain("is_admissions_lead_ops_manager()");
    expect(sql).toContain("p_assigned_to_user_id = auth.uid()");
    expect(sql).not.toMatch(/\belse\s+true\b/i);
    expect(sql).toMatch(/else\s*\(\s*p_assigned_to_user_id is not null/i);
    expect(sql).toContain("set search_path = public");
  });

  it("COUNSELLOR staff role forces assignment scope even when canManageLeadOps is wrongly true", async () => {
    const { canAccessAssignedLead, isCounsellorLeadScoped } = await import(
      "@/server/services/admissions/lead-access"
    );
    type ScopeCtx = Parameters<typeof canAccessAssignedLead>[0];
    const misTagged = {
      ...ctxFor(COUNSELLOR_A, true),
      admissionsRole: "COUNSELLOR",
      canManageLeadOps: true,
    } as unknown as ScopeCtx;
    expect(isCounsellorLeadScoped(misTagged)).toBe(true);
    expect(canAccessAssignedLead(misTagged, COUNSELLOR_A)).toBe(true);
    expect(canAccessAssignedLead(misTagged, COUNSELLOR_B)).toBe(false);
    expect(canAccessAssignedLead(misTagged, null)).toBe(false);
  });

  it("leads workspace hides unassigned queue for non–lead-ops", () => {
    const workspace = readFileSync("src/components/admissions/leads-workspace.tsx", "utf8");
    const subnav = readFileSync("src/components/admissions/lead-desk-subnav.tsx", "utf8");
    expect(workspace).toContain('canManageLeadOps ? "All" : "My Assigned Leads"');
    expect(workspace).toContain("canViewUnassignedLeads");
    expect(workspace).toContain('key: "UNASSIGNED"');
    expect(workspace).toContain("LeadDeskSubnav");
    expect(workspace).toContain("canManageLeadOps={canManageLeadOps}");
    expect(subnav).toContain('href: "/admissions/leads/inactive"');
    expect(subnav).toContain("Inactive Leads");
  });

  it("inactive leads page redirects counsellors", () => {
    const page = readFileSync("src/app/(protected)/admissions/leads/inactive/page.tsx", "utf8");
    expect(page).toContain("if (!ctx.canManageLeadOps)");
    expect(page).toContain('redirect("/admissions/leads")');
    expect(page).toContain("listInactiveAssignedLeads");
  });
});
