import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { performance } from "node:perf_hooks";

const INST_ID = "11111111-1111-4111-8111-111111111111";

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx]!.toFixed(2));
}

describe("Notifications V1 concurrency & performance benchmark (1, 5, 20, 50 concurrent sessions)", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPilot = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = "false";
    process.env.ISSM_WEB_PUSH_ENABLED = "false";
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = origPilot;
    vi.restoreAllMocks();
  });

  it("handles 1, 5, 20, and 50 concurrent dispatch + inbox operations with 0% duplicates and 0% errors", async () => {
    const stored = new Set<string>();
    let dbRequests = 0;

    const REAL_SCOPE_ID = "99999999-9999-4999-8999-999999999999";

    const mockService = {
      channel: () => ({ httpSend: async () => "ok" }),
      removeChannel: async () => "ok",
      from(table: string) {
        dbRequests += 1;
        if (table === "users") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async (_c: string, ids: string[]) => ({
                    data: ids.map((id) => ({ id, data_class: "REAL" })),
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "data_scopes") {
          return {
            select: () => ({
              eq: () => ({
                limit: async () => ({ data: [{ id: REAL_SCOPE_ID }], error: null }),
                eq: () => ({
                  limit: async () => ({ data: [{ id: REAL_SCOPE_ID }], error: null }),
                  maybeSingle: async () => ({ data: { id: REAL_SCOPE_ID, kind: "REAL" }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "data_scope_memberships") {
          return {
            select: () => ({
              eq: () => ({
                in: async (_c: string, ids: string[]) => ({
                  data: ids.map((id) => ({ user_id: id })),
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "admission_leads") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: { scope_id: REAL_SCOPE_ID }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "admissions_staff_memberships") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async (_c: string, ids: string[]) => ({
                    data: ids.map((id) => ({ user_id: id })),
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "user_module_roles" || table === "user_roles") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({ in: async () => ({ data: [], error: null }) }),
                  }),
                  in: async () => ({ data: [], error: null }),
                }),
                in: async () => ({ data: [], error: null }),
              }),
            }),
          };
        }
        if (table === "notification_preferences") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "notification_events") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: "evt-perf", scope_id: REAL_SCOPE_ID },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "notifications") {
          return {
            upsert: (_rows: Array<Record<string, unknown>>, opts?: { onConflict?: string }) => ({
              select: async () => {
                if (opts?.onConflict === "institution_id,user_id,dedupe_key") {
                  return {
                    data: null,
                    error: {
                      code: "42P10",
                      message:
                        "there is no unique or exclusion constraint matching the ON CONFLICT specification",
                    },
                  };
                }
                return { data: [], error: null };
              },
            }),
            insert: (rows: Array<Record<string, unknown>>) => ({
              select: async () => {
                const batchKeys = new Set<string>();
                for (const row of rows) {
                  if (row.dedupe_key !== null && row.dedupe_key !== undefined) {
                    const key = `${row.institution_id}:${row.user_id}:${row.dedupe_key}`;
                    if (stored.has(key) || batchKeys.has(key)) {
                      return {
                        data: null,
                        error: {
                          code: "23505",
                          message:
                            'duplicate key value violates unique constraint "notifications_inst_user_dedupe_uidx"',
                        },
                      };
                    }
                    batchKeys.add(key);
                  }
                }
                const inserted: Array<{ id: string; user_id: string; created_at: string }> = [];
                for (const row of rows) {
                  if (row.dedupe_key !== null && row.dedupe_key !== undefined) {
                    stored.add(`${row.institution_id}:${row.user_id}:${row.dedupe_key}`);
                  }
                  inserted.push({
                    id: `n-${stored.size + inserted.length}`,
                    user_id: String(row.user_id),
                    created_at: new Date().toISOString(),
                  });
                }
                return { data: inserted, error: null };
              },
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      },
    };

    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    const report: Record<number, { p50Ms: number; p95Ms: number; errors: number; duplicates: number; dbOpsPerSession: number }> = {};

    for (const concurrency of [1, 5, 20, 50]) {
      dbRequests = 0;
      const latencies: number[] = [];
      let errors = 0;
      let totalCreated = 0;

      await Promise.all(
        Array.from({ length: concurrency }, async (_, index) => {
          const hex = index.toString(16).padStart(12, "0");
          const userId = `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
          const leadId = `33333333-3333-4333-8333-${hex}`;
          const t0 = performance.now();
          try {
            const res = await dispatchNotificationEvent(
              {
                institutionId: INST_ID,
                eventType: "LEAD_ASSIGNED",
                sourceEntityType: "ADMISSION_LEAD",
                sourceEntityId: leadId,
                recipientUserIds: [userId],
                title: "New lead assigned",
                bodyText: `Lead ${index} assigned.`,
                ctaPath: `/admissions/leads/${leadId}`,
                targetType: "ADMISSION_LEAD",
                targetId: leadId,
                dedupeKey: `perf:${concurrency}:${index}`,
              },
              { service: mockService as never },
            );
            totalCreated += res.createdNotificationCount;
          } catch {
            errors += 1;
          }
          latencies.push(performance.now() - t0);
        }),
      );

      report[concurrency] = {
        p50Ms: percentile(latencies, 50),
        p95Ms: percentile(latencies, 95),
        errors,
        duplicates: Math.max(0, totalCreated - concurrency),
        dbOpsPerSession: Number((dbRequests / concurrency).toFixed(1)),
      };
      expect(errors).toBe(0);
      expect(totalCreated).toBe(concurrency);
    }

    // Verify bounded p95 latency even at 50 concurrent dispatches
    console.info("NOTIFICATIONS_V1_CONCURRENCY_BENCHMARK", JSON.stringify(report));
    expect(report[50]!.p95Ms).toBeLessThan(1000);
  });
});
