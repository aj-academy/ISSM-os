import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  assertRowVisibleToActor,
  filterRowsByActorScope,
  filterVisibleRows,
  isScopeVisibleToActor,
  loadActorScopeContext,
  selectWithOptionalScope,
  visibleIdsForTable,
} from "@/server/identity/service-scope";

type QueryResult = { data: unknown; error: { code?: string; message?: string } | null; count?: number | null };

function buildStubServiceClient(handlers: Record<string, (cols: string, filters: Record<string, unknown>) => QueryResult>) {
  return {
    from(table: string) {
      let selectedCols = "*";
      const filters: Record<string, unknown> = {};
      const builder: Record<string, unknown> = {
        select(cols: string) {
          selectedCols = cols;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters[col] = val;
          return builder;
        },
        in(col: string, val: unknown) {
          filters[col] = val;
          return builder;
        },
        maybeSingle() {
          return Promise.resolve(handlers[table]?.(selectedCols, filters) ?? { data: null, error: null });
        },
        then(resolve: (value: QueryResult) => unknown) {
          return Promise.resolve(handlers[table]?.(selectedCols, filters) ?? { data: [], error: null }).then(resolve);
        },
      };
      return builder;
    },
  } as unknown as Parameters<typeof loadActorScopeContext>[1];
}

function readSource(relPath: string): string {
  return readFileSync(path.resolve(process.cwd(), relPath), "utf8");
}

