import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase } from "../helpers/memory-supabase";
import { listLeads } from "@/server/services/admissions/leads";
import {
  buildIssmServerPageMeta,
  resolveIssmServerPaginationControls,
} from "@/lib/datatable/server-page";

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
vi.mock("@/server/services/timetable/timezone", () => ({
  getInstitutionTimezone: async () => "Asia/Kolkata",
}));

const ACTOR = "10000000-0000-4000-8000-000000000001";
const OTHER = "10000000-0000-4000-8000-000000000002";
const INST = "20000000-0000-4000-8000-000000000001";
const REAL_SCOPE = "30000000-0000-4000-8000-000000000001";
const TEST_SCOPE = "30000000-0000-4000-8000-000000000002";

function makeLeads(
  count: number,
  options?: {
    assignedTo?: string | null;
    scopeId?: string | null;
    prefix?: string;
    status?: string;
    dayStart?: number;
  },
) {
  const assignedTo = options?.assignedTo === undefined ? ACTOR : options.assignedTo;
  const scopeId = options?.scopeId === undefined ? REAL_SCOPE : options.scopeId;
  const prefix = options?.prefix ?? "LD";
  const status = options?.status ?? "NEW";
  const baseMs = Date.UTC(2026, 10, options?.dayStart ?? 1, 0, 0, 0);
  return Array.from({ length: count }, (_, idx) => {
    const seq = idx + 1;
    const id = `00000000-0000-4000-8000-${String(seq).padStart(12, "0")}`;
    const createdAt = new Date(baseMs + seq * 1000).toISOString();
    return {
      id,
      institution_id: INST,
      lead_number: `${prefix}-${String(seq).padStart(4, "0")}`,
      first_name: `Lead ${seq}`,
      middle_name: null,
      last_name: "Applicant",
      email: `lead${seq}@example.test`,
      mobile: `98000${String(seq).padStart(5, "0")}`,
      alternate_mobile: null,
      programme_id: null,
      admission_program_offering_id: null,
      college_name: null,
      college_degree: null,
      source: "WEBSITE",
      primary_source_id: null,
      status,
      assigned_to_user_id: assignedTo,
      enquiry_summary: null,
      next_follow_up_at: null,
      converted_applicant_id: null,
      converted_application_id: null,
      converted_at: null,
      external_provider: null,
      external_lead_id: null,
      external_form_or_campaign: null,
      intake_received_at: null,
      scope_id: scopeId,
      created_at: createdAt,
      updated_at: createdAt,
      created_by: ACTOR,
      updated_by: ACTOR,
      deleted_at: null,
    };
  });
}

let context: {
  session: { user: { id: string; institution_id: string } };
  canManageLeadOps: boolean;
  canViewUnassignedLeads: boolean;
  admissionsRole: string;
};
let policy: Record<string, unknown>;
let authenticated: ReturnType<typeof createMemorySupabase> & {
  auth: { getClaims: ReturnType<typeof vi.fn> };
};
let service: ReturnType<typeof createMemorySupabase>;

function setupStore(leadRows: Record<string, unknown>[]) {
  authenticated = Object.assign(
    createMemorySupabase({
      tables: {
        users: [{ id: ACTOR, full_name: "Admin User", email: "admin@issm.test" }],
        programmes: [],
        admission_lead_sources: [],
        admission_lead_calls: [],
        admission_lead_crm_events: [],
        admission_communication_jobs: [],
      },
      rpc: {
        current_app_user_institution_id: () => policy.current_app_user_institution_id,
        is_admissions_leads_reader: () => policy.is_admissions_leads_reader,
        is_admissions_lead_ops_manager: () => policy.is_admissions_lead_ops_manager,
        current_app_user_data_class: () => policy.current_app_user_data_class,
      },
    }),
    {
      auth: {
        getClaims: vi.fn(async () => ({
          data: { claims: { sub: ACTOR, role: "authenticated" } },
          error: null,
        })),
      },
    },
  );
  service = createMemorySupabase({
    tables: {
      data_scopes: [
        { id: REAL_SCOPE, kind: "REAL", institution_id: INST, "data_scope_memberships.user_id": ACTOR },
        { id: TEST_SCOPE, kind: "TEST", institution_id: INST, "data_scope_memberships.user_id": OTHER },
      ],
      admission_leads: leadRows,
      admission_lead_calls: [],
      admission_lead_crm_events: [],
      admission_communication_jobs: [],
    },
  });
}

