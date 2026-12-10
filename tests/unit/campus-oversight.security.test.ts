import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";

const INST_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const INST_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
const USER = "cccccccc-cccc-4ccc-8ccc-ccccccccccc3";
const ALU = "11111111-1111-4111-8111-111111111111";
const MUST = "22222222-2222-4222-8222-222222222222";
const CLOSED = "33333333-3333-4333-8333-333333333333";
const FOREIGN = "44444444-4444-4444-8444-444444444444";

type Row = Record<string, unknown>;
type Session = {
  user: { id: string; institution_id: string; status: string };
  roles: Array<"GLOBAL_SUPER_ADMIN" | "SUPER_ADMIN" | "FACULTY" | "STUDENT">;
  moduleRoles: [];
};

const state = vi.hoisted(() => ({
  session: null as Session | null,
  cookie: null as string | null,
  cookieSets: [] as Array<{ name: string; value: string; options: Record<string, unknown> }>,
  failCampuses: false,
  queries: [] as Array<{ table: string; filters: Array<[string, unknown]> }>,
  rpcs: [] as Array<{ name: string; args: Record<string, unknown> }>,
  rows: {} as Record<string, Row[]>,
}));

function queryBuilder(table: string) {
  const filters: Array<[string, unknown]> = [];
  const run = () => {
    state.queries.push({
      table,
      filters: filters.map(([column, value]) => [column, value] as [string, unknown]),
    });
    if (table === "campuses" && state.failCampuses) {
      return { data: null, error: { code: "57014", message: "statement timeout" }, count: null };
    }
    const rows = (state.rows[table] ?? []).filter((row) =>
      filters.every(([column, value]) => row[column] === value),
    );
    return { data: rows, error: null, count: rows.length };
  };
  const builder = {
    select() {
      return builder;
    },
    eq(column: string, value: unknown) {
      filters.push([column, value]);
      return builder;
    },
    is() {
      return builder;
    },
    in() {
      return builder;
    },
    or() {
      return builder;
    },
    order() {
      return builder;
    },
    range() {
      return builder;
    },
    limit() {
      return builder;
    },
    maybeSingle() {
      const result = run();
      return Promise.resolve({
        data: Array.isArray(result.data) ? (result.data[0] ?? null) : null,
        error: result.error,
      });
    },
    then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
      return Promise.resolve(run()).then(onFulfilled, onRejected);
    },
  };
  return builder;
}

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "issm_campus_view" && state.cookie ? { value: state.cookie } : undefined,
    set: (name: string, value: string, options: Record<string, unknown>) => {
      state.cookieSets.push({ name, value, options });
      state.cookie = value;
    },
  }),
}));
vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));
vi.mock("@/server/authz/require-user", () => ({
  requireActiveUser: async () => {
    if (!state.session) throw new AppError("UNAUTHENTICATED", "Sign in required.");
    return state.session;
  },
  requireGlobalSuperAdmin: async () => {
    if (!state.session) throw new AppError("UNAUTHENTICATED", "Sign in required.");
    const allowed =
      state.session.roles.includes("GLOBAL_SUPER_ADMIN") || state.session.roles.includes("SUPER_ADMIN");
    if (!allowed) throw new AppError("FORBIDDEN", "You do not have access.");
    return state.session;
  },
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    from: (table: string) => queryBuilder(table),
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpcs.push({ name, args });
      return { data: null, error: null };
    },
  }),
}));

import { resolveCampusView } from "@/lib/campus/view-context";
import { setCampusViewAction } from "@/server/actions/campus-view";
import {
  listActiveCampuses,
  listInstitutionCampuses,
  loadStudentCampusIndicator,
  loadSuperAdminCampusView,
  resolveActorCampusId,
  updateCampus,
} from "@/server/services/campuses/access";
import { getGlobalSuperAdminDashboard } from "@/server/services/global-admin/dashboard";
import { listOperationalPlatformUsers } from "@/server/services/global-admin/platform-access";
import { getPlatformDataOverview } from "@/server/services/global-admin/platform-data";

