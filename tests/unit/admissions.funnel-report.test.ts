import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

vi.mock("server-only", () => ({}));

const INST_ID = "fc4973e1-e90b-4fb4-87f0-790646b0f7e0";
const USER_ID = "11111111-1111-4111-8111-111111111111";

type QueryResult = {
  data?: unknown[] | null;
  count?: number | null;
  error?: { code?: string; message?: string } | null;
};

let tableResults: Record<string, QueryResult> = {};
let recordedCalls: Array<{ table: string; method: string; args: unknown[] }> = [];

function createMockClient() {
  return {
    from(table: string) {
      const chain: Record<string, unknown> = {};
      for (const method of ["select", "eq", "in", "is", "not", "gte", "lte", "or", "order", "limit", "range"]) {
        chain[method] = (...args: unknown[]) => {
          recordedCalls.push({ table, method, args });
          return chain;
        };
      }
      chain.then = (resolve: (val: QueryResult) => void) => {
        const res = tableResults[table] ?? { data: null, count: 0, error: null };
        resolve(res);
      };
      return chain;
    },
  };
}

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsReportsViewer: vi.fn(async () => ({
    session: {
      user: { id: USER_ID, institution_id: INST_ID },
      dataClass: "REAL",
    },
    admissionsRole: "ADMISSIONS_ADMIN",
    canViewTeamReports: true,
    canViewUnassignedLeads: true,
  })),
}));

vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: vi.fn(async () => "Asia/Kolkata"),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: vi.fn(async () => createMockClient()),
}));

vi.mock("@/server/db/service-role-client", () => ({
  isServiceRoleConfigured: () => true,
  createServiceRoleClient: () => createMockClient(),
}));

vi.mock("@/server/services/admissions/lead-read-access", () => ({
  loadServiceLeadReadAccess: vi.fn(async () => ({
    supabase: createMockClient(),
    authenticated: createMockClient(),
    assignedToUserId: null,
    scopeIds: ["d0950702-4f6d-4df2-b6f9-fc82c6f13c55"],
    includeUnscoped: true,
    empty: false,
  })),
  applyLeadReadAccess: vi.fn((q: unknown) => q),
}));

describe("getFunnelReport error handling and count accuracy", () => {
  beforeEach(() => {
    tableResults = {};
    recordedCalls = [];
    vi.clearAllMocks();
  });

  it("never silently converts a 57014 statement timeout into zero leads", async () => {
    const { getFunnelReport, invalidateAdmissionsReportsForInstitution } = await import(
      "@/server/services/admissions/reporting"
    );
    invalidateAdmissionsReportsForInstitution(INST_ID);

    tableResults = {
      admission_leads: {
        count: null,
        error: { code: "57014", message: "canceling statement due to statement timeout" },
      },
      admission_applications: { count: 4, error: null },
      admission_eligibility_reviews: { count: 3, error: null },
      admission_interviews: { count: 0, error: null },
      admission_selection_decisions: { count: 0, error: null },
      admission_offers: { count: 0, error: null },
      admission_confirmations: { count: 0, error: null },
    };

    await expect(
      getFunnelReport({ datePreset: "CUSTOM", from: "2026-11-20", to: "2026-12-19" }),
    ).rejects.toThrow(AppError);
  });

  it("returns exact scoped active lead counts and genuine zeros for empty stages", async () => {
    const { getFunnelReport, invalidateAdmissionsReportsForInstitution } = await import(
      "@/server/services/admissions/reporting"
    );
    invalidateAdmissionsReportsForInstitution(INST_ID);

    tableResults = {
      admission_leads: { count: 27901, error: null },
      admission_applications: { count: 4, error: null },
      admission_eligibility_reviews: { count: 3, error: null },
      admission_interviews: { count: 0, error: null },
      admission_selection_decisions: { count: 0, error: null },
      admission_offers: { count: 0, error: null },
      admission_confirmations: { count: 0, error: null },
    };

    const report = await getFunnelReport({
      datePreset: "CUSTOM",
      from: "2026-11-20",
      to: "2026-12-19",
    });

    expect(report.summary.find((s) => s.label === "Leads")?.value).toBe(27901);
    expect(report.summary.find((s) => s.label === "Confirmed")?.value).toBe(0);
    expect(report.rows.find((r) => r.label === "Leads")?.count).toBe(27901);
    expect(report.rows.find((r) => r.label === "Application")?.count).toBe(4);
    expect(report.rows.find((r) => r.label === "Pre-Screening")?.count).toBe(3);

    // Verify deleted_at IS NULL is enforced on admission_leads
    const deletedFilter = recordedCalls.find(
      (c) => c.table === "admission_leads" && c.method === "is" && c.args[0] === "deleted_at" && c.args[1] === null,
    );
    expect(deletedFilter).toBeDefined();
  });
});