beforeEach(() => {
  context = {
    session: { user: { id: ACTOR, institution_id: INST } },
    canManageLeadOps: true,
    canViewUnassignedLeads: true,
    admissionsRole: "MODULE_ADMIN",
  };
  policy = {
    current_app_user_institution_id: INST,
    is_admissions_leads_reader: true,
    is_admissions_lead_ops_manager: true,
    current_app_user_data_class: "REAL",
  };
});

describe("Admissions Leads pagination regression (423 records / 50 per page)", () => {
  it("paginates all 423 My Leads cleanly across 9 pages with no duplicates/missing rows and clamps page 10+", async () => {
    const myLeads = makeLeads(423, { assignedTo: ACTOR, scopeId: REAL_SCOPE, prefix: "MY" });
    const otherLeads = makeLeads(25, { assignedTo: OTHER, scopeId: REAL_SCOPE, prefix: "OT" }).map(
      (row, idx) => ({ ...row, id: `10000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}` }),
    );
    const testLeads = makeLeads(15, { assignedTo: ACTOR, scopeId: TEST_SCOPE, prefix: "TS" }).map(
      (row, idx) => ({ ...row, id: `20000000-0000-4000-8000-${String(idx + 1).padStart(12, "0")}` }),
    );
    setupStore([...myLeads, ...otherLeads, ...testLeads]);

    const seenIds = new Set<string>();
    for (let page = 1; page <= 9; page++) {
      const result = await listLeads({
        queue: "MY",
        page,
        pageSize: 50,
        skipAttribution: true,
      });
      expect(result.total).toBe(423);
      expect(result.totalExact).toBe(true);
      expect(result.page).toBe(page);
      expect(result.pageSize).toBe(50);
      expect(result.rows.length).toBe(page < 9 ? 50 : 23);

      const meta = buildIssmServerPageMeta(result.total, result.page, result.pageSize);
      expect(meta.totalPages).toBe(9);
      const nav = resolveIssmServerPaginationControls({
        safePage: meta.page,
        totalPages: meta.totalPages,
        rowCount: result.rows.length,
        pageSize: result.pageSize,
        totalExact: result.totalExact,
        loading: false,
      });
      expect(nav.canGoPrev).toBe(page > 1);
      expect(nav.canGoNext).toBe(page < 9);
      expect(nav.serverHasMore).toBe(false);

      if (page === 9) {
        expect(meta.from).toBe(401);
        expect(meta.to).toBe(423);
        expect(nav.canGoNext).toBe(false);
      }

      for (const row of result.rows) {
        expect(seenIds.has(row.id)).toBe(false);
        seenIds.add(row.id);
      }
    }
    expect(seenIds.size).toBe(423);

    // Direct request beyond page 9 clamps cleanly back to page 9 (records 401–423).
    const page10 = await listLeads({ queue: "MY", page: 10, pageSize: 50, skipAttribution: true });
    expect(page10.page).toBe(9);
    expect(page10.total).toBe(423);
    expect(page10.totalExact).toBe(true);
    expect(page10.rows).toHaveLength(23);

    const page12 = await listLeads({ queue: "MY", page: 12, pageSize: 50, skipAttribution: true });
    expect(page12.page).toBe(9);
    expect(page12.total).toBe(423);
    expect(page12.rows).toHaveLength(23);
  });

  it("never lets keyset cursor shrink exact count when skipCount is false", async () => {
    const myLeads = makeLeads(120, { assignedTo: ACTOR, scopeId: REAL_SCOPE });
    setupStore(myLeads);

    const page1 = await listLeads({ queue: "MY", page: 1, pageSize: 50, skipAttribution: true });
    expect(page1.total).toBe(120);
    const last = page1.rows[page1.rows.length - 1];

    const page2WithCursorAndCount = await listLeads({
      queue: "MY",
      page: 2,
      pageSize: 50,
      afterCreatedAt: last.created_at,
      afterId: last.id,
      skipCount: false,
      skipAttribution: true,
    });
    expect(page2WithCursorAndCount.total).toBe(120);
    expect(page2WithCursorAndCount.totalExact).toBe(true);
    expect(page2WithCursorAndCount.rows).toHaveLength(50);
  });

  it.each([
    ["MODULE_ADMIN", true, true],
    ["ADMISSIONS_MANAGER", true, false],
    ["ADMISSIONS_OFFICER", false, false],
    ["COUNSELLOR", false, false],
  ] as const)(
    "preserves exact pagination bounds for role %s across page sizes",
    async (role, isManager, canViewUnassigned) => {
      context.admissionsRole = role;
      context.canManageLeadOps = isManager;
      context.canViewUnassignedLeads = canViewUnassigned;
      policy.is_admissions_lead_ops_manager = isManager;

      const myLeads = makeLeads(65, { assignedTo: ACTOR, scopeId: REAL_SCOPE });
      setupStore(myLeads);

      const p1 = await listLeads({ queue: "MY", page: 1, pageSize: 20, skipAttribution: true });
      expect(p1).toMatchObject({ total: 65, totalExact: true, page: 1, pageSize: 20 });
      expect(p1.rows).toHaveLength(20);

      const p4 = await listLeads({ queue: "MY", page: 4, pageSize: 20, skipAttribution: true });
      expect(p4).toMatchObject({ total: 65, totalExact: true, page: 4, pageSize: 20 });
      expect(p4.rows).toHaveLength(5);

      const clamped = await listLeads({ queue: "MY", page: 9, pageSize: 20, skipAttribution: true });
      expect(clamped).toMatchObject({ total: 65, totalExact: true, page: 4, pageSize: 20 });
      expect(clamped.rows).toHaveLength(5);
    },
  );
});

