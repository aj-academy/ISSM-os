import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase } from "../helpers/memory-supabase";
import { AppError } from "@/lib/errors/app-error";

vi.mock("server-only", () => ({}));

const INST = "bbbbbbbb-0000-4000-8000-000000000001";
const PROG_MBA = "bbbbbbbb-2222-4000-8000-000000000001";
const PROG_PGDM = "bbbbbbbb-2222-4000-8000-000000000002";
const ADMIN = "bbbbbbbb-4444-4000-8000-000000000001";
const MANAGER = "bbbbbbbb-4444-4000-8000-000000000002";
const COUNSELLOR_A = "bbbbbbbb-4444-4000-8000-000000000003";
const COUNSELLOR_B = "bbbbbbbb-4444-4000-8000-000000000004";
const COUNSELLOR_C = "bbbbbbbb-4444-4000-8000-000000000005";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof createMemorySupabase>,
  ctx: null as unknown as Record<string, unknown>,
  audit: vi.fn(),
  leadOpsAllowed: true,
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));
vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => h.client,
  isServiceRoleConfigured: () => true,
}));
vi.mock("@/server/services/admissions/lead-read-access", () => ({
  loadServiceLeadReadAccess: async (_institutionId: string, actorUserId: string) => ({
    supabase: h.client,
    authenticated: h.client,
    empty: false,
    assignedToUserId: h.ctx?.canManageLeadOps ? null : actorUserId,
    scopeIds: [],
    includeUnscoped: true,
  }),
  applyLeadReadAccess: (q: { eq: (col: string, val: unknown) => unknown }, access: { assignedToUserId?: string | null }) =>
    access?.assignedToUserId ? q.eq("assigned_to_user_id", access.assignedToUserId) : q,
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
      throw new AppError("FORBIDDEN", "Only lead-ops managers can assign leads.");
    }
    return h.ctx;
  },
  requireAdmissionsReassignLeads: async () => {
    if (!h.leadOpsAllowed) {
      throw new AppError("FORBIDDEN", "Only lead-ops managers can reassign leads.");
    }
    return h.ctx;
  },
}));

function makeCtx(userId: string, admissionsRole: string, canManageLeadOps: boolean) {
  return {
    session: {
      user: { id: userId, institution_id: INST },
      roles: [canManageLeadOps ? "MODULE_ADMIN" : "COUNSELLOR"],
    },
    canManageLeadOps,
    canManageLeads: true,
    canAssignLeads: canManageLeadOps,
    canViewUnassignedLeads: canManageLeadOps,
    admissionsRole,
  };
}

function makeLead(index: number, owner: string | null, extras: Record<string, unknown> = {}) {
  const num = String(index).padStart(4, "0");
  return {
    id: `bbbbbbbb-1111-4000-8000-00000000${num}`,
    institution_id: INST,
    lead_number: `ISSM-LEAD-2026-${num}`,
    status: index % 5 === 0 ? "QUALIFIED" : "NEW",
    first_name: `Lead${num}`,
    middle_name: null,
    last_name: "Student",
    email: `lead${num}@example.test`,
    mobile: `980000${num}`,
    alternate_mobile: null,
    programme_id: index % 2 === 0 ? PROG_MBA : PROG_PGDM,
    admission_program_offering_id: null,
    source: index % 3 === 0 ? "SHIKSHA" : "WEBSITE",
    enquiry_summary: null,
    assigned_to_user_id: owner,
    next_follow_up_at: null,
    converted_applicant_id: null,
    converted_application_id: null,
    converted_at: null,
    deleted_at: null,
    // Intentionally share timestamps in groups of 5 to verify deterministic tie-breaking by id.
    created_at: `2026-11-${String(1 + Math.floor(index / 5)).padStart(2, "0")}T10:00:00.000Z`,
    updated_at: `2026-11-${String(1 + Math.floor(index / 5)).padStart(2, "0")}T10:00:00.000Z`,
    ...extras,
  };
}

