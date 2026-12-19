import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase } from "../helpers/memory-supabase";
import { countLeadQueues, listLeads } from "@/server/services/admissions/leads";
import {
  loadDashboardPrimaryIntelligence,
  loadDashboardSecondaryIntelligence,
} from "@/server/services/admissions/dashboard-intelligence";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsUser: async () => context,
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => authenticated,
}));
vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => service,
  isServiceRoleConfigured: () => true,
}));
vi.mock("@/server/services/admissions/business-journey-snapshots", () => ({
  loadBusinessJourneySnapshots: async () => new Map(),
}));

const ACTOR = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const INST = "20000000-0000-4000-8000-000000000001";
const OTHER_INST = "20000000-0000-4000-8000-000000000002";
const REAL_MEMBER = "30000000-0000-4000-8000-000000000001";
const REAL_NONMEMBER = "30000000-0000-4000-8000-000000000002";
const TEST_MEMBER = "30000000-0000-4000-8000-000000000003";
const TEST_NONMEMBER = "30000000-0000-4000-8000-000000000004";
const FOREIGN_SCOPE = "30000000-0000-4000-8000-000000000005";

const dashboardInput = {
  institutionId: INST,
  actorUserId: ACTOR,
  timeZone: "UTC",
  datePreset: "CUSTOM",
  customFrom: "2026-11-01",
  customTo: "2026-11-01",
};
const queueOptions = {
  todayStart: "2026-11-02T00:00:00.000Z",
  todayEnd: "2026-11-02T23:59:59.999Z",
};
const desk = () => listLeads({ page: 1, pageSize: 50, queue: "ALL", skipAttribution: true });

function lead(id: string, scopeId: string | null, overrides = {}) {
  return {
    id,
    institution_id: INST,
    assigned_to_user_id: ACTOR,
    scope_id: scopeId,
    status: "QUALIFIED",
    next_follow_up_at: "2026-11-01T10:00:00.000Z",
    created_at: "2026-11-01T09:00:00.000Z",
    deleted_at: null,
    ...overrides,
  };
}

function dataScope(id: string, kind: "REAL" | "TEST", member: string, institution_id = INST) {
  return {
    id,
    kind,
    institution_id,
    "data_scope_memberships.user_id": member,
  };
}

let context: {
  session: { user: { id: string; institution_id: string } };
  canManageLeadOps: boolean;
  canViewUnassignedLeads: boolean;
  admissionsRole: string;
};
let authenticated: ReturnType<typeof createMemorySupabase> & {
  auth: { getClaims: ReturnType<typeof vi.fn> };
};
let service: ReturnType<typeof createMemorySupabase>;
let policy: Record<string, unknown>;

beforeEach(() => {
  context = {
    session: { user: { id: ACTOR, institution_id: INST } },
    canManageLeadOps: true,
    canViewUnassignedLeads: false,
    admissionsRole: "ADMISSIONS_MANAGER",
  };
  policy = {
    current_app_user_institution_id: INST,
    is_admissions_leads_reader: true,
    is_admissions_lead_ops_manager: true,
    current_app_user_data_class: "REAL",
  };
  authenticated = Object.assign(createMemorySupabase({
    tables: {
      admission_communication_jobs: [
        { id: "visible-job", institution_id: INST, module_code: "ADMISSIONS", channel: "EMAIL", status: "PENDING" },
        { id: "academic-job", institution_id: INST, module_code: "ACADEMICS", channel: "EMAIL", status: "PENDING" },
      ],
    },
    rpc: {
      current_app_user_institution_id: () => policy.current_app_user_institution_id,
      is_admissions_leads_reader: () => policy.is_admissions_leads_reader,
      is_admissions_lead_ops_manager: () => policy.is_admissions_lead_ops_manager,
      current_app_user_data_class: () => policy.current_app_user_data_class,
    },
  }), {
    auth: {
      getClaims: vi.fn(async () => ({
        data: { claims: { sub: ACTOR, role: "authenticated" } },
        error: null,
      })),
    },
  });
  service = createMemorySupabase({
    tables: {
      data_scopes: [
        dataScope(REAL_MEMBER, "REAL", ACTOR),
        dataScope(REAL_NONMEMBER, "REAL", OTHER),
        dataScope(TEST_MEMBER, "TEST", ACTOR),
        dataScope(TEST_NONMEMBER, "TEST", OTHER),
        dataScope(FOREIGN_SCOPE, "REAL", ACTOR, OTHER_INST),
      ],
      admission_leads: [
        lead("legacy", null, { created_by: OTHER }),
        lead("real-member", REAL_MEMBER),
        lead("real-nonmember", REAL_NONMEMBER),
        lead("test-member", TEST_MEMBER),
        lead("test-nonmember", TEST_NONMEMBER),
        lead("other-owner", REAL_MEMBER, { assigned_to_user_id: OTHER }),
        lead("unassigned", REAL_MEMBER, { assigned_to_user_id: null }),
        lead("foreign-row", REAL_MEMBER, { institution_id: OTHER_INST }),
        lead("foreign-scope", FOREIGN_SCOPE),
        lead("unresolved-scope", "30000000-0000-4000-8000-000000000099"),
        lead("archived", REAL_MEMBER, { deleted_at: "2026-11-01T10:00:00.000Z" }),
      ],
      users: [{ id: OTHER, full_name: "Hidden identity", email: "hidden@example.test" }],
    },
  });
  vi.spyOn(service, "from");
  vi.spyOn(authenticated, "from");
  vi.spyOn(authenticated, "rpc");
});