describe("IssmDataTable server pagination controls (all modules)", () => {
  it("disables Next on final page when total is an exact multiple of pageSize", () => {
    const meta = buildIssmServerPageMeta(450, 9, 50);
    expect(meta).toMatchObject({ page: 9, totalPages: 9, from: 401, to: 450 });
    const nav = resolveIssmServerPaginationControls({
      safePage: meta.page,
      totalPages: meta.totalPages,
      rowCount: 50,
      pageSize: 50,
      totalExact: true,
      loading: false,
    });
    expect(nav.serverHasMore).toBe(false);
    expect(nav.canGoNext).toBe(false);
    expect(nav.canGoPrev).toBe(true);
  });

  it("disables Prev and Next while loading even if stale rows are full", () => {
    const nav = resolveIssmServerPaginationControls({
      safePage: 9,
      totalPages: 9,
      rowCount: 50,
      pageSize: 50,
      totalExact: false,
      loading: true,
    });
    expect(nav.serverHasMore).toBe(false);
    expect(nav.canGoPrev).toBe(false);
    expect(nav.canGoNext).toBe(false);
  });

  it("wires serverTotalExact through LeadDeskDataTable and LeadsWorkspace without prefetching past final page", () => {
    const root = path.resolve(__dirname, "../..");
    const tableSrc = readFileSync(
      path.join(root, "src/components/datatable/issm-data-table.tsx"),
      "utf8",
    );
    const deskTableSrc = readFileSync(
      path.join(root, "src/components/admissions/lead-desk-data-table.tsx"),
      "utf8",
    );
    const workspaceSrc = readFileSync(
      path.join(root, "src/components/admissions/leads-workspace.tsx"),
      "utf8",
    );

    expect(tableSrc).toContain("serverTotalExact = true");
    expect(tableSrc).toContain("resolveIssmServerPaginationControls");
    expect(deskTableSrc).toContain("serverTotalExact={totalExact}");
    expect(workspaceSrc).toContain("totalExact={deskListTotalExact}");
    expect(workspaceSrc).toContain("if (nextPage > maxPages) return;");
    expect(workspaceSrc).toContain("mobilePageNav.canGoNext");
  });
});