function session(roles: Session["roles"], institutionId = INST_A): Session {
  return {
    user: { id: USER, institution_id: institutionId, status: "ACTIVE" },
    roles,
    moduleRoles: [],
  };
}

function seedCampuses() {
  state.rows.campuses = [
    { id: ALU, code: "ALU", name: "Alagappa", display_order: 1, status: "ACTIVE", institution_id: INST_A },
    { id: MUST, code: "MUST", name: "Malaysian", display_order: 2, status: "ACTIVE", institution_id: INST_A },
    { id: CLOSED, code: "OLD", name: "Closed", display_order: 3, status: "INACTIVE", institution_id: INST_A },
    { id: FOREIGN, code: "OTHER", name: "Other College", display_order: 1, status: "ACTIVE", institution_id: INST_B },
  ];
}

beforeEach(() => {
  state.session = session(["GLOBAL_SUPER_ADMIN"]);
  state.cookie = null;
  state.cookieSets = [];
  state.failCampuses = false;
  state.queries = [];
  state.rpcs = [];
  state.rows = {};
  seedCampuses();
});

describe("campus oversight security", () => {
  it("stops platform, directory, and dashboard reads when the campus query fails", async () => {
    state.failCampuses = true;

    await expect(listActiveCampuses()).rejects.toMatchObject({
      code: "INTERNAL_ERROR",
      safeMessage: "Campuses could not be loaded.",
    });
    await expect(getPlatformDataOverview()).rejects.toMatchObject({
      safeMessage: "Campuses could not be loaded.",
    });
    await expect(listOperationalPlatformUsers()).rejects.toMatchObject({
      safeMessage: "Campuses could not be loaded.",
    });
    await expect(getGlobalSuperAdminDashboard()).rejects.toMatchObject({
      safeMessage: "Campuses could not be loaded.",
    });

    const tables = state.queries.map((query) => query.table);
    expect(tables).toContain("campuses");
    expect(tables).not.toContain("admission_leads");
    expect(tables).not.toContain("users");
    expect(tables).not.toContain("user_campus_access");
    const campusFilters = state.queries.find((query) => query.table === "campuses")?.filters;
    expect(campusFilters).toContainEqual(["institution_id", INST_A]);
  });

  it("returns only the signed-in institution and keeps a successful empty list distinct from failure", async () => {
    const active = await listActiveCampuses();
    expect(active.map((campus) => campus.id)).toEqual([ALU, MUST]);

    const all = await listInstitutionCampuses();
    expect(all.map((campus) => campus.id)).toEqual([ALU, MUST, CLOSED]);
    expect(all.map((campus) => campus.id)).not.toContain(FOREIGN);

    state.rows.campuses = [];
    state.queries = [];
    await expect(listActiveCampuses()).resolves.toEqual([]);
    expect(state.queries[0]?.filters).toContainEqual(["institution_id", INST_A]);
    expect(state.queries[0]?.filters).toContainEqual(["status", "ACTIVE"]);
  });

  it("uses the authenticated institution when the session changes", async () => {
    state.session = session(["GLOBAL_SUPER_ADMIN"], INST_B);
    const active = await listActiveCampuses();
    expect(active.map((campus) => campus.id)).toEqual([FOREIGN]);
    expect(state.queries[0]?.filters).toContainEqual(["institution_id", INST_B]);
  });

  it("ignores cookie and query ids that are not active in the caller institution", async () => {
    state.cookie = FOREIGN;
    const fromCookie = await loadSuperAdminCampusView();
    expect(fromCookie?.selected).toBeNull();
    expect(fromCookie?.campuses.map((campus) => campus.id)).toEqual([ALU, MUST]);

    state.cookie = ALU;
    const fromQuery = await loadSuperAdminCampusView(FOREIGN);
    expect(fromQuery?.selected?.id).toBe(ALU);

    state.cookie = null;
    const inactive = await loadSuperAdminCampusView(CLOSED);
    expect(inactive?.selected).toBeNull();

    const action = await setCampusViewAction(FOREIGN);
    expect(action).toEqual({ ok: false, message: "Choose an active campus in your institution." });
    expect(state.cookieSets).toEqual([]);

    const closed = await setCampusViewAction(CLOSED);
    expect(closed.ok).toBe(false);
    expect(state.cookieSets).toEqual([]);
  });

  it("keeps a valid Global Super Admin selection and rejects ordinary users", async () => {
    state.cookie = MUST;
    const view = await loadSuperAdminCampusView(ALU);
    expect(view?.selected?.id).toBe(ALU);
    expect(view?.interaction).toBe("selector");

    const saved = await setCampusViewAction(MUST);
    expect(saved).toEqual({ ok: true });
    expect(state.cookieSets[0]).toMatchObject({
      name: "issm_campus_view",
      value: MUST,
      options: { httpOnly: true, sameSite: "lax", path: "/" },
    });

    state.session = session(["SUPER_ADMIN"]);
    const legacy = await loadSuperAdminCampusView();
    expect(legacy?.selected?.id).toBe(MUST);

    state.session = session(["FACULTY"]);
    state.queries = [];
    state.rpcs = [];
    await expect(loadSuperAdminCampusView()).resolves.toBeNull();
    await expect(listInstitutionCampuses()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateCampus({ campusId: FOREIGN, name: "Taken", displayOrder: 1, status: "ACTIVE" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const denied = await setCampusViewAction(ALU);
    expect(denied).toEqual({
      ok: false,
      message: "Campus switching is only available for multi-campus staff.",
    });
    expect(state.queries.map((query) => query.table)).not.toContain("campuses");
    expect(state.rpcs).toEqual([]);

    state.session = session(["GLOBAL_SUPER_ADMIN"]);
    await updateCampus({ campusId: ALU, name: "Alagappa Campus", displayOrder: 1, status: "INACTIVE" });
    expect(state.rpcs).toEqual([
      {
        name: "update_campus",
        args: {
          p_campus_id: ALU,
          p_name: "Alagappa Campus",
          p_display_order: 1,
          p_status: "INACTIVE",
          p_reason: null,
        },
      },
    ]);
  });

  it("does not expose another institution through staff grants or student profiles", async () => {
    state.session = session(["FACULTY"]);
    state.rows.user_campus_access = [
      { user_id: USER, institution_id: INST_B, campus_id: FOREIGN, status: "ACTIVE" },
    ];
    await expect(resolveActorCampusId()).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.rows.user_campus_access = [
      { user_id: USER, institution_id: INST_A, campus_id: ALU, status: "ACTIVE" },
      { user_id: USER, institution_id: INST_B, campus_id: FOREIGN, status: "ACTIVE" },
    ];
    await expect(resolveActorCampusId()).resolves.toBe(ALU);

    state.session = session(["STUDENT"]);
    state.rows.student_profiles = [
      { user_id: USER, institution_id: INST_A, current_campus_id: FOREIGN },
    ];
    await expect(loadStudentCampusIndicator()).resolves.toBeNull();
    const campusLookup = state.queries.filter((query) => query.table === "campuses").at(-1);
    expect(campusLookup?.filters).toContainEqual(["id", FOREIGN]);
    expect(campusLookup?.filters).toContainEqual(["institution_id", INST_A]);
  });

  it("still resolves only an active campus inside the supplied list", () => {
    const view = resolveCampusView({
      isGlobalSuperAdmin: true,
      campuses: [
        { id: ALU, code: "ALU", name: "Alagappa", displayOrder: 1, status: "ACTIVE" },
        { id: CLOSED, code: "OLD", name: "Closed", displayOrder: 3, status: "INACTIVE" },
      ],
      requestedCampusId: CLOSED,
      cookieCampusId: FOREIGN,
    });
    expect(view?.selected).toBeNull();
    expect(view?.campuses.map((campus) => campus.id)).toEqual([ALU]);
    expect(resolveCampusView({ isGlobalSuperAdmin: false, campuses: [], requestedCampusId: ALU })).toBeNull();
  });
});
