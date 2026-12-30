import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";

vi.mock("server-only", () => ({}));

const INST_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_INST_ID = "99999999-9999-4999-8999-999999999999";
const CAMPUS_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_CAMPUS_ID = "33333333-3333-4333-8333-333333333333";
const ADMIN_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NEW_AUTH_USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PARTIAL_USER_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const PROTECTED_USER_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

type StudentRow = {
  id: string;
  institution_id: string;
  current_campus_id: string | null;
  user_id: string;
  register_number: string;
  full_name: string;
  official_email: string;
  mobile: string | null;
  status: string;
  created_by: string;
  updated_by: string;
};

const state = vi.hoisted(() => ({
  roles: ["MODULE_ADMIN"] as RoleCode[],
  actorUserId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  actorCampusId: "22222222-2222-4222-8222-222222222222" as string | null,
  campusRow: {
    id: "22222222-2222-4222-8222-222222222222",
    institution_id: "11111111-1111-4111-8111-111111111111",
    status: "ACTIVE",
  } as { id: string; institution_id: string; status: string } | null,
  studentProfiles: [] as StudentRow[],
  users: [] as Array<{
    id: string;
    email: string;
    institution_id: string;
    status: string;
    data_class?: string;
    disabled_at?: string | null;
  }>,
  facultyProfiles: [] as Array<{ id: string; user_id: string }>,
  userRoles: [] as Array<{ user_id: string; role_id: string; status: string; code: string }>,
  userModuleRoles: [] as Array<{ user_id: string; status: string; roles: { code: string } }>,
  userModuleAccess: [] as Array<{
    user_id: string;
    institution_id: string;
    module: string;
    status: string;
  }>,
  userCampusAccess: [] as Array<{ user_id: string; campus_id: string; status: string }>,
  admissionsMemberships: [] as Array<{ id: string; user_id: string }>,
  dataClassVisible: true,
  insertError: null as { code?: string; message?: string } | null,
  simulateConcurrentRowBeforeInsertError: false,
  provisionCalls: [] as Array<Record<string, unknown>>,
  syncStatusCalls: [] as Array<Record<string, unknown>>,
  auditLogs: [] as Array<Record<string, unknown>>,
  profileSeq: 0,
  creationLeases: new Set<string>(),
  compensationError: false,
  provisionGate: null as Promise<void> | null,
}));

vi.mock("@/lib/env/public", () => ({
  isPublicSupabaseConfigured: () => true,
}));

vi.mock("@/lib/env/server", () => ({
  isServiceRoleConfigured: () => true,
}));

vi.mock("@/server/authz/require-user", () => ({
  requireAcademicAdmin: async () => {
    if (
      !state.roles.some((r) => ["SUPER_ADMIN", "GLOBAL_SUPER_ADMIN", "MODULE_ADMIN"].includes(r))
    ) {
      throw new AppError("FORBIDDEN", "Academic administrator access is required.");
    }
    return {
      roles: state.roles,
      moduleRoles: state.roles.includes("MODULE_ADMIN")
        ? [{ module: "ACADEMICS", role: "MODULE_ADMIN" }]
        : [],
      user: {
        id: state.actorUserId,
        institution_id: INST_ID,
        status: "ACTIVE",
      },
    };
  },
  requireActiveUser: async () => ({
    roles: state.roles,
    moduleRoles: [],
    user: { id: state.actorUserId, institution_id: INST_ID, status: "ACTIVE" },
  }),
}));

vi.mock("@/server/services/campuses/access", () => ({
  resolveActorCampusId: async () => {
    if (!state.actorCampusId) {
      throw new AppError("VALIDATION_ERROR", "Select a campus before creating campus-scoped users.");
    }
    return state.actorCampusId;
  },
  loadSuperAdminCampusView: async () => null,
}));

vi.mock("@/server/identity/service-scope", () => ({
  loadActorScopeContext: async () => ({
    actorKind: "REAL",
    actorScopeIds: [],
    scopeKindById: new Map(),
    scopesAvailable: true,
  }),
  isUserDataClassVisibleToActor: async (_ctx: unknown, targetUserId: string) => {
    if (targetUserId === PROTECTED_USER_ID) return false;
    return state.dataClassVisible;
  },
}));