describe("Production lead read authorization", () => {
  it.each([
    // Managers are portfolio-scoped: assigned-to-self only (no other-owner browse).
    ["REAL", ["legacy", "real-member"]],
    ["UNKNOWN", ["legacy", "real-member", "real-nonmember"]],
    ["TEST", ["test-member"]],
  ] as const)("scopes desk rows, exact totals and queue counts for %s actors", async (kind, ids) => {
    policy.current_app_user_data_class = kind;
    const result = await desk();
    expect(result.rows.map((row) => row.id).sort()).toEqual([...ids].sort());
    expect(result).toMatchObject({ total: ids.length, totalExact: true });
    expect(service.from).not.toHaveBeenCalledWith("users");

    const counts = await countLeadQueues(null, queueOptions);
    expect(counts.ALL).toBe(ids.length);
    expect(counts.QUALIFIED).toBe(ids.length);
    expect(counts.UNASSIGNED).toBe(0);
  });

  it("hydrates related identities through their authenticated policies", async () => {
    const result = await desk();
    expect(result.rows.find((row) => row.id === "legacy")?.created_by_name).toBeNull();
    expect(authenticated.from).toHaveBeenCalledWith("users");
    expect(service.from).not.toHaveBeenCalledWith("users");
  });

  it("enforces the database portfolio even when the app claims manager rights", async () => {
    policy.is_admissions_lead_ops_manager = false;
    const result = await desk();
    expect(result.rows.map((row) => row.id).sort()).toEqual(["legacy", "real-member"]);
    expect(await countLeadQueues(null, queueOptions)).toMatchObject({
      ALL: 2, MY: 2, UNASSIGNED: 0, ASSIGNED: 0, OVERDUE: 2,
    });

    const dashboard = await loadDashboardSecondaryIntelligence(dashboardInput);
    expect(dashboard.growthTrend.points.reduce((total, point) => total + point.newLeads, 0)).toBe(2);
  });

  it("preserves counsellor isolation when an app-scoped counsellor also has database manager rights", async () => {
    context.admissionsRole = "COUNSELLOR";
    expect((await desk()).rows.map((row) => row.id).sort()).toEqual(["legacy", "real-member"]);
    expect(await countLeadQueues(null, queueOptions)).toMatchObject({
      ALL: 2, MY: 2, UNASSIGNED: 0, ASSIGNED: 0,
    });
  });

  it.each([
    ["missing actor", () => { context.session.user.id = ""; }, "UNAUTHENTICATED"],
    ["wrong actor", () => { context.session.user.id = OTHER; }, "UNAUTHENTICATED"],
    ["wrong institution", () => { context.session.user.institution_id = OTHER_INST; }, "FORBIDDEN"],
    ["inactive or unauthorized reader", () => { policy.is_admissions_leads_reader = false; }, "FORBIDDEN"],
    ["vendor", () => { context.admissionsRole = "VENDOR_USER"; }, "FORBIDDEN"],
    ["missing actor class", () => { policy.current_app_user_data_class = null; }, "INTERNAL_ERROR"],
    ["missing manager result", () => { policy.is_admissions_lead_ops_manager = null; }, "INTERNAL_ERROR"],
  ] as const)("denies %s before any privileged table read", async (_label, configure, code) => {
    configure();
    await expect(desk()).rejects.toMatchObject({ code });
    await expect(countLeadQueues(null, queueOptions)).rejects.toMatchObject({ code });
    expect(service.from).not.toHaveBeenCalled();
  });

  it.each(["42501", "42P01", "42703", "PGRST200", "57014"])(
    "treats a failed scope lookup (%s) as unavailable across the desk, queues and Dashboard",
    async (code) => {
      const failure = {
        eq: () => failure,
        then: (resolve: (result: unknown) => unknown) =>
          Promise.resolve({ data: null, count: null, error: { code } }).then(resolve),
      };
      const { from } = createMemorySupabase(service.db);
      vi.mocked(service.from).mockImplementation((table) => table === "data_scopes"
        ? { select: () => failure } as never
        : from(table));
      await expect(desk()).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
      await expect(countLeadQueues(null, queueOptions)).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
      await expect(loadDashboardSecondaryIntelligence(dashboardInput)).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
      expect((await loadDashboardPrimaryIntelligence(dashboardInput)).periodActivity.newLeads).toBeNull();
      expect(service.from).not.toHaveBeenCalledWith("admission_leads");
    },
  );

  it("rejects a truncated scope lookup before querying lead rows or counts", async () => {
    const truncated = {
      eq: () => truncated,
      then: (resolve: (result: unknown) => unknown) =>
        Promise.resolve({ data: [{ id: REAL_MEMBER }], count: 2, error: null }).then(resolve),
    };
    vi.mocked(service.from).mockReturnValueOnce({ select: () => truncated } as never);
    await expect(desk()).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(service.from).not.toHaveBeenCalledWith("admission_leads");
  });

  it("intersects drill-down IDs with the authorized portfolio and scope", async () => {
    policy.is_admissions_lead_ops_manager = false;
    const drillDown = { leadIds: ["real-member", "test-member", "other-owner", "foreign-row"] };
    const result = await listLeads({ page: 1, pageSize: 50, queue: "ALL" }, drillDown);
    expect(result.rows.map((row) => row.id)).toEqual(["real-member"]);
    expect((await countLeadQueues(drillDown, queueOptions)).ALL).toBe(1);
  });

  it.each(["REAL", "TEST"] as const)("handles a successful empty scope lookup for a %s actor", async (kind) => {
    policy.current_app_user_data_class = kind;
    service.db.tables.data_scopes = [];
    const result = await desk();
    expect(result.rows.map((row) => row.id)).toEqual(kind === "REAL" ? ["legacy"] : []);
    expect((await countLeadQueues(null, queueOptions)).ALL).toBe(kind === "REAL" ? 1 : 0);
    if (kind === "TEST") expect(service.from).not.toHaveBeenCalledWith("admission_leads");
  });

  it.each([undefined, OTHER])("denies a missing or spoofed Dashboard actor (%s)", async (actorUserId) => {
    const input = { ...dashboardInput, actorUserId, counsellorLeadOwnerId: ACTOR };
    expect((await loadDashboardPrimaryIntelligence(input)).periodActivity.newLeads).toBeNull();
    await expect(loadDashboardSecondaryIntelligence(input)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(authenticated.rpc).not.toHaveBeenCalled();
    expect(service.from).not.toHaveBeenCalledWith("admission_leads");
  });

  it("does not retry Dashboard RPC permission errors through service role", async () => {
    vi.mocked(authenticated.rpc).mockResolvedValueOnce({
      data: null, error: { code: "42501", message: "Forbidden" },
    });
    expect((await loadDashboardPrimaryIntelligence(dashboardInput)).periodActivity.newLeads).toBeNull();
    expect(service.from).not.toHaveBeenCalledWith("admission_leads");
  });

  it("uses the selected date and excludes unassigned leads from manager growth", async () => {
    const sumNewLeads = async (canViewUnassignedLeads: boolean) => {
      const { growthTrend } = await loadDashboardSecondaryIntelligence({
        ...dashboardInput,
        canViewUnassignedLeads,
      });
      expect(growthTrend.complete).toBe(true);
      return growthTrend.points.reduce((total, point) => total + point.newLeads, 0);
    };
    expect(await sumNewLeads(true)).toBe(4);
    expect(await sumNewLeads(false)).toBe(3);
  });

  it("marks growth unavailable when a trend source fails", async () => {
    const failure = {
      select: () => failure,
      eq: () => failure,
      gte: () => failure,
      lte: () => failure,
      then: (resolve: (result: unknown) => unknown) =>
        Promise.resolve({ data: null, count: null, error: { code: "57014" } }).then(resolve),
    };
    const { from } = createMemorySupabase(authenticated.db);
    vi.mocked(authenticated.from).mockImplementation((table) =>
      table === "admission_confirmations" ? failure as never : from(table));
    const result = await loadDashboardSecondaryIntelligence(dashboardInput);
    expect(result.growthTrend).toMatchObject({ complete: false, points: [] });
    expect(result.communicationHealth?.emailJobsPending).toBe(1);
  });

  it("uses scoped exact counts on missing Dashboard RPC and authenticated communication health", async () => {
    vi.mocked(authenticated.rpc).mockResolvedValueOnce({
      data: null, error: { code: "42883", message: "Function does not exist" },
    });
    const result = await loadDashboardPrimaryIntelligence({ ...dashboardInput, includeCommunicationHealth: true });
    expect(result.periodActivity.newLeads).toBe(4);
    expect(result.communicationHealth?.emailJobsPending).toBe(1);
    expect(authenticated.from).toHaveBeenCalledWith("admission_communication_jobs");
    expect(service.from).not.toHaveBeenCalledWith("admission_communication_jobs");
  });

  it("does not launch a second lead count query on Dashboard RPC statement timeout", async () => {
    vi.mocked(authenticated.rpc).mockResolvedValueOnce({
      data: null, error: { code: "57014", message: "Statement timeout" },
    });
    const result = await loadDashboardPrimaryIntelligence({ ...dashboardInput, includeCommunicationHealth: true });
    expect(result.periodActivity.newLeads).toBeNull();
    expect(service.from).not.toHaveBeenCalledWith("admission_leads");
  });
});