beforeEach(() => {
  h.audit.mockReset().mockResolvedValue(undefined);
  h.leadOpsAllowed = true;
  h.ctx = makeCtx(ADMIN, "ADMISSIONS_ADMIN", true);

  // 65 leads: 25 Counsellor A, 20 Counsellor B, 20 Unassigned.
  const leads: Record<string, unknown>[] = [];
  for (let i = 1; i <= 65; i += 1) {
    const owner = i <= 25 ? COUNSELLOR_A : i <= 45 ? COUNSELLOR_B : null;
    leads.push(makeLead(i, owner));
  }

  h.client = createMemorySupabase({
    tables: {
      admission_leads: leads,
      admission_lead_assignment_events: [],
      admission_lead_crm_events: [],
      admission_crm_tasks: [],
      admissions_staff_memberships: [
        {
          user_id: COUNSELLOR_A,
          institution_id: INST,
          status: "ACTIVE",
          role_code: "COUNSELLOR",
          users: { id: COUNSELLOR_A, full_name: "Counsellor Alpha", status: "ACTIVE" },
        },
        {
          user_id: COUNSELLOR_B,
          institution_id: INST,
          status: "ACTIVE",
          role_code: "COUNSELLOR",
          users: { id: COUNSELLOR_B, full_name: "Counsellor Beta", status: "ACTIVE" },
        },
        {
          user_id: COUNSELLOR_C,
          institution_id: INST,
          status: "ACTIVE",
          role_code: "COUNSELLOR",
          users: { id: COUNSELLOR_C, full_name: "Counsellor Gamma", status: "ACTIVE" },
        },
      ],
    },
  });
});

describe("Lead Desk count & pagination parity", () => {
  it("summary card count equals accessible filtered records across every page for Admin", async () => {
    h.ctx = makeCtx(ADMIN, "ADMISSIONS_ADMIN", true);
    const { listLeads, countLeadQueues } = await import("@/server/services/admissions/leads");

    const counts = await countLeadQueues(null, { filters: { source: "SHIKSHA" } });
    const seenIds = new Set<string>();
    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(counts.ALL / pageSize));

    for (let p = 1; p <= totalPages; p += 1) {
      const res = await listLeads({ page: p, pageSize, source: "SHIKSHA" });
      expect(res.total).toBe(counts.ALL);
      expect(res.page).toBe(p);
      expect(res.rows.length).toBeGreaterThan(0);
      for (const row of res.rows) {
        expect(seenIds.has(row.id)).toBe(false);
        seenIds.add(row.id);
      }
    }
    expect(seenIds.size).toBe(counts.ALL);
  });

  it("clamps out-of-range page requests to the final valid page instead of returning empty", async () => {
    h.ctx = makeCtx(MANAGER, "ADMISSIONS_MANAGER", true);
    const { listLeads } = await import("@/server/services/admissions/leads");

    const res = await listLeads({ page: 99, pageSize: 20 });
    expect(res.total).toBe(65);
    expect(res.page).toBe(4); // ceil(65 / 20) = 4
    expect(res.rows).toHaveLength(5);
  });

  it("enforces strict counsellor isolation across summary counts and all pages", async () => {
    const { listLeads, countLeadQueues } = await import("@/server/services/admissions/leads");

    h.ctx = makeCtx(COUNSELLOR_A, "COUNSELLOR", false);
    const countsA = await countLeadQueues(null, {});
    expect(countsA.ALL).toBe(25);
    expect(countsA.MY).toBe(25);
    expect(countsA.UNASSIGNED).toBe(0);

    const page1A = await listLeads({ page: 1, pageSize: 10, queue: "ALL" });
    const page3A = await listLeads({ page: 3, pageSize: 10, queue: "ALL" });
    expect(page1A.total).toBe(25);
    expect(page1A.rows).toHaveLength(10);
    expect(page3A.rows).toHaveLength(5);
    expect([...page1A.rows, ...page3A.rows].every((r) => r.assigned_to_user_id === COUNSELLOR_A)).toBe(
      true,
    );

    h.ctx = makeCtx(COUNSELLOR_B, "COUNSELLOR", false);
    const countsB = await countLeadQueues(null, {});
    expect(countsB.ALL).toBe(20);
    const page2B = await listLeads({ page: 2, pageSize: 10, queue: "ALL" });
    expect(page2B.total).toBe(20);
    expect(page2B.rows).toHaveLength(10);
    expect(page2B.rows.every((r) => r.assigned_to_user_id === COUNSELLOR_B)).toBe(true);
  });
});

