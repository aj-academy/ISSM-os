import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const COUNSELLOR_A = "aaaaaaaa-4444-4000-8000-000000000001";
const ADMIN_A = "aaaaaaaa-4444-4000-8000-000000000009";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockClient = ReturnType<typeof createMemorySupabase> & { rpc: any };

const h = vi.hoisted(() => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: null as any as MockClient,
  ctx: null as unknown as Record<string, unknown>,
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));
vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => h.client,
  // Keep RPC / two-wave auth path under test; lean buckets covered separately.
  isServiceRoleConfigured: () => false,
}));
vi.mock("@/lib/env/public", async (orig) => ({
  ...(await orig<typeof import("@/lib/env/public")>()),
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: async () => "Asia/Kolkata",
}));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsUser: async () => h.ctx,
  requireAdmissionsLeadsWriter: async () => h.ctx,
  requireAdmissionsLeadOpsManager: async () => h.ctx,
}));

function ctxFor(userId: string, canManageLeadOps: boolean, admissionsRole: string) {
  const canViewUnassignedLeads =
    canManageLeadOps && admissionsRole === "ADMISSIONS_ADMIN";
  return {
    session: {
      user: { id: userId, institution_id: INST_A },
      roles: [canManageLeadOps ? "MODULE_ADMIN" : "COUNSELLOR"],
    },
    canManageLeadOps,
    canAssignLeads: canViewUnassignedLeads,
    canViewUnassignedLeads,
    admissionsRole,
  };
}

const migrationSql = readFileSync(
  path.resolve(
    process.cwd(),
    "supabase/migrations/20261123160000_lead_desk_performance_optimization.sql",
  ),
  "utf8",
).replace(/\r\n/g, "\n");

describe("get_admission_lead_queue_counts — SQL security & migration contracts", () => {
  it("uses SECURITY INVOKER so table RLS and TEST/REAL operational_scope_visible remain enforced", () => {
    expect(migrationSql).toContain("SECURITY INVOKER");
    expect(migrationSql).not.toMatch(/CREATE[\s\S]*?SECURITY\s+DEFINER/i);
    expect(migrationSql).toContain("SET LOCAL lock_timeout = '5s';");
  });

  it("revokes execution from PUBLIC, anon, and service_role and grants only to authenticated", () => {
    expect(migrationSql).toContain(
      "REVOKE ALL ON FUNCTION public.get_admission_lead_queue_counts(uuid, uuid, timestamptz, timestamptz, uuid[], boolean)\n  FROM PUBLIC, anon, service_role;",
    );
    expect(migrationSql).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_admission_lead_queue_counts(uuid, uuid, timestamptz, timestamptz, uuid[], boolean)\n  TO authenticated;",
    );
  });

  it("verifies authenticated identity, institution membership, user match, and counsellor scope server-side", () => {
    expect(migrationSql).toContain("IF v_uid IS NULL OR NOT public.is_admissions_leads_reader() THEN");
    expect(migrationSql).toContain("v_institution_id := public.current_app_user_institution_id();");
    expect(migrationSql).toContain(
      "IF p_institution_id IS NULL OR p_institution_id IS DISTINCT FROM v_institution_id THEN",
    );
    expect(migrationSql).toContain("IF p_user_id IS NULL OR p_user_id IS DISTINCT FROM v_uid THEN");
    expect(migrationSql).toContain("v_is_lead_ops := public.is_admissions_lead_ops_manager();");
    expect(migrationSql).toContain(
      "IF NOT v_is_lead_ops AND COALESCE(p_counsellor_scoped, false) = false THEN",
    );
    expect(migrationSql).toContain(
      "RAISE EXCEPTION 'Forbidden: counsellors cannot access institution-wide lead counts'",
    );
  });
});

describe("countLeadQueues — negative authorization & fail-closed RPC tests", () => {
  beforeEach(() => {
    h.ctx = ctxFor(COUNSELLOR_A, false, "COUNSELLOR");
    h.client = createMemorySupabase({
      tables: {
        admission_leads: [
          {
            id: "aaaaaaaa-1111-4000-8000-000000000001",
            institution_id: INST_A,
            assigned_to_user_id: COUNSELLOR_A,
            status: "QUALIFIED",
            next_follow_up_at: null,
            deleted_at: null,
          },
        ],
      },
    });
  });

  it("denies cross-institution parameter spoofing (42501) without falling back or returning zeros", async () => {
    h.client.rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "42501", message: "Forbidden: cross-institution access denied" },
    });
    const { countLeadQueues } = await import("@/server/services/admissions/leads");
    await expect(countLeadQueues()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("denies caller user impersonation (42501) fail-closed", async () => {
    h.client.rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "42501", message: "Forbidden: caller user mismatch" },
    });
    const { countLeadQueues } = await import("@/server/services/admissions/leads");
    await expect(countLeadQueues()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("denies counsellor institution-wide count bypass attempts (42501) fail-closed", async () => {
    h.client.rpc = vi.fn().mockResolvedValue({
      data: null,
      error: {
        code: "42501",
        message: "Forbidden: counsellors cannot access institution-wide lead counts",
      },
    });
    const { countLeadQueues } = await import("@/server/services/admissions/leads");
    await expect(countLeadQueues()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("denies anonymous or unauthorized non-Admissions callers (42501) fail-closed", async () => {
    h.client.rpc = vi.fn().mockResolvedValue({
      data: null,
      error: {
        code: "42501",
        message: "Forbidden: caller is not an authorized admissions reader",
      },
    });
    const { countLeadQueues } = await import("@/server/services/admissions/leads");
    await expect(countLeadQueues()).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("enforces counsellor scope in RPC arguments and zeroes UNASSIGNED/ASSIGNED totals for counsellors", async () => {
    h.ctx = ctxFor(COUNSELLOR_A, false, "COUNSELLOR");
    h.client.rpc = vi.fn().mockResolvedValue({
      data: {
        ALL: 1,
        MY: 1,
        UNASSIGNED: 99,
        ASSIGNED: 99,
        NEEDS_FOLLOW_UP: 0,
        OVERDUE: 0,
        QUALIFIED: 1,
        CONVERTED: 0,
      },
      error: null,
    });
    const { countLeadQueues } = await import("@/server/services/admissions/leads");
    const counts = await countLeadQueues();
    expect(h.client.rpc).toHaveBeenCalledWith(
      "get_admission_lead_queue_counts",
      expect.objectContaining({
        p_institution_id: INST_A,
        p_user_id: COUNSELLOR_A,
        p_counsellor_scoped: true,
      }),
    );
    expect(counts.ALL).toBe(1);
    expect(counts.MY).toBe(1);
    expect(counts.UNASSIGNED).toBe(0);
    expect(counts.ASSIGNED).toBe(0);
  });

  it("falls back to two-wave queries only when the RPC routine is not yet deployed (42883 / PGRST202)", async () => {
    h.ctx = ctxFor(ADMIN_A, true, "ADMISSIONS_ADMIN");
    h.client.rpc = vi.fn().mockResolvedValue({
      data: null,
      error: {
        code: "PGRST202",
        message: "Could not find the function public.get_admission_lead_queue_counts in the schema cache",
      },
    });
    const { countLeadQueues } = await import("@/server/services/admissions/leads");
    const counts = await countLeadQueues();
    expect(counts.ALL).toBe(1);
    expect(counts.QUALIFIED).toBe(1);
  });
});
