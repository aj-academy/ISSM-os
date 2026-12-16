import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  isNotificationsEnabled,
  isNotificationsPilotTestScopeOnly,
  isWebPushEnabled,
  safePushCopyForEvent,
} from "@/lib/notifications/v1-config";
import { sanitizeNotificationText } from "@/server/services/notifications/sanitize-notification-text";

const INST_A = "11111111-1111-4111-8111-111111111111";
const USER_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LEAD_1 = "33333333-3333-4333-8333-333333333333";
const NOTIF_1 = "44444444-4444-4444-8444-444444444444";

describe("Notifications V1 feature flags and privacy sanitization", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPilot = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
  const origPush = process.env.ISSM_WEB_PUSH_ENABLED;

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = origPilot;
    process.env.ISSM_WEB_PUSH_ENABLED = origPush;
  });

  it("defaults notifications and web push to OFF and pilot TEST-scope-only gate fail-closed ON", () => {
    delete process.env.ISSM_NOTIFICATIONS_ENABLED;
    delete process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
    delete process.env.ISSM_WEB_PUSH_ENABLED;
    expect(isNotificationsEnabled()).toBe(false);
    expect(isWebPushEnabled()).toBe(false);

    // Pilot TEST-scope-only gate fails closed to TRUE whenever unset or not explicitly false
    expect(isNotificationsPilotTestScopeOnly()).toBe(true);
    expect(isNotificationsPilotTestScopeOnly(undefined)).toBe(true);
    expect(isNotificationsPilotTestScopeOnly("")).toBe(true);
    expect(isNotificationsPilotTestScopeOnly("true")).toBe(true);
    expect(isNotificationsPilotTestScopeOnly("1")).toBe(true);
    expect(isNotificationsPilotTestScopeOnly("invalid")).toBe(true);
    expect(isNotificationsPilotTestScopeOnly("false")).toBe(false);
    expect(isNotificationsPilotTestScopeOnly("0")).toBe(false);
    expect(isNotificationsPilotTestScopeOnly("no")).toBe(false);

    // Web push cannot activate when master gate is OFF
    expect(isWebPushEnabled("true", "false")).toBe(false);
    expect(isWebPushEnabled("true", "true")).toBe(true);
  });

  it("strips PII (emails, phone numbers, secrets) from stored text and uses generic lock-screen push copy", () => {
    const sanitized = sanitizeNotificationText(
      "Student john.doe@example.com phone +91 98765 43210 bearer abc123token sb_secret_xyz",
    );
    expect(sanitized).not.toContain("john.doe@example.com");
    expect(sanitized).not.toContain("98765");
    expect(sanitized).not.toContain("abc123token");
    expect(sanitized).not.toContain("sb_secret_xyz");

    const pushCopy = safePushCopyForEvent("LEAD_ASSIGNED");
    expect(pushCopy.title).toBe("New Lead Assigned");
    expect(pushCopy.body).not.toMatch(/\d{6,}|@/);
  });
});

describe("Notifications V1 API authorization & feature flag gates", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("rejects unauthorized push-delivery-worker invocations without CRON_SECRET", async () => {
    process.env.CRON_SECRET = "expected-cron-secret";
    const { POST } = await import("@/app/api/internal/push-delivery-worker/route");
    const res = await POST(
      new Request("https://issm.example/api/internal/push-delivery-worker", {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      }),
    );
    expect(res.status).toBe(401);
  });

  it("disables notification mutation & push subscribe endpoints when feature flags are OFF", async () => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = "false";
    process.env.ISSM_WEB_PUSH_ENABLED = "false";

    const subscribeRoute = await import("@/app/api/notifications/push/subscribe/route");
    const subRes = await subscribeRoute.POST(
      new Request("https://issm.example/api/notifications/push/subscribe", {
        method: "POST",
        body: "{}",
      }),
    );
    expect(subRes.status).toBe(404);

    const readAllRoute = await import("@/app/api/notifications/read-all/route");
    const readRes = await readAllRoute.POST();
    expect(readRes.status).toBe(404);

    const listRoute = await import("@/app/api/notifications/route");
    const listRes = await listRoute.GET(new Request("https://issm.example/api/notifications"));
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toMatchObject({ enabled: false, items: [], unreadCount: 0 });
  });
});