describe("Reassignment history recording, filtering, and role isolation", () => {
  it("creates exactly one history event per reassignment and preserves the complete chain", async () => {
    h.ctx = makeCtx(MANAGER, "ADMISSIONS_MANAGER", true);
    const { reassignLead, listAssignmentEvents } = await import(
      "@/server/services/admissions/lead-assignment"
    );

    const leadId = "bbbbbbbb-1111-4000-8000-000000000001";
    await reassignLead({
      leadId,
      newAssigneeUserId: COUNSELLOR_B,
      reason: "Workload balancing",
      adminRemarks: "Moved from A to B",
    });

    const eventsAfterFirst = await listAssignmentEvents(leadId);
    expect(eventsAfterFirst).toHaveLength(1);
    expect(eventsAfterFirst[0]).toMatchObject({
      event_type: "LEAD_REASSIGNED",
      previous_owner_user_id: COUNSELLOR_A,
      new_owner_user_id: COUNSELLOR_B,
      reason: "Workload balancing",
      admin_remarks: "Moved from A to B",
      performed_by: MANAGER,
    });

    // Second reassignment preserves the first event and appends a second.
    await reassignLead({
      leadId,
      newAssigneeUserId: COUNSELLOR_C,
      reason: "Regional specialization",
    });

    const eventsAfterSecond = await listAssignmentEvents(leadId);
    expect(eventsAfterSecond).toHaveLength(2);

    // Receiving counsellor (C) can view the lead's reassignment history.
    h.ctx = makeCtx(COUNSELLOR_C, "COUNSELLOR", false);
    const visibleToC = await listAssignmentEvents(leadId);
    expect(visibleToC).toHaveLength(2);

    // Unrelated counsellor (A, no longer assigned) cannot access the lead or its history.
    h.ctx = makeCtx(COUNSELLOR_A, "COUNSELLOR", false);
    await expect(listAssignmentEvents(leadId)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("filters reassignment history by status, previous/new assignee, actor, source, programme and enforces counsellor scope", async () => {
    const lead1 = "bbbbbbbb-1111-4000-8000-000000000003"; // source SHIKSHA, PROG_PGDM, owner COUNSELLOR_A
    const lead2 = "bbbbbbbb-1111-4000-8000-000000000026"; // source WEBSITE, PROG_MBA, owner COUNSELLOR_B

    h.client = createMemorySupabase({
      tables: {
        admission_leads: [
          makeLead(3, COUNSELLOR_A, { source: "SHIKSHA", programme_id: PROG_PGDM }),
          makeLead(26, COUNSELLOR_B, { source: "WEBSITE", programme_id: PROG_MBA }),
        ],
        admission_lead_assignment_events: [
          {
            id: "evt-1",
            institution_id: INST,
            lead_id: lead1,
            event_type: "LEAD_REASSIGNED",
            previous_owner_user_id: COUNSELLOR_B,
            new_owner_user_id: COUNSELLOR_A,
            performed_by: MANAGER,
            performed_at: "2026-11-18T10:00:00.000Z",
            reason: "Reassigned to Alpha",
            admin_remarks: "Priority follow-up",
            lead: {
              lead_number: "ISSM-LEAD-2026-0003",
              first_name: "Lead0003",
              last_name: "Student",
              source: "SHIKSHA",
              programme_id: PROG_PGDM,
              assigned_to_user_id: COUNSELLOR_A,
              deleted_at: null,
              programmes: { code: "PGDM", name: "PGDM" },
            },
            previous_owner: { full_name: "Counsellor Beta" },
            new_owner: { full_name: "Counsellor Alpha" },
            performer: { full_name: "Admissions Manager" },
          },
          {
            id: "evt-2",
            institution_id: INST,
            lead_id: lead2,
            event_type: "LEAD_ASSIGNED",
            previous_owner_user_id: null,
            new_owner_user_id: COUNSELLOR_B,
            performed_by: ADMIN,
            performed_at: "2026-11-17T10:00:00.000Z",
            reason: "Initial assignment",
            admin_remarks: null,
            lead: {
              lead_number: "ISSM-LEAD-2026-0026",
              first_name: "Lead0026",
              last_name: "Student",
              source: "WEBSITE",
              programme_id: PROG_MBA,
              assigned_to_user_id: COUNSELLOR_B,
              deleted_at: null,
              programmes: { code: "MBA", name: "MBA" },
            },
            previous_owner: null,
            new_owner: { full_name: "Counsellor Beta" },
            performer: { full_name: "Admissions Admin" },
          },
        ],
      },
    });

    const { listAssignmentHistoryPage } = await import(
      "@/server/services/admissions/lead-assignment"
    );

    // Admin sees both events, and filters narrow cleanly.
    h.ctx = makeCtx(ADMIN, "ADMISSIONS_ADMIN", true);
    const allAdmin = await listAssignmentHistoryPage({ page: 1, pageSize: 25 });
    expect(allAdmin.total).toBe(2);

    const onlyReassigned = await listAssignmentHistoryPage({
      reassignmentStatus: "REASSIGNED",
      previousAssigneeId: COUNSELLOR_B,
      newAssigneeId: COUNSELLOR_A,
      reassignedById: MANAGER,
      historySource: "SHIKSHA",
      historyProgrammeId: PROG_PGDM,
    });
    expect(onlyReassigned.total).toBe(1);
    expect(onlyReassigned.rows[0]?.id).toBe("evt-1");

    // Counsellor A sees ONLY events for leads currently assigned to Counsellor A.
    h.ctx = makeCtx(COUNSELLOR_A, "COUNSELLOR", false);
    const forCounsellorA = await listAssignmentHistoryPage({ page: 1, pageSize: 25 });
    expect(forCounsellorA.total).toBe(1);
    expect(forCounsellorA.rows[0]?.lead_id).toBe(lead1);

    // Counsellor C (unrelated) sees 0 events.
    h.ctx = makeCtx(COUNSELLOR_C, "COUNSELLOR", false);
    const forCounsellorC = await listAssignmentHistoryPage({ page: 1, pageSize: 25 });
    expect(forCounsellorC.total).toBe(0);
    expect(forCounsellorC.rows).toHaveLength(0);
  });
});

describe("Migration & UI contracts", () => {
  it("defines additive indexes and fail-closed RPCs with strict search_path and revokes", () => {
    const sql = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261219120000_admissions_lead_desk_pagination_and_reassignment_history.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("admission_leads_inst_active_created_id_idx");
    expect(sql).toContain("admission_leads_inst_assignee_active_created_id_idx");
    expect(sql).toContain("admissions_list_assignment_history");
    expect(sql).toContain("admissions_list_lead_assignment_events");
    expect(sql).toContain("admissions_assignment_history_filter_options");
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toContain("from public, anon");
    expect(sql).toContain("to authenticated");
    expect(sql).toContain("l.assigned_to_user_id = v_user_id");
    expect(sql).not.toMatch(/\bdrop\s+table\b|\bdelete\s+from\b|\btruncate\b/i);
  });

  it("defines environment-neutral single-RPC queue count and staff workload aggregation", () => {
    const sql = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261219140000_admissions_lead_desk_queue_counts_rpc.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("admissions_count_lead_queues_filtered");
    expect(sql).toContain("admissions_staff_active_lead_counts");
    expect(sql).toContain("security invoker");
    expect(sql).toContain("set search_path = pg_catalog, public");
    expect(sql).toContain("from public, anon");
    expect(sql).toContain("to authenticated");
    const sqlBody = sql.replace(/^--.*$/gm, "");
    expect(sqlBody).not.toContain("scope_id");
    expect(sql).not.toMatch(/\bdrop\s+table\b|\bdelete\s+from\b|\btruncate\b/i);

    const leadsService = readFileSync("src/server/services/admissions/leads.ts", "utf8");
    expect(leadsService).toContain("admissions_count_lead_queues_filtered");
    expect(leadsService).toContain("count_admission_lead_queues_scoped");
    expect(leadsService).toContain("countActiveAssignedLeadsByUsers");
  });

  it("wires LeadAssignmentChain into both Lead Profile and Lead Workspace Drawer", () => {
    const crm = readFileSync("src/components/admissions/lead-crm-workspace.tsx", "utf8");
    const drawer = readFileSync("src/components/admissions/lead-workspace-drawer.tsx", "utf8");
    expect(crm).toContain("LeadAssignmentChain");
    expect(drawer).toContain("LeadAssignmentChain");
  });
});
