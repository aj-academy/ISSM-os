import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applyInstitutionalUserScope } from "@/lib/identity/data-class";
import {
  filterAuditLogsByDataClass,
  resolveInstitutionalUserScopeOptions,
} from "@/server/identity/user-scope";

const REAL_USER = "11111111-1111-4111-8111-111111111111";
const TEST_USER = "22222222-2222-4222-8222-222222222222";
const UNKNOWN_USER = "33333333-3333-4333-8333-333333333333";
const INST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";

const state = vi.hoisted(() => ({
  serviceConfigured: true,
  serviceUsers: [] as Array<{ id: string; institution_id?: string; data_class?: string | null }>,
  authedUsers: [] as Array<{ id: string; institution_id?: string; data_class?: string | null }>,
  missingDataClassColumn: false,
}));

function makeUsersClient(rows: Array<{ id: string; institution_id?: string; data_class?: string | null }>) {
  const createBuilder = () => {
    const filters: Array<(row: { id: string; institution_id?: string; data_class?: string | null }) => boolean> = [];
    let rowLimit: number | null = null;
    const execute = () => {
      if (state.missingDataClassColumn) {
        return { data: null, error: { code: "42703", message: "column users.data_class does not exist" } };
      }
      let out = rows.filter((row) => filters.every((fn) => fn(row)));
      if (rowLimit !== null) out = out.slice(0, rowLimit);
      return { data: out, error: null };
    };
    const builder = {
      select() {
        return builder;
      },
      eq(col: string, val: unknown) {
        filters.push((row) => (row as Record<string, unknown>)[col] === val);
        return builder;
      },
      in(col: string, vals: readonly unknown[]) {
        filters.push((row) => vals.includes((row as Record<string, unknown>)[col]));
        return builder;
      },
      limit(n: number) {
        rowLimit = n;
        return builder;
      },
      maybeSingle() {
        const res = execute();
        return Promise.resolve({
          data: Array.isArray(res.data) ? (res.data[0] ?? null) : null,
          error: res.error,
        });
      },
      then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
        return Promise.resolve(execute()).then(onFulfilled, onRejected);
      },
    };
    return builder;
  };
  return {
    from: () => createBuilder(),
  };
}

vi.mock("server-only", () => ({}));
vi.mock("@/server/db/service-role-client", () => ({
  isServiceRoleConfigured: () => state.serviceConfigured,
  createServiceRoleClient: () => makeUsersClient(state.serviceUsers),
}));

beforeEach(() => {
  state.serviceConfigured = true;
  state.missingDataClassColumn = false;
  state.serviceUsers = [
    { id: REAL_USER, institution_id: INST, data_class: "REAL" },
    { id: TEST_USER, institution_id: INST, data_class: "TEST" },
    { id: UNKNOWN_USER, institution_id: INST, data_class: "UNKNOWN" },
  ];
  state.authedUsers = [...state.serviceUsers];
});

describe("institutional user & audit data_class scoping", () => {
  it("filters to TEST users when actorDataClass is TEST and data_class column exists", () => {
    const calls: string[] = [];
    const query = {
      eq(col: string, val: string) {
        calls.push(`eq:${col}:${val}`);
        return query;
      },
      neq(col: string, val: string) {
        calls.push(`neq:${col}:${val}`);
        return query;
      },
      not(col: string, op: string, val: string) {
        calls.push(`not:${col}:${op}:${val}`);
        return query;
      },
    };

    applyInstitutionalUserScope(query, {
      storedDataClass: false,
      columnPresent: true,
      actorDataClass: "TEST",
    });

    expect(calls).toEqual(["eq:data_class:TEST"]);
  });

  it("resolves TEST actorDataClass in TEST-only environments and handles missing data_class column", async () => {
    state.authedUsers = [{ id: TEST_USER, institution_id: INST, data_class: "TEST" }];
    const testClient = makeUsersClient(state.authedUsers) as unknown as Parameters<
      typeof resolveInstitutionalUserScopeOptions
    >[0];

    await expect(resolveInstitutionalUserScopeOptions(testClient, INST, TEST_USER)).resolves.toEqual({
      storedDataClass: false,
      columnPresent: true,
      actorDataClass: "TEST",
    });

    state.missingDataClassColumn = true;
    await expect(resolveInstitutionalUserScopeOptions(testClient, INST, TEST_USER)).resolves.toEqual({
      storedDataClass: false,
      columnPresent: false,
      actorDataClass: null,
    });
  });

  it("isolates REAL and TEST audit logs and hides unattributed system logs from TEST actors", async () => {
    const auditRows = [
      { id: "real-1", actor_user_id: REAL_USER, entity_type: "USER", entity_id: REAL_USER },
      { id: "test-1", actor_user_id: TEST_USER, entity_type: "USER", entity_id: TEST_USER },
      { id: "unk-1", actor_user_id: UNKNOWN_USER, entity_type: "CAMPUS", entity_id: INST },
      { id: "sys-1", actor_user_id: null, entity_type: "SYSTEM", entity_id: null },
      { id: "sys-test", actor_user_id: null, entity_type: "USER", entity_id: TEST_USER },
      { id: "cross-1", actor_user_id: REAL_USER, entity_type: "USER", entity_id: TEST_USER },
    ];

    state.authedUsers = [{ id: REAL_USER, institution_id: INST, data_class: "REAL" }];
    const realClient = makeUsersClient(state.authedUsers) as unknown as Parameters<
      typeof filterAuditLogsByDataClass
    >[0];
    const realVisible = await filterAuditLogsByDataClass(realClient, auditRows, REAL_USER);
    expect(realVisible.map((r) => r.id)).toEqual(["real-1", "unk-1", "sys-1"]);

    state.serviceConfigured = false;
    state.authedUsers = [
      { id: REAL_USER, institution_id: INST, data_class: "REAL" },
      { id: UNKNOWN_USER, institution_id: INST, data_class: "UNKNOWN" },
    ];
    const rlsRealClient = makeUsersClient(state.authedUsers) as unknown as Parameters<
      typeof filterAuditLogsByDataClass
    >[0];
    const rlsRealVisible = await filterAuditLogsByDataClass(rlsRealClient, auditRows, REAL_USER);
    expect(rlsRealVisible.map((r) => r.id)).toEqual(["real-1", "unk-1", "sys-1"]);
    state.serviceConfigured = true;

    state.authedUsers = [{ id: TEST_USER, institution_id: INST, data_class: "TEST" }];
    const testClient = makeUsersClient(state.authedUsers) as unknown as Parameters<
      typeof filterAuditLogsByDataClass
    >[0];
    const testVisible = await filterAuditLogsByDataClass(testClient, auditRows, TEST_USER);
    expect(testVisible.map((r) => r.id)).toEqual(["test-1", "sys-test"]);

    state.missingDataClassColumn = true;
    const legacyVisible = await filterAuditLogsByDataClass(realClient, auditRows, REAL_USER);
    expect(legacyVisible).toHaveLength(auditRows.length);
  });

  it("propagates optional application scope_id in document-upload-portal writes", () => {
    const portal = readFileSync(
      path.resolve(process.cwd(), "src/server/services/admissions/document-upload-portal.ts"),
      "utf8",
    );
    expect(portal).toContain("selectWithOptionalScope");
    expect(portal).toContain("...(applicationScopeId ? { scope_id: applicationScopeId } : {})");
  });
});