vi.mock("@/server/services/user-provisioning/provision", async (orig) => ({
  ...(await orig<typeof import("@/server/services/user-provisioning/provision")>()),
  provisionAuthUser: async (input: Record<string, unknown>) => {
    state.provisionCalls.push(input);
    await state.provisionGate;
    const id = String(input.existingUserId ?? NEW_AUTH_USER_ID);
    const existingUser = state.users.find((u) => u.id === id);
    if (existingUser) {
      existingUser.status = "ACTIVE";
    } else {
      state.users.push({
        id,
        email: String(input.email),
        institution_id: String(input.institutionId),
        status: "ACTIVE",
      });
    }
    const existingRole = state.userRoles.find((r) => r.user_id === id && r.code === "STUDENT");
    if (existingRole) {
      existingRole.status = "ACTIVE";
    } else {
      state.userRoles.push({ user_id: id, role_id: "role-student", status: "ACTIVE", code: "STUDENT" });
    }
    const existingMod = state.userModuleAccess.find(
      (m) => m.user_id === id && m.module === "ACADEMICS",
    );
    if (existingMod) {
      existingMod.status = "ACTIVE";
    } else {
      state.userModuleAccess.push({
        user_id: id,
        institution_id: String(input.institutionId),
        module: "ACADEMICS",
        status: "ACTIVE",
      });
    }
    return {
      id,
      email: String(input.email),
      reused: Boolean(input.existingUserId),
      provisioned: !input.existingUserId,
      delivery: input.existingUserId ? "REUSED" : "INVITE_SENT",
    };
  },
  syncAppUserStatus: async (input: Record<string, unknown>) => {
    state.syncStatusCalls.push(input);
  },
}));

vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: async (input: Record<string, unknown>) => {
    state.auditLogs.push(input);
  },
}));

function buildSelectBuilder(table: string) {
  const filters: Array<{ op: "eq" | "ilike"; col: string; val: string }> = [];
  const exec = () => {
    let rows: Array<Record<string, unknown>> = [];
    if (table === "campuses") {
      rows = state.campusRow ? [state.campusRow] : [];
    } else if (table === "student_profiles") {
      rows = state.studentProfiles;
    } else if (table === "users") {
      rows = state.users;
    } else if (table === "faculty_profiles") {
      rows = state.facultyProfiles;
    } else if (table === "user_module_roles") {
      rows = state.userModuleRoles;
    } else if (table === "user_roles") {
      rows = state.userRoles.map((r) => ({
        user_id: r.user_id,
        role_id: r.role_id,
        status: r.status,
        roles: { code: r.code },
      }));
    } else if (table === "user_module_access") {
      rows = state.userModuleAccess;
    } else if (table === "user_campus_access") {
      rows = state.userCampusAccess;
    } else if (table === "admissions_memberships") {
      rows = state.admissionsMemberships;
    } else if (table === "roles") {
      rows = [{ id: "role-student", code: "STUDENT" }];
    }

    const filtered = rows.filter((row) =>
      filters.every((f) => {
        const raw = String(row[f.col] ?? "");
        return f.op === "eq" ? raw === f.val : raw.toLowerCase() === f.val.toLowerCase();
      }),
    );
    return filtered;
  };

  const chain = {
    eq(col: string, val: string) {
      filters.push({ op: "eq", col, val });
      return chain;
    },
    ilike(col: string, val: string) {
      filters.push({ op: "ilike", col, val });
      return chain;
    },
    async maybeSingle() {
      const matched = exec();
      return { data: matched[0] ?? null, error: null };
    },
    then<TResult1 = { data: Array<Record<string, unknown>>; error: null }>(
      onfulfilled?: ((value: { data: Array<Record<string, unknown>>; error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    ) {
      return Promise.resolve({ data: exec(), error: null }).then(onfulfilled ?? undefined);
    },
  };
  return chain;
}

function buildUpdateBuilder(table: string, patch: Record<string, unknown>) {
  const filters: Array<{ col: string; val: string }> = [];
  const apply = () => {
    let list: Array<Record<string, unknown>> = [];
    if (table === "users") list = state.users;
    else if (table === "user_roles") list = state.userRoles;
    else if (table === "user_module_access") list = state.userModuleAccess;

    for (const row of list) {
      if (filters.every((f) => String(row[f.col] ?? "") === f.val)) {
        Object.assign(row, patch);
      }
    }
  };
  const chain = {
    eq(col: string, val: string) {
      filters.push({ col, val });
      return chain;
    },
    then<TResult1 = { error: null }>(
      onfulfilled?: ((value: { error: null }) => TResult1 | PromiseLike<TResult1>) | null,
    ) {
      if (state.compensationError) return Promise.resolve({ error: { code: "42501" } }).then(onfulfilled as never);
      apply();
      return Promise.resolve({ error: null }).then(onfulfilled ?? undefined);
    },
  };
  return chain;
}

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    auth: {
      admin: {
        // An account someone already uses: never recoverable as an unfinished import.
        getUserById: async (id: string) => ({
          data: {
            user: {
              id,
              email: state.users.find((user) => user.id === id)?.email,
              created_at: "2026-01-01T00:00:00.000Z",
              last_sign_in_at: "2026-02-01T00:00:00.000Z",
              app_metadata: {},
            },
          },
          error: null,
        }),
      },
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      const key = String(args.p_normalized_email);
      if (name === "finalize_student_auth_invite_lease") {
        state.creationLeases.delete(key);
        return { data: true, error: null };
      }
      if (state.creationLeases.has(key)) return { data: [{ outcome: "IN_FLIGHT" }], error: null };
      state.creationLeases.add(key);
      return { data: [{ outcome: "CLAIMED", lease_token: "test-lease" }], error: null };
    },
    from: (table: string) => ({
      select: () => buildSelectBuilder(table),
      update: (patch: Record<string, unknown>) => buildUpdateBuilder(table, patch),
      insert: (payload: Omit<StudentRow, "id">) => ({
        select: () => ({
          single: async () => {
            if (state.simulateConcurrentRowBeforeInsertError && table === "student_profiles") {
              state.profileSeq += 1;
              state.studentProfiles.push({ id: `stu-race-${state.profileSeq}`, ...payload });
            }
            if (state.insertError) {
              return { data: null, error: state.insertError };
            }
            state.profileSeq += 1;
            const row: StudentRow = { id: `stu-${state.profileSeq}`, ...payload };
            state.studentProfiles.push(row);
            return { data: row, error: null };
          },
        }),
      }),
    }),
  }),
}));

vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => ({
    from: () => {
      throw new Error("createStudent must not rely on RLS-blocked authenticated insert.");
    },
  }),
}));

import { createStudent } from "@/server/services/student-management/students";

describe("P0 Student Creation Fix — security, campus scope, recovery & form contracts", () => {
  beforeEach(() => {
    state.roles = ["MODULE_ADMIN"];
    state.actorUserId = ADMIN_ID;
    state.actorCampusId = CAMPUS_ID;
    state.campusRow = { id: CAMPUS_ID, institution_id: INST_ID, status: "ACTIVE" };
    state.studentProfiles = [];
    state.users = [];
    state.facultyProfiles = [];
    state.userRoles = [];
    state.userModuleAccess = [];
    state.userModuleRoles = [];
    state.userCampusAccess = [];
    state.admissionsMemberships = [];
    state.dataClassVisible = true;
    state.insertError = null;
    state.simulateConcurrentRowBeforeInsertError = false;
    state.provisionCalls = [];
    state.syncStatusCalls = [];
    state.auditLogs = [];
    state.profileSeq = 0;
    state.creationLeases.clear();
    state.compensationError = false;
    state.provisionGate = null;
  });

  it("allows authorized Academics Admin to create a student stamped with actor campus and writes audit logs", async () => {
    const created = await createStudent({
      registerNumber: "  MBA26-001 ",
      fullName: "Aarav Menon",
      officialEmail: "  AARAV.MENON@ISSM.TEST ",
      mobile: "9876543210",
      status: "ACTIVE",
    });

    expect(created.current_campus_id).toBe(CAMPUS_ID);
    expect(created.institution_id).toBe(INST_ID);
    expect(created.register_number).toBe("MBA26-001");
    expect(created.official_email).toBe("aarav.menon@issm.test");
    expect(state.provisionCalls).toHaveLength(1);
    expect(state.provisionCalls[0]).toMatchObject({
      email: "aarav.menon@issm.test",
      role: "STUDENT",
      existingUserId: null,
      reuseInvitedWithoutResend: false,
    });
    expect(state.syncStatusCalls).toHaveLength(1);
    expect(state.auditLogs.map((l) => l.action)).toEqual([
      "STUDENT_CREATED",
      "USER_ROLE_ASSIGNED",
    ]);
  });

  it("preserves Global Super Admin creation on selected campus and requires campus selection", async () => {
    state.roles = ["GLOBAL_SUPER_ADMIN"];
    const created = await createStudent({
      registerNumber: "MBA26-GSA",
      fullName: "GSA Created Student",
      officialEmail: "gsa-student@issm.test",
      status: "ACTIVE",
    });
    expect(created.current_campus_id).toBe(CAMPUS_ID);

    state.actorCampusId = null;
    await expect(
      createStudent({
        registerNumber: "MBA26-GSA-2",
        fullName: "Missing Campus",
        officialEmail: "missing-campus@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toThrow(/Select a campus/i);
    expect(state.provisionCalls).toHaveLength(1);
  });

  it("denies unauthorized roles before any provisioning or invite", async () => {
    for (const role of ["STUDENT", "FACULTY", "FACULTY_COORDINATOR"] as RoleCode[]) {
      state.roles = [role];
      await expect(
        createStudent({
          registerNumber: "MBA26-DENY",
          fullName: "Denied User",
          officialEmail: "denied@issm.test",
          status: "ACTIVE",
        }),
      ).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(state.provisionCalls).toHaveLength(0);
  });

  it("blocks foreign institution, foreign campus spoofing, and inactive campus before Auth dispatch", async () => {
    await expect(
      createStudent(
        {
          registerNumber: "MBA26-INST",
          fullName: "Foreign Inst",
          officialEmail: "foreign-inst@issm.test",
          status: "ACTIVE",
        },
        OTHER_INST_ID,
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await expect(
      createStudent({
        registerNumber: "MBA26-CAMPUS",
        fullName: "Spoofed Campus",
        officialEmail: "spoof-campus@issm.test",
        campusId: OTHER_CAMPUS_ID,
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    state.campusRow = { id: CAMPUS_ID, institution_id: INST_ID, status: "INACTIVE" };
    await expect(
      createStudent({
        registerNumber: "MBA26-INACT",
        fullName: "Inactive Campus",
        officialEmail: "inactive-campus@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    expect(state.provisionCalls).toHaveLength(0);
  });

  it("prevents duplicate register number and duplicate email before dispatching Auth invite", async () => {
    state.studentProfiles.push({
      id: "stu-existing",
      institution_id: INST_ID,
      current_campus_id: OTHER_CAMPUS_ID,
      user_id: "user-existing",
      register_number: "MBA26-DUP",
      full_name: "Existing Student",
      official_email: "existing@issm.test",
      mobile: null,
      status: "ACTIVE",
      created_by: ADMIN_ID,
      updated_by: ADMIN_ID,
    });

    await expect(
      createStudent({
        registerNumber: "mba26-dup",
        fullName: "Duplicate Reg",
        officialEmail: "new@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await expect(
      createStudent({
        registerNumber: "MBA26-NEW",
        fullName: "Duplicate Email",
        officialEmail: "EXISTING@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    expect(state.provisionCalls).toHaveLength(0);
  });

  it("rejects protected cross-scope accounts, staff accounts, and unrelated zero-role accounts before Auth", async () => {
    // Protected REAL account invisible to TEST actor (or outside scope)
    state.users.push({
      id: PROTECTED_USER_ID,
      email: "protected@real.edu",
      institution_id: INST_ID,
      status: "ACTIVE",
    });
    await expect(
      createStudent({
        registerNumber: "MBA26-PROT",
        fullName: "Protected",
        officialEmail: "protected@real.edu",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Existing faculty staff member
    const staffId = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
    state.users.push({
      id: staffId,
      email: "faculty@issm.test",
      institution_id: INST_ID,
      status: "ACTIVE",
    });
    state.facultyProfiles.push({ id: "fac-1", user_id: staffId });
    await expect(
      createStudent({
        registerNumber: "MBA26-FAC",
        fullName: "Faculty Staff",
        officialEmail: "faculty@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Unrelated user in same institution with ZERO STUDENT role history
    const unrelatedId = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    state.users.push({
      id: unrelatedId,
      email: "unrelated@issm.test",
      institution_id: INST_ID,
      status: "ACTIVE",
    });
    await expect(
      createStudent({
        registerNumber: "MBA26-UNREL",
        fullName: "Unrelated Account",
        officialEmail: "unrelated@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    expect(state.provisionCalls).toHaveLength(0);
  });

  it("compensates failed profile insert without leaving an active uncontrolled student identity, then recovers safely on retry without resending invite", async () => {
    state.insertError = { code: "23503", message: "simulated FK failure" };

    await expect(
      createStudent({
        registerNumber: "MBA26-RECOVER",
        fullName: "Recoverable Student",
        officialEmail: "recover@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "INTERNAL_ERROR" });

    // User, STUDENT role, and ACADEMICS module are deactivated cleanly (never deleted)
    const compensatedUser = state.users.find((u) => u.id === NEW_AUTH_USER_ID);
    expect(compensatedUser?.status).toBe("INACTIVE");
    expect(state.userRoles.find((r) => r.user_id === NEW_AUTH_USER_ID)?.status).toBe("INACTIVE");
    expect(state.userModuleAccess.find((m) => m.user_id === NEW_AUTH_USER_ID)?.status).toBe(
      "INACTIVE",
    );
    expect(state.auditLogs.some((l) => l.action === "STUDENT_CREATION_FAILED")).toBe(true);
    expect(state.syncStatusCalls).toHaveLength(0);

    // Retry once the failure clears: must reuse the partial identity WITHOUT sending another invite
    state.insertError = null;
    const recovered = await createStudent({
      registerNumber: "MBA26-RECOVER",
      fullName: "Recoverable Student",
      officialEmail: "recover@issm.test",
      status: "ACTIVE",
    });

    expect(recovered.user_id).toBe(NEW_AUTH_USER_ID);
    expect(recovered.current_campus_id).toBe(CAMPUS_ID);
    expect(state.provisionCalls).toHaveLength(2);
    expect(state.provisionCalls[1]).toMatchObject({
      existingUserId: NEW_AUTH_USER_ID,
      reuseInvitedWithoutResend: true,
    });
  });

  it("recovers an existing partial STUDENT identity already present from an earlier failed attempt without duplicate Auth creation", async () => {
    state.users.push({
      id: PARTIAL_USER_ID,
      email: "partial@issm.test",
      institution_id: INST_ID,
      status: "INACTIVE",
    });
    state.userRoles.push({
      user_id: PARTIAL_USER_ID,
      role_id: "role-student",
      status: "INACTIVE",
      code: "STUDENT",
    });
    state.userModuleAccess.push({
      user_id: PARTIAL_USER_ID,
      institution_id: INST_ID,
      module: "ACADEMICS",
      status: "INACTIVE",
    });

    const created = await createStudent({
      registerNumber: "MBA26-PART",
      fullName: "Partial Identity",
      officialEmail: "partial@issm.test",
      status: "ACTIVE",
    });

    expect(created.user_id).toBe(PARTIAL_USER_ID);
    expect(created.current_campus_id).toBe(CAMPUS_ID);
    expect(state.provisionCalls[0]).toMatchObject({
      existingUserId: PARTIAL_USER_ID,
      reuseInvitedWithoutResend: true,
    });
  });

  it("preserves concurrently completed active profile on duplicate 23505 race without deactivating the active user", async () => {
    state.simulateConcurrentRowBeforeInsertError = true;
    state.insertError = { code: "23505", message: "duplicate key" };

    await expect(
      createStudent({
        registerNumber: "MBA26-RACE",
        fullName: "Concurrent Student",
        officialEmail: "race@issm.test",
        status: "ACTIVE",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    // Because the concurrent transaction already inserted student_profiles, user must stay ACTIVE
    const user = state.users.find((u) => u.id === NEW_AUTH_USER_ID);
    expect(user?.status).toBe("ACTIVE");
  });

  it.each([false, true])("serializes concurrent creation/recovery (partial=%s) before provisioning", async (partial) => {
    if (partial) {
      state.users.push({ id: PARTIAL_USER_ID, email: "concurrent@issm.test", institution_id: INST_ID, status: "INACTIVE" });
      state.userRoles.push({ user_id: PARTIAL_USER_ID, role_id: "role-student", code: "STUDENT", status: "INACTIVE" });
    }
    let release!: () => void;
    state.provisionGate = new Promise<void>((resolve) => { release = resolve; });
    const input = { registerNumber: "CONCURRENT", fullName: "Concurrent Student", officialEmail: "concurrent@issm.test", status: "ACTIVE" };
    const first = createStudent(input);
    await vi.waitFor(() => expect(state.provisionCalls).toHaveLength(1));
    await expect(createStudent(input)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(state.provisionCalls).toHaveLength(1);
    release();
    await first;
    expect(state.studentProfiles).toHaveLength(1);
    expect(state.creationLeases.size).toBe(0);
  });

  it("does not claim compensation succeeded when the database denies it", async () => {
    state.insertError = { code: "23503" };
    state.compensationError = true;
    await expect(createStudent({ registerNumber: "COMP-FAIL", fullName: "Compensation Failure", officialEmail: "comp-fail@issm.test", status: "ACTIVE" })).rejects.toMatchObject({ code: "INTERNAL_ERROR" });
    expect(state.auditLogs.find((row) => row.action === "STUDENT_CREATION_FAILED")?.after).toMatchObject({ compensated: false });
    expect(state.creationLeases.size).toBe(0);
  });

  it.each(["SUSPENDED", "MODULE_ADMIN"])("rejects protected partial identity: %s", async (protection) => {
    state.users.push({ id: PARTIAL_USER_ID, email: "partial-protected@issm.test", institution_id: INST_ID, status: protection === "SUSPENDED" ? "SUSPENDED" : "INACTIVE" });
    state.userRoles.push({ user_id: PARTIAL_USER_ID, role_id: "role-student", code: "STUDENT", status: "INACTIVE" });
    if (protection === "MODULE_ADMIN") state.userModuleRoles.push({ user_id: PARTIAL_USER_ID, status: "ACTIVE", roles: { code: "MODULE_ADMIN" } });
    await expect(createStudent({ registerNumber: "PROTECTED-PARTIAL", fullName: "Protected Partial", officialEmail: "partial-protected@issm.test", status: "ACTIVE" })).rejects.toMatchObject({ code: protection === "SUSPENDED" ? "FORBIDDEN" : "CONFLICT" });
    expect(state.provisionCalls).toHaveLength(0);
  });

  it("fails closed if post-provision identity classification is not visible", async () => {
    state.dataClassVisible = false;
    await expect(createStudent({ registerNumber: "CLASS-FAIL", fullName: "Class Failure", officialEmail: "class-fail@issm.test", status: "ACTIVE" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(state.studentProfiles).toHaveLength(0);
    expect(state.users[0]?.status).toBe("INACTIVE");
  });

  it("keeps StudentForm controlled state across failures, displays loader, and prevents double submit", () => {
    const root = process.cwd();
    const forms = readFileSync(path.join(root, "src/components/people/people-forms.tsx"), "utf8");
    const workspace = readFileSync(
      path.join(root, "src/components/people/people-workspace.tsx"),
      "utf8",
    );
    const confirmBtn = readFileSync(
      path.join(root, "src/components/feedback/confirm-submit-button.tsx"),
      "utf8",
    );
    const fields = readFileSync(path.join(root, "src/components/academic/fields.tsx"), "utf8");

    expect(forms).toContain('"use client"');
    expect(forms).toContain("useState(defaults?.registerNumber");
    expect(forms).toContain("useState(defaults?.fullName");
    expect(forms).toContain("useState(defaults?.officialEmail");
    expect(forms).toContain("useState(defaults?.mobile");
    expect(forms).toContain("useState(defaults?.status");
    expect(forms).toContain("onChange={setRegisterNumber}");
    expect(forms).toContain("onChange={setOfficialEmail}");

    expect(workspace).toContain("inFlightRef = useRef(false)");
    expect(workspace).toContain("if (inFlightRef.current) return prev");
    expect(workspace).toContain('loadingLabel={mode === "edit" ? "Saving..." : "Creating..."}');
    expect(workspace).toContain("Set Academic Placement");

    expect(confirmBtn).toContain("loading={pending}");
    expect(fields).toContain("value !== undefined");
  });

  it("adds idempotent least-privilege service_role grants migration without broad DML or RLS weakening", () => {
    const migration = readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/20261203150000_service_role_student_creation_least_privilege_grants.sql",
      ),
      "utf8",
    );
    const normalized = migration.toLowerCase();
    expect(normalized).toContain("grant select, insert on table public.student_profiles to service_role;");
    expect(normalized).toContain("grant select on table public.campuses to service_role;");
    expect(normalized).toContain("grant select on table public.user_campus_access to service_role;");
    expect(normalized).not.toMatch(/grant\s+.*\s+to\s+(public|anon|authenticated)\b/);
    expect(normalized).not.toMatch(/disable row level security/);
    expect(normalized).not.toMatch(/\b(update|delete)\b.*\bto\s+service_role\b/);
  });
});