describe("Notifications V1 server-side dispatch, isolation, deduplication, and stale-link protection", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPilot = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
  const origPush = process.env.ISSM_WEB_PUSH_ENABLED;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = "false";
    process.env.ISSM_WEB_PUSH_ENABLED = "false";
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = origPilot;
    process.env.ISSM_WEB_PUSH_ENABLED = origPush;
    vi.restoreAllMocks();
  });

  it("filters out cross-institution users, creates idempotently, and preserves in-app notification if Realtime/Push fails", async () => {
    const REAL_SCOPE_A = "99999999-9999-4999-8999-999999999999";
    const insertedNotifications: Array<Record<string, unknown>> = [];
    const seenDedupe = new Set<string>();

    const mockService = {
      channel: () => ({
        httpSend: async () => {
          throw new Error("Realtime unreachable");
        },
      }),
      removeChannel: async () => "ok",
      from(table: string) {
        if (table === "users") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async (_col: string, ids: string[]) => ({
                    // Only USER_A is active in INST_A; USER_B belongs to INST_B and is filtered out!
                    data: ids.includes(USER_A) ? [{ id: USER_A, data_class: "REAL" }] : [],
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
                limit: async () => ({ data: [{ id: REAL_SCOPE_A }], error: null }),
                eq: () => ({
                  limit: async () => ({ data: [{ id: REAL_SCOPE_A }], error: null }),
                  maybeSingle: async () => ({ data: { id: REAL_SCOPE_A, kind: "REAL" }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "data_scope_memberships") {
          return {
            select: () => ({
              eq: () => ({
                in: async (_col: string, ids: string[]) => ({
                  data: ids.includes(USER_A) ? [{ user_id: USER_A }] : [],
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
                  maybeSingle: async () => ({ data: { scope_id: REAL_SCOPE_A }, error: null }),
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
                  in: async () => ({ data: [{ user_id: USER_A }], error: null }),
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
                    data: { id: "evt-1", scope_id: REAL_SCOPE_A },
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
                const keysInBatch = new Set<string>();
                for (const r of rows) {
                  if (r.dedupe_key !== null && r.dedupe_key !== undefined) {
                    const k = `${r.institution_id}:${r.user_id}:${r.dedupe_key}`;
                    if (seenDedupe.has(k) || keysInBatch.has(k)) {
                      return {
                        data: null,
                        error: {
                          code: "23505",
                          message:
                            'duplicate key value violates unique constraint "notifications_inst_user_dedupe_uidx"',
                        },
                      };
                    }
                    keysInBatch.add(k);
                  }
                }
                const fresh: Array<{ id: string; user_id: string; created_at: string }> = [];
                for (const r of rows) {
                  if (r.dedupe_key !== null && r.dedupe_key !== undefined) {
                    seenDedupe.add(`${r.institution_id}:${r.user_id}:${r.dedupe_key}`);
                  }
                  insertedNotifications.push(r);
                  fresh.push({
                    id: `notif-${insertedNotifications.length}`,
                    user_id: String(r.user_id),
                    created_at: new Date().toISOString(),
                  });
                }
                return { data: fresh, error: null };
              },
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    const first = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_A, USER_B],
        title: "New lead assigned",
        bodyText: "Lead ISSM-001 assigned to you.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `lead:${LEAD_1}:${USER_A}`,
      },
      { service: mockService as never },
    );

    expect(first.createdNotificationCount).toBe(1);
    expect(insertedNotifications).toHaveLength(1);
    expect(insertedNotifications[0]?.user_id).toBe(USER_A);

    // Duplicate retry does not create a second notification
    const duplicate = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_A, USER_B],
        title: "New lead assigned",
        bodyText: "Lead ISSM-001 assigned to you.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `lead:${LEAD_1}:${USER_A}`,
      },
      { service: mockService as never },
    );
    expect(duplicate.createdNotificationCount).toBe(0);
    expect(insertedNotifications).toHaveLength(1);
  });

  function createPartialIndexPostgresHarness(options: {
    eligibleUserIds?: string[];
    asyncDelayMs?: number;
    injectInsertError?: (
      rows: Array<Record<string, unknown>>,
      attemptNumber: number,
    ) => { code: string; message: string; details?: string } | null;
  } = {}) {
    const REAL_SCOPE_A = "99999999-9999-4999-8999-999999999999";
    const eligibleUsers = new Set(options.eligibleUserIds ?? [USER_A, USER_B]);
    const events: Array<Record<string, unknown>> = [];
    const seenEventDedupe = new Map<string, { id: string; scope_id: string | null }>();
    const insertedNotifications: Array<Record<string, unknown>> = [];
    const seenEventUser = new Set<string>();
    const seenNotificationDedupe = new Set<string>();
    const realtimeBroadcasts: Array<{ topic: string; event: string; payload: Record<string, unknown> }> = [];
    let insertAttempt = 0;

    const tick = async () => {
      await Promise.resolve();
      if (options.asyncDelayMs) {
        await new Promise((r) => setTimeout(r, options.asyncDelayMs));
      }
    };

    const service = {
      channel: (topic: string) => ({
        httpSend: async (event: string, payload: Record<string, unknown>) => {
          realtimeBroadcasts.push({ topic, event, payload });
          return true;
        },
      }),
      removeChannel: async () => "ok",
      from(table: string) {
        if (table === "users") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  in: async (_col: string, ids: string[]) => ({
                    data: ids
                      .filter((id) => eligibleUsers.has(id))
                      .map((id) => ({ id, data_class: "REAL" })),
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
                limit: async () => ({ data: [{ id: REAL_SCOPE_A }], error: null }),
                eq: () => ({
                  limit: async () => ({ data: [{ id: REAL_SCOPE_A }], error: null }),
                  maybeSingle: async () => ({ data: { id: REAL_SCOPE_A, kind: "REAL" }, error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "data_scope_memberships") {
          return {
            select: () => ({
              eq: () => ({
                in: async (_col: string, ids: string[]) => ({
                  data: ids.filter((id) => eligibleUsers.has(id)).map((id) => ({ user_id: id })),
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
                  maybeSingle: async () => ({ data: { scope_id: REAL_SCOPE_A }, error: null }),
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
                  in: async (_col: string, ids: string[]) => ({
                    data: ids.filter((id) => eligibleUsers.has(id)).map((id) => ({ user_id: id })),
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
            select: () => {
              const filters: Record<string, unknown> = {};
              const chain = {
                eq(col: string, val: unknown) {
                  filters[col] = val;
                  return chain;
                },
                maybeSingle: async () => {
                  await tick();
                  if (filters.dedupe_key === null || filters.dedupe_key === undefined) {
                    throw new Error("Unexpected null dedupe_key lookup on notification_events");
                  }
                  const hit = seenEventDedupe.get(`${filters.institution_id}:${filters.dedupe_key}`) ?? null;
                  return { data: hit, error: null };
                },
              };
              return chain;
            },
            insert: (payload: Record<string, unknown>) => ({
              select: () => ({
                maybeSingle: async () => {
                  await tick();
                  if (payload.dedupe_key !== null && payload.dedupe_key !== undefined) {
                    const key = `${payload.institution_id}:${payload.dedupe_key}`;
                    if (seenEventDedupe.has(key)) {
                      return {
                        data: null,
                        error: {
                          code: "23505",
                          message:
                            'duplicate key value violates unique constraint "notification_events_inst_dedupe_uidx"',
                        },
                      };
                    }
                    const id = `evt-${events.length + 1}`;
                    seenEventDedupe.set(key, { id, scope_id: (payload.scope_id as string | null) ?? null });
                    events.push({ id, ...payload });
                    return { data: { id }, error: null };
                  }
                  const id = `evt-${events.length + 1}`;
                  events.push({ id, ...payload });
                  return { data: { id }, error: null };
                },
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
                insertAttempt += 1;
                const currentAttempt = insertAttempt;
                await tick();

                const injected = options.injectInsertError?.(rows, currentAttempt) ?? null;
                if (injected) {
                  return { data: null, error: injected };
                }

                // Enforce BOTH unique constraints/indexes atomically across the statement:
                // 1) notifications_event_user_uidx UNIQUE (event_id, user_id)
                // 2) notifications_inst_user_dedupe_uidx UNIQUE (institution_id, user_id, dedupe_key) WHERE dedupe_key IS NOT NULL
                const batchEventUsers = new Set<string>();
                const batchKeys = new Set<string>();
                for (const row of rows) {
                  const eventUserKey = `${row.event_id}:${row.user_id}`;
                  if (seenEventUser.has(eventUserKey) || batchEventUsers.has(eventUserKey)) {
                    return {
                      data: null,
                      error: {
                        code: "23505",
                        message:
                          'duplicate key value violates unique constraint "notifications_event_user_uidx"',
                      },
                    };
                  }
                  batchEventUsers.add(eventUserKey);

                  if (row.dedupe_key !== null && row.dedupe_key !== undefined) {
                    const key = `${row.institution_id}:${row.user_id}:${row.dedupe_key}`;
                    if (seenNotificationDedupe.has(key) || batchKeys.has(key)) {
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

                const created: Array<{ id: string; user_id: string; created_at: string }> = [];
                for (const row of rows) {
                  seenEventUser.add(`${row.event_id}:${row.user_id}`);
                  if (row.dedupe_key !== null && row.dedupe_key !== undefined) {
                    seenNotificationDedupe.add(`${row.institution_id}:${row.user_id}:${row.dedupe_key}`);
                  }
                  const id = `notif-${insertedNotifications.length + 1}`;
                  const createdAt = new Date().toISOString();
                  insertedNotifications.push({ id, created_at: createdAt, ...row });
                  created.push({
                    id,
                    user_id: String(row.user_id),
                    created_at: createdAt,
                  });
                }
                return { data: created, error: null };
              },
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    return {
      REAL_SCOPE_A,
      service,
      events,
      insertedNotifications,
      seenEventUser,
      seenNotificationDedupe,
      realtimeBroadcasts,
    };
  }

  it("inserts idempotently against partial unique index notifications_inst_user_dedupe_uidx without 42P10", async () => {
    const harness = createPartialIndexPostgresHarness({ eligibleUserIds: [USER_A] });

    // Prove the harness rejects unsafe PostgREST onConflict targets against the partial index with 42P10
    const notificationsTable = harness.service.from("notifications") as {
      upsert: (
        rows: Array<Record<string, unknown>>,
        opts?: { onConflict?: string },
      ) => { select: () => Promise<{ data: unknown; error: unknown }> };
    };
    const unsafeUpsert = await notificationsTable
      .upsert([], { onConflict: "institution_id,user_id,dedupe_key" })
      .select();
    expect(unsafeUpsert.error).toMatchObject({ code: "42P10" });

    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");
    const input = {
      institutionId: INST_A,
      eventType: "LEAD_ASSIGNED" as const,
      sourceEntityType: "ADMISSION_LEAD",
      sourceEntityId: LEAD_1,
      recipientUserIds: [USER_A],
      title: "New lead assigned",
      bodyText: "Lead ISSM-001 assigned to you.",
      ctaPath: `/admissions/leads/${LEAD_1}`,
      targetType: "ADMISSION_LEAD" as const,
      targetId: LEAD_1,
      dedupeKey: `lead:${LEAD_1}:${USER_A}`,
    };

    const first = await dispatchNotificationEvent(input, { service: harness.service as never });
    expect(first).toMatchObject({
      skipped: false,
      createdNotificationCount: 1,
      realtimeSentCount: 1,
    });
    expect(harness.insertedNotifications).toHaveLength(1);
    expect(harness.realtimeBroadcasts).toHaveLength(1);

    const repeat = await dispatchNotificationEvent(input, { service: harness.service as never });
    expect(repeat).toMatchObject({
      skipped: false,
      createdNotificationCount: 0,
      realtimeSentCount: 0,
    });
    expect(harness.insertedNotifications).toHaveLength(1);
    expect(harness.realtimeBroadcasts).toHaveLength(1);
  });

  it("remains idempotent under concurrent dispatch without duplicate rows or duplicate Realtime broadcasts", async () => {
    const harness = createPartialIndexPostgresHarness({
      eligibleUserIds: [USER_A],
      asyncDelayMs: 10,
    });
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    const input = {
      institutionId: INST_A,
      eventType: "LEAD_ASSIGNED" as const,
      sourceEntityType: "ADMISSION_LEAD",
      sourceEntityId: LEAD_1,
      recipientUserIds: [USER_A],
      title: "New lead assigned",
      bodyText: "Lead ISSM-001 assigned to you.",
      ctaPath: `/admissions/leads/${LEAD_1}`,
      targetType: "ADMISSION_LEAD" as const,
      targetId: LEAD_1,
      dedupeKey: `concurrent:${LEAD_1}:${USER_A}`,
    };

    const [r1, r2] = await Promise.all([
      dispatchNotificationEvent(input, { service: harness.service as never }),
      dispatchNotificationEvent(input, { service: harness.service as never }),
    ]);

    expect(r1.createdNotificationCount + r2.createdNotificationCount).toBe(1);
    expect(r1.realtimeSentCount + r2.realtimeSentCount).toBe(1);
    expect(harness.insertedNotifications).toHaveLength(1);
    expect(harness.realtimeBroadcasts).toHaveLength(1);
  });

  it("delivers to multiple recipients and recovers partial retries without duplicating existing notifications", async () => {
    const { logger } = await import("@/lib/logger/logger");
    const errSpy = vi.spyOn(logger, "error").mockImplementation(() => {});

    const harness = createPartialIndexPostgresHarness({
      eligibleUserIds: [USER_A, USER_B],
    });
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    // 1. Fresh multi-recipient dispatch delivers to both USER_A and USER_B.
    const multi = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "FOLLOWUP_OVERDUE",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_A, USER_B],
        title: "Follow-up overdue",
        bodyText: "Follow-up requires review.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `multi:${LEAD_1}`,
      },
      { service: harness.service as never },
    );
    expect(multi).toMatchObject({
      skipped: false,
      createdNotificationCount: 2,
      realtimeSentCount: 2,
    });
    expect(harness.insertedNotifications.map((r) => r.user_id)).toEqual([USER_A, USER_B]);
    expect(harness.realtimeBroadcasts).toHaveLength(2);

    // 2. Partial retry with reused event_id (hits notifications_event_user_uidx in real Postgres):
    // USER_A already received this event; retrying for [USER_A, USER_B] must recover USER_B cleanly without logging an error.
    const partialSameEvtInit = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "FOLLOWUP_OVERDUE",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_A],
        title: "Follow-up overdue",
        bodyText: "Follow-up requires review.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `partial-same-evt:${LEAD_1}`,
      },
      { service: harness.service as never },
    );
    expect(partialSameEvtInit.createdNotificationCount).toBe(1);

    const partialSameEvtRecover = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "FOLLOWUP_OVERDUE",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_A, USER_B],
        title: "Follow-up overdue",
        bodyText: "Follow-up requires review.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `partial-same-evt:${LEAD_1}`,
      },
      { service: harness.service as never },
    );
    expect(partialSameEvtRecover).toMatchObject({
      skipped: false,
      createdNotificationCount: 1,
      realtimeSentCount: 1,
    });
    expect(harness.realtimeBroadcasts).toHaveLength(4);
    expect(harness.realtimeBroadcasts[3]?.topic).toBe(`notifications:${INST_A}:${USER_B}`);

    // 3. Simulate pre-existing row from a different event hitting notifications_inst_user_dedupe_uidx.
    const partialDedupeKey = `FOLLOWUP_OVERDUE:${harness.REAL_SCOPE_A}:partial:${LEAD_1}`;
    harness.seenNotificationDedupe.add(`${INST_A}:${USER_A}:${partialDedupeKey}`);
    harness.insertedNotifications.push({
      id: "notif-preexisting",
      institution_id: INST_A,
      user_id: USER_A,
      dedupe_key: partialDedupeKey,
    });

    const recovered = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "FOLLOWUP_OVERDUE",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_A, USER_B],
        title: "Follow-up overdue",
        bodyText: "Follow-up requires review.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `partial:${LEAD_1}`,
      },
      { service: harness.service as never },
    );
    expect(recovered).toMatchObject({
      skipped: false,
      createdNotificationCount: 1,
      realtimeSentCount: 1,
    });
    // Only USER_B should be broadcasted on recovery; USER_A already existed.
    expect(harness.realtimeBroadcasts).toHaveLength(5);
    expect(harness.realtimeBroadcasts[4]?.topic).toBe(`notifications:${INST_A}:${USER_B}`);
    expect(errSpy).not.toHaveBeenCalled();
  });

  it("does not suppress unrelated constraint errors or primary-key conflicts", async () => {
    const { logger } = await import("@/lib/logger/logger");
    const errSpy = vi.spyOn(logger, "error").mockImplementation(() => {});

    for (const err of [
      { code: "23503", message: 'insert or update on table "notifications" violates foreign key constraint "notifications_user_id_fkey"' },
      { code: "23514", message: 'new row for relation "notifications" violates check constraint "notifications_priority_check"' },
      { code: "42501", message: "permission denied for table notifications" },
      { code: "23505", message: 'duplicate key value violates unique constraint "notifications_pkey"' },
      { code: "23505", message: 'duplicate key value violates unique constraint "notifications_unexpected_uidx"' },
    ]) {
      const harness = createPartialIndexPostgresHarness({
        eligibleUserIds: [USER_A],
        injectInsertError: () => err,
      });
      const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");
      const res = await dispatchNotificationEvent(
        {
          institutionId: INST_A,
          eventType: "LEAD_ASSIGNED",
          sourceEntityType: "ADMISSION_LEAD",
          sourceEntityId: LEAD_1,
          recipientUserIds: [USER_A],
          title: "New lead assigned",
          bodyText: "Lead ISSM-001 assigned to you.",
          ctaPath: `/admissions/leads/${LEAD_1}`,
          targetType: "ADMISSION_LEAD",
          targetId: LEAD_1,
          dedupeKey: `err:${err.code}:${err.message.slice(-12)}:${LEAD_1}`,
        },
        { service: harness.service as never },
      );

      expect(res).toMatchObject({
        skipped: false,
        reason: "NOTIFICATION_PERSIST_FAILED",
        createdNotificationCount: 0,
        realtimeSentCount: 0,
      });
      expect(harness.realtimeBroadcasts).toHaveLength(0);
    }

    expect(errSpy).toHaveBeenCalledTimes(5);

    // Partial failure in multi-recipient fallback: USER_A succeeds, USER_B hits 23503 FK error
    const partialFailHarness = createPartialIndexPostgresHarness({
      eligibleUserIds: [USER_A, USER_B],
      injectInsertError: (_rows, attempt) => {
        if (attempt === 1) {
          return {
            code: "23505",
            message:
              'duplicate key value violates unique constraint "notifications_inst_user_dedupe_uidx"',
          };
        }
        if (attempt === 3) {
          return {
            code: "23503",
            message: 'violates foreign key constraint "notifications_user_id_fkey"',
          };
        }
        return null;
      },
    });
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");
    const partialRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "FOLLOWUP_OVERDUE",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_A, USER_B],
        title: "Follow-up overdue",
        bodyText: "Follow-up requires review.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `partial-err:${LEAD_1}`,
      },
      { service: partialFailHarness.service as never },
    );

    expect(partialRes).toMatchObject({
      skipped: false,
      reason: "NOTIFICATION_PARTIAL_FAILURE",
      createdNotificationCount: 1,
      realtimeSentCount: 1,
    });
    expect(partialFailHarness.realtimeBroadcasts).toHaveLength(1);
    expect(partialFailHarness.realtimeBroadcasts[0]?.topic).toBe(`notifications:${INST_A}:${USER_A}`);
  });

  it("handles null or blank dedupeKey without triggering 23505 deduplication", async () => {
    const harness = createPartialIndexPostgresHarness({
      eligibleUserIds: [USER_A],
    });
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    const baseInput = {
      institutionId: INST_A,
      eventType: "LEAD_ASSIGNED" as const,
      sourceEntityType: "ADMISSION_LEAD",
      sourceEntityId: LEAD_1,
      recipientUserIds: [USER_A],
      title: "New lead assigned",
      bodyText: "Lead ISSM-001 assigned to you.",
      ctaPath: `/admissions/leads/${LEAD_1}`,
      targetType: "ADMISSION_LEAD" as const,
      targetId: LEAD_1,
    };

    const first = await dispatchNotificationEvent(
      { ...baseInput, dedupeKey: "" },
      { service: harness.service as never },
    );
    const second = await dispatchNotificationEvent(
      { ...baseInput, dedupeKey: null },
      { service: harness.service as never },
    );

    expect(first.createdNotificationCount).toBe(1);
    expect(second.createdNotificationCount).toBe(1);
    expect(harness.insertedNotifications).toHaveLength(2);
    expect(harness.insertedNotifications.every((r) => r.dedupe_key === null)).toBe(true);
    expect(harness.events.every((e) => e.dedupe_key === null)).toBe(true);
  });

  it("blocks stale notification links when a lead is reassigned away from a counsellor", async () => {
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
    }));
    vi.doMock("@/server/authz/admissions", () => ({
      requireAdmissionsUser: async () => ({
        session: { user: { id: USER_A, institution_id: INST_A } },
        admissionsRole: "COUNSELLOR",
        canManageLeadOps: false,
        canManageSetup: false,
        canManageTeam: false,
      }),
    }));
    vi.doMock("@/server/db/authenticated-client", () => ({
      createAuthenticatedServerClient: async () => ({
        from: (table: string) => {
          if (table === "notifications") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({
                        data: {
                          id: NOTIF_1,
                          cta_path: `/admissions/leads/${LEAD_1}`,
                          target_type: "ADMISSION_LEAD",
                          target_id: LEAD_1,
                          read_at: "2026-11-18T10:00:00Z",
                        },
                        error: null,
                      }),
                    }),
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
                    is: () => ({
                      maybeSingle: async () => ({
                        data: {
                          id: LEAD_1,
                          // Lead has now been reassigned to USER_B!
                          assigned_to_user_id: USER_B,
                          deleted_at: null,
                        },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      }),
    }));

    const { resolveAuthorizedNotificationTarget } = await import(
      "@/server/services/notifications/v1-inbox"
    );
    const result = await resolveAuthorizedNotificationTarget(NOTIF_1);
    expect(result.allowed).toBe(false);
    expect(result.targetPath).toBe("/admissions/notifications?notice=access-changed");
  });

  it("fails closed on lead notification targets for non-lead-ops readers without assignment", async () => {
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
    }));
    vi.doMock("@/server/authz/admissions", () => ({
      requireAdmissionsUser: async () => ({
        session: { user: { id: USER_A, institution_id: INST_A } },
        admissionsRole: "DOCUMENT_VERIFIER",
        canManageLeadOps: false,
        canManageSetup: false,
        canManageTeam: false,
      }),
    }));
    vi.doMock("@/server/db/authenticated-client", () => ({
      createAuthenticatedServerClient: async () => ({
        from: (table: string) => {
          if (table === "notifications") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({
                        data: {
                          id: NOTIF_1,
                          cta_path: `/admissions/leads/${LEAD_1}`,
                          target_type: "ADMISSION_LEAD",
                          target_id: LEAD_1,
                          read_at: "2026-11-18T10:00:00Z",
                        },
                        error: null,
                      }),
                    }),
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
                    is: () => ({
                      maybeSingle: async () => ({
                        data: {
                          id: LEAD_1,
                          assigned_to_user_id: null,
                          deleted_at: null,
                        },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          throw new Error(`Unexpected table ${table}`);
        },
      }),
    }));

    const { resolveAuthorizedNotificationTarget } = await import(
      "@/server/services/notifications/v1-inbox"
    );
    const result = await resolveAuthorizedNotificationTarget(NOTIF_1);
    expect(result.allowed).toBe(false);
    expect(result.targetPath).toBe("/admissions/notifications?notice=access-changed");
  });

  it("revokes only the current device on local logout and preserves other devices", async () => {
    const updatedCalls: Array<{ payload: Record<string, unknown>; eqs: Record<string, unknown> }> = [];
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
    }));
    vi.doMock("@/server/authz/require-user", () => ({
      requireActiveUser: async () => ({
        user: { id: USER_A, institution_id: INST_A },
      }),
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => ({
        from: () => ({
          update: (payload: Record<string, unknown>) => {
            const eqs: Record<string, unknown> = {};
            const chain = {
              eq(col: string, val: unknown) {
                eqs[col] = val;
                if (Object.keys(eqs).length === 3) {
                  updatedCalls.push({ payload, eqs });
                  return Promise.resolve({ error: null });
                }
                return chain;
              },
            };
            return chain;
          },
        }),
      }),
    }));

    const { revokePushDeviceOnLogout } = await import("@/server/services/notifications/v1-inbox");
    await revokePushDeviceOnLogout("device-laptop-01");

    expect(updatedCalls).toHaveLength(1);
    expect(updatedCalls[0]?.payload).toMatchObject({
      enabled: false,
      disabled_reason: "LOGOUT",
    });
    expect(updatedCalls[0]?.eqs).toEqual({
      user_id: USER_A,
      institution_id: INST_A,
      device_id: "device-laptop-01",
    });
  });

  it("keeps OPERATIONS_ALERTS mandatory in-app even if user attempts to turn them off", async () => {
    const upsertedRows: Array<Record<string, unknown>> = [];
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
    }));
    vi.doMock("@/server/authz/require-user", () => ({
      requireActiveUser: async () => ({
        user: { id: USER_A, institution_id: INST_A },
      }),
    }));
    vi.doMock("@/server/db/authenticated-client", () => ({
      createAuthenticatedServerClient: async () => ({
        from: () => ({
          upsert: async (rows: Array<Record<string, unknown>>) => {
            upsertedRows.push(...rows);
            return { error: null };
          },
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: upsertedRows,
                error: null,
              }),
            }),
          }),
        }),
      }),
    }));

    const { upsertOwnNotificationPreferences } = await import(
      "@/server/services/notifications/v1-inbox"
    );
    const saved = await upsertOwnNotificationPreferences([
      {
        category: "OPERATIONS_ALERTS",
        inAppEnabled: false,
        pushEnabled: false,
        nonCriticalEnabled: false,
      },
    ]);

    expect(upsertedRows[0]?.in_app_enabled).toBe(true);
    const opsRow = saved.find((r) => r.category === "OPERATIONS_ALERTS");
    expect(opsRow?.inAppEnabled).toBe(true);
    expect(opsRow?.mandatoryInApp).toBe(true);
  });

  it("rebinds shared browser push subscription cleanly when a second user logs in", async () => {
    const deletedFilters: Array<Record<string, unknown>> = [];
    let upserted: Record<string, unknown> | null = null;

    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
    }));
    vi.doMock("@/server/authz/require-user", () => ({
      requireActiveUser: async () => ({
        user: { id: USER_B, institution_id: INST_A },
      }),
    }));
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => ({
        from: () => ({
          delete: () => ({
            eq: (c1: string, v1: unknown) => ({
              neq: async (c2: string, v2: unknown) => {
                deletedFilters.push({ [c1]: v1, [`neq_${c2}`]: v2 });
                return { error: null };
              },
            }),
          }),
          upsert: (row: Record<string, unknown>) => {
            upserted = row;
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: "sub-2",
                    device_id: row.device_id,
                    device_label: row.device_label,
                    platform: row.platform,
                    user_agent_summary: row.user_agent_summary,
                    enabled: true,
                    failure_count: 0,
                    last_error_code: null,
                    created_at: new Date().toISOString(),
                    last_seen_at: new Date().toISOString(),
                    disabled_at: null,
                    disabled_reason: null,
                  },
                  error: null,
                }),
              }),
            };
          },
        }),
      }),
    }));

    process.env.ISSM_WEB_PUSH_ENABLED = "true";
    const { registerOwnPushSubscription } = await import(
      "@/server/services/notifications/v1-inbox"
    );

    const p256dh = Buffer.concat([Buffer.from([0x04]), Buffer.alloc(64, 1)]).toString("base64url");
    const authSecret = Buffer.alloc(16, 2).toString("base64url");

    const device = await registerOwnPushSubscription({
      deviceId: "shared-desk-pc-1",
      deviceLabel: "Chrome on Windows",
      platform: "DESKTOP_WEB",
      endpoint: "https://fcm.googleapis.com/fcm/send/shared-endpoint",
      p256dh,
      authSecret,
    });

    // Prior user's binding for this exact endpoint_hash is deleted before binding USER_B
    expect(deletedFilters).toHaveLength(1);
    expect(deletedFilters[0]).toHaveProperty("neq_user_id", USER_B);
    expect(upserted).toMatchObject({ user_id: USER_B, institution_id: INST_A });
    // Returned DTO never exposes endpoint or keys
    expect((device as Record<string, unknown>).endpoint).toBeUndefined();
    expect((device as Record<string, unknown>).p256dh).toBeUndefined();
    expect((device as Record<string, unknown>).authSecret).toBeUndefined();
  });
});

