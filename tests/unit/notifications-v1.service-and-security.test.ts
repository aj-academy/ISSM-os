import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  isNotificationsEnabled,
  isNotificationsPilotTestScopeOnly,
  isWebPushEnabled,
  safePushCopyForEvent,
  sanitizeNotificationText,
} from "@/lib/notifications/v1-config";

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
    expect(pushCopy.title).toBe("New lead assigned");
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
            upsert: (rows: Array<Record<string, unknown>>) => ({
              select: async () => {
                const fresh: Array<{ id: string; user_id: string; created_at: string }> = [];
                for (const r of rows) {
                  const k = `${r.institution_id}:${r.user_id}:${r.dedupe_key}`;
                  if (seenDedupe.has(k)) continue;
                  seenDedupe.add(k);
                  insertedNotifications.push(r);
                  fresh.push({
                    id: `notif-${fresh.length + 1}`,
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
    expect(tokenRes.status).toBe(403);
  });
});