describe("service-role scope isolation helper", () => {
  const REAL_SCOPE_ID = "11111111-1111-4111-8111-111111111111";
  const OWN_TEST_SCOPE_ID = "22222222-2222-4222-8222-222222222222";
  const OTHER_TEST_SCOPE_ID = "33333333-3333-4333-8333-333333333333";
  const UNKNOWN_SCOPE_ID = "44444444-4444-4444-8444-444444444444";

  it("isolates REAL, TEST, UNKNOWN, NULL-scope, and unresolvable scope_ids properly", async () => {
    const scopeStub = buildStubServiceClient({
      users: () => ({ data: { data_class: "REAL" }, error: null }),
      data_scope_memberships: () => ({ data: [{ scope_id: REAL_SCOPE_ID }], error: null }),
      data_scopes: (_cols, filters) => {
        const ids = Array.isArray(filters.id) ? filters.id : [];
        const all = [
          { id: REAL_SCOPE_ID, kind: "REAL" },
          { id: OWN_TEST_SCOPE_ID, kind: "TEST" },
          { id: OTHER_TEST_SCOPE_ID, kind: "TEST" },
        ];
        return { data: all.filter((s) => ids.includes(s.id)), error: null };
      },
    });

    const realCtx = await loadActorScopeContext("u-real", scopeStub);
    expect(realCtx.scopesAvailable).toBe(true);
    expect(realCtx.actorKind).toBe("REAL");

    const sampleRows = [
      { id: "null-row", scope_id: null },
      { id: "real-row", scope_id: REAL_SCOPE_ID },
      { id: "own-test-row", scope_id: OWN_TEST_SCOPE_ID },
      { id: "other-test-row", scope_id: OTHER_TEST_SCOPE_ID },
      { id: "unknown-scope-row", scope_id: UNKNOWN_SCOPE_ID },
      { id: "missing-col-row" },
    ];

    const realVisible = await filterVisibleRows(sampleRows, realCtx, scopeStub);
    expect(realVisible.map((r) => r.id)).toEqual(["null-row", "real-row", "missing-col-row"]);

    const testStub = buildStubServiceClient({
      users: () => ({ data: { data_class: "TEST" }, error: null }),
      data_scope_memberships: () => ({ data: [{ scope_id: OWN_TEST_SCOPE_ID }], error: null }),
      data_scopes: (_cols, filters) => {
        const ids = Array.isArray(filters.id) ? filters.id : [];
        const all = [
          { id: REAL_SCOPE_ID, kind: "REAL" },
          { id: OWN_TEST_SCOPE_ID, kind: "TEST" },
          { id: OTHER_TEST_SCOPE_ID, kind: "TEST" },
        ];
        return { data: all.filter((s) => ids.includes(s.id)), error: null };
      },
    });

    const testCtx = await loadActorScopeContext("u-test", testStub);
    expect(testCtx.actorKind).toBe("TEST");
    const testVisible = await filterVisibleRows(sampleRows, testCtx, testStub);
    expect(testVisible.map((r) => r.id)).toEqual(["own-test-row", "missing-col-row"]);

    const unknownCtx = {
      actorKind: "UNKNOWN" as const,
      actorScopeIds: [],
      scopeKindById: new Map<string, "REAL" | "TEST">([
        [REAL_SCOPE_ID, "REAL"],
        [OWN_TEST_SCOPE_ID, "TEST"],
        [OTHER_TEST_SCOPE_ID, "TEST"],
      ]),
      scopesAvailable: true,
      lookedUpScopeIds: new Set([UNKNOWN_SCOPE_ID]),
    };
    expect(filterRowsByActorScope(sampleRows, unknownCtx).map((r) => r.id)).toEqual([
      "null-row",
      "real-row",
      "missing-col-row",
    ]);
    expect(isScopeVisibleToActor(unknownCtx, UNKNOWN_SCOPE_ID)).toBe(false);
  });

  it("behaves as legacy allow when data_scopes table or scope_id column is missing", async () => {
    const missingScopesStub = buildStubServiceClient({
      users: () => ({ data: { data_class: "TEST" }, error: null }),
      data_scope_memberships: () => ({
        data: null,
        error: { code: "42P01", message: 'relation "public.data_scope_memberships" does not exist' },
      }),
    });

    const ctx = await loadActorScopeContext("u-test", missingScopesStub);
    expect(ctx.scopesAvailable).toBe(false);
    expect(
      filterRowsByActorScope([{ id: "row-1", scope_id: null }, { id: "row-2", scope_id: OTHER_TEST_SCOPE_ID }], ctx).map(
        (r) => r.id,
      ),
    ).toEqual(["row-1", "row-2"]);

    const selectRes = await selectWithOptionalScope(
      async (cols) =>
        cols.includes("scope_id")
          ? { data: null, error: { code: "42703", message: "column admission_leads.scope_id does not exist" } }
          : { data: [{ id: "lead-1" }], error: null },
      "id",
    );
    expect(selectRes.scopeColumnPresent).toBe(false);
    expect(selectRes.data).toEqual([{ id: "lead-1" }]);

    const availableCtx = {
      actorKind: "TEST" as const,
      actorScopeIds: [OWN_TEST_SCOPE_ID],
      scopeKindById: new Map<string, "REAL" | "TEST">([[OWN_TEST_SCOPE_ID, "TEST"]]),
      scopesAvailable: true,
    };
    const colMissingStub = buildStubServiceClient({
      admission_applications: () => ({
        data: null,
        error: { code: "42703", message: "column admission_applications.scope_id does not exist" },
      }),
    });
    const visibleIds = await visibleIdsForTable(availableCtx, "admission_applications", ["app-1"], {
      service: colMissingStub,
    });
    expect([...visibleIds]).toEqual(["app-1"]);

    await expect(
      assertRowVisibleToActor(availableCtx, "admission_applications", "app-1", { service: colMissingStub }),
    ).resolves.toBeUndefined();
  });

  it("fails closed with NOT_FOUND when assertRowVisibleToActor hits a hidden scope", async () => {
    const ctx = {
      actorKind: "TEST" as const,
      actorScopeIds: [OWN_TEST_SCOPE_ID],
      scopeKindById: new Map<string, "REAL" | "TEST">([
        [OWN_TEST_SCOPE_ID, "TEST"],
        [REAL_SCOPE_ID, "REAL"],
      ]),
      scopesAvailable: true,
    };
    const stub = buildStubServiceClient({
      admission_leads: () => ({ data: { scope_id: REAL_SCOPE_ID }, error: null }),
    });
    await expect(assertRowVisibleToActor(ctx, "admission_leads", "lead-real", { service: stub })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("enforces service-scope helpers across vendor portal, performance, inbox, jobs, document recovery, and intake", () => {
    for (const file of [
      "src/server/services/admissions/vendor-portal/dashboard.ts",
      "src/server/services/admissions/vendor-portal/list-leads.ts",
      "src/server/services/admissions/vendor-portal/submit-lead.ts",
      "src/server/services/admissions/vendor-performance.ts",
      "src/server/services/admissions/communications/whatsapp-inbox.ts",
      "src/server/services/admissions/communications/jobs.ts",
      "src/server/services/data-protection/document-recovery.ts",
    ]) {
      const source = readSource(file);
      expect(source).toContain("@/server/identity/service-scope");
      expect(source).toContain("loadActorScopeContext");
    }

    expect(readSource("src/server/services/admissions/vendor-portal/reports.ts")).toContain("portal.session.user.id");
    expect(readSource("src/server/services/admissions/lead-intake.ts")).toContain("admission_integration_intake_events");
  });
});