describe("Notifications V1 Stage 3A user-facing APIs & Realtime pilot restrictions", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPilot = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
  const origPush = process.env.ISSM_WEB_PUSH_ENABLED;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    delete process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
    process.env.ISSM_WEB_PUSH_ENABLED = "false";
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    if (origPilot === undefined) {
      delete process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
    } else {
      process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = origPilot;
    }
    process.env.ISSM_WEB_PUSH_ENABLED = origPush;
    vi.restoreAllMocks();
  });

  function setupPilotApiMocks(userDataClass: string | null) {
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
      getPublicEnv: () => ({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      }),
    }));
    vi.doMock("@/server/authz/require-user", () => ({
      requireActiveUser: async () => ({
        user: { id: USER_A, institution_id: INST_A },
      }),
    }));
    vi.doMock("@/server/authz/admissions", () => ({
      requireAdmissionsUser: async () => ({
        session: { user: { id: USER_A, institution_id: INST_A } },
        admissionsRole: "COUNSELLOR",
        canManageLeadOps: false,
        canManageSetup: false,
        canManageTeam: false,
      }),
    }));
    vi.doMock("@/server/db/authenticated-client", () => ({
      createAuthenticatedServerClient: async () => ({
        auth: {
          getSession: async () => ({
            data: { session: { access_token: "test-jwt-token" } },
            error: null,
          }),
        },
        from: (table: string) => {
          if (table === "users") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: userDataClass === null ? { data_class: null } : { data_class: userDataClass },
                      error: null,
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === "notifications") {
            const chain = {
              select: () => chain,
              eq: () => chain,
              is: () => chain,
              or: () => chain,
              order: () => chain,
              range: () => chain,
              update: () => chain,
              maybeSingle: async () => ({ data: null, error: null }),
              then: (resolve: (val: unknown) => unknown) =>
                Promise.resolve({ data: [], count: 0, error: null }).then(resolve),
            };
            return chain;
          }
          if (table === "notification_preferences") {
            const chain = {
              select: () => chain,
              eq: () => chain,
              then: (resolve: (val: unknown) => unknown) =>
                Promise.resolve({ data: [], error: null }).then(resolve),
            };
            return chain;
          }
          throw new Error(`Unexpected table ${table}`);
        },
      }),
    }));
  }

  it("allows TEST users on /api/notifications, preferences, read-all, and /api/notifications/realtime-token under pilot mode", async () => {
    setupPilotApiMocks("TEST");

    const listRoute = await import("@/app/api/notifications/route");
    const listRes = await listRoute.GET(new Request("https://issm.example/api/notifications"));
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toMatchObject({ ok: true, enabled: true, items: [], unreadCount: 0 });

    const tokenRoute = await import("@/app/api/notifications/realtime-token/route");
    const tokenRes = await tokenRoute.GET();
    expect(tokenRes.status).toBe(200);
    expect(await tokenRes.json()).toMatchObject({
      ok: true,
      topic: `notifications:${INST_A}:${USER_A}`,
      accessToken: "test-jwt-token",
    });

    const prefsRoute = await import("@/app/api/notifications/preferences/route");
    const prefsRes = await prefsRoute.GET();
    expect(prefsRes.status).toBe(200);
    expect(await prefsRes.json()).toMatchObject({ ok: true, enabled: true });

    const readAllRoute = await import("@/app/api/notifications/read-all/route");
    const readAllRes = await readAllRoute.POST();
    expect(readAllRes.status).toBe(200);
  });

  it("restricts REAL and UNKNOWN users on inbox APIs and blocks Realtime token / mutations during pilot mode", async () => {
    for (const badClass of ["REAL", "UNKNOWN", null]) {
      vi.resetModules();
      setupPilotApiMocks(badClass);

      const listRoute = await import("@/app/api/notifications/route");
      const listRes = await listRoute.GET(new Request("https://issm.example/api/notifications"));
      expect(listRes.status).toBe(200);
      expect(await listRes.json()).toMatchObject({ ok: true, enabled: false, items: [], unreadCount: 0 });

      const tokenRoute = await import("@/app/api/notifications/realtime-token/route");
      const tokenRes = await tokenRoute.GET();
      expect(tokenRes.status).toBe(404);
      expect(await tokenRes.json()).toMatchObject({ ok: false, code: "FEATURE_DISABLED" });

      const prefsRoute = await import("@/app/api/notifications/preferences/route");
      const prefsGetRes = await prefsRoute.GET();
      expect(prefsGetRes.status).toBe(200);
      expect(await prefsGetRes.json()).toMatchObject({ ok: true, enabled: false, preferences: [] });

      const prefsPutRes = await prefsRoute.PUT(
        new Request("https://issm.example/api/notifications/preferences", {
          method: "PUT",
          body: JSON.stringify({ preferences: [] }),
        }),
      );
      expect(prefsPutRes.status).toBe(404);

      const readAllRoute = await import("@/app/api/notifications/read-all/route");
      const readAllRes = await readAllRoute.POST();
      expect(readAllRes.status).toBe(404);

      const readOneRoute = await import("@/app/api/notifications/[id]/read/route");
      const readOneRes = await readOneRoute.POST(
        new Request(`https://issm.example/api/notifications/${NOTIF_1}/read`, { method: "POST" }),
        { params: Promise.resolve({ id: NOTIF_1 }) },
      );
      expect(readOneRes.status).toBe(404);

      const { resolveAuthorizedNotificationTarget } = await import(
        "@/server/services/notifications/v1-inbox"
      );
      const targetRes = await resolveAuthorizedNotificationTarget(NOTIF_1);
      expect(targetRes).toEqual({ allowed: false, targetPath: "/admissions/dashboard" });
    }
  });

  it("preserves 401/403 authentication and Admissions authorization checks during pilot mode", async () => {
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
      getPublicEnv: () => ({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      }),
    }));
    vi.doMock("@/server/authz/require-user", async () => {
      const { AppError } = await import("@/lib/errors/app-error");
      return {
        requireActiveUser: async () => {
          throw new AppError("UNAUTHENTICATED");
        },
      };
    });
    vi.doMock("@/server/authz/admissions", async () => {
      const { AppError } = await import("@/lib/errors/app-error");
      return {
        requireAdmissionsUser: async () => {
          throw new AppError("FORBIDDEN", "Admissions access required.");
        },
      };
    });

    const listRoute = await import("@/app/api/notifications/route");
    const listRes = await listRoute.GET(new Request("https://issm.example/api/notifications"));
    expect(listRes.status).toBe(401);

    const readAllRoute = await import("@/app/api/notifications/read-all/route");
    const readAllRes = await readAllRoute.POST();
    expect(readAllRes.status).toBe(401);

    const tokenRoute = await import("@/app/api/notifications/realtime-token/route");
    const tokenRes = await tokenRoute.GET();
    expect(tokenRes.status).toBe(401);
  });

  it("rejects stale/mismatched Realtime session user and inactive (403) users on /api/notifications/realtime-token", async () => {
    vi.resetModules();
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
      getPublicEnv: () => ({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      }),
    }));
    vi.doMock("@/server/authz/require-user", async () => {
      const { AppError } = await import("@/lib/errors/app-error");
      return {
        requireActiveUser: async () => {
          throw new AppError("FORBIDDEN", "Account inactive.");
        },
      };
    });
    const forbiddenRoute = await import("@/app/api/notifications/realtime-token/route");
    const forbiddenRes = await forbiddenRoute.GET();
    expect(forbiddenRes.status).toBe(403);

    vi.resetModules();
    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
      getPublicEnv: () => ({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      }),
    }));
    vi.doMock("@/server/authz/require-user", () => ({
      requireActiveUser: async () => ({
        user: { id: USER_A, institution_id: INST_A, status: "ACTIVE" },
        roles: ["FACULTY"],
        moduleRoles: [],
      }),
    }));
    vi.doMock("@/server/db/authenticated-client", () => ({
      createAuthenticatedServerClient: async () => ({
        auth: {
          getSession: async () => ({
            data: { session: { access_token: "stale-other-jwt", user: { id: USER_B } } },
            error: null,
          }),
        },
        from: () => ({
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { data_class: "TEST" }, error: null }),
              }),
            }),
          }),
        }),
      }),
    }));
    const mismatchRoute = await import("@/app/api/notifications/realtime-token/route");
    const mismatchRes = await mismatchRoute.GET();
    expect(mismatchRes.status).toBe(401);
  });
});
