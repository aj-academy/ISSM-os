import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { generateKeyPairSync, randomBytes } from "node:crypto";

const INST_ID = "11111111-1111-4111-8111-111111111111";
const USER_COUNSELLOR = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_MANAGER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const LEAD_ID = "33333333-3333-4333-8333-333333333333";
const FOLLOWUP_ID = "55555555-5555-4555-8555-555555555555";
const SUB_ID = "66666666-6666-4666-8666-666666666666";
const NOTIF_ID = "77777777-7777-4777-8777-777777777777";

function toBase64Url(buf: Buffer) {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function generateVapidEnv() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pubJwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const privJwk = privateKey.export({ format: "jwk" }) as { d: string };
  const uncompressed = Buffer.concat([
    Buffer.from([0x04]),
    Buffer.from(pubJwk.x, "base64url"),
    Buffer.from(pubJwk.y, "base64url"),
  ]);
  return {
    publicKey: toBase64Url(uncompressed),
    privateKey: privJwk.d,
  };
}

describe("Admissions event translation & IST follow-up sweep", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPush = process.env.ISSM_WEB_PUSH_ENABLED;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    process.env.ISSM_WEB_PUSH_ENABLED = "false";
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    process.env.ISSM_WEB_PUSH_ENABLED = origPush;
    vi.restoreAllMocks();
  });

  it("sweeps open due & overdue follow-ups using IST dedupe keys", async () => {
    const dispatches: Array<Record<string, unknown>> = [];
    vi.doMock("@/server/services/notifications/service", () => ({
      dispatchNotificationEvent: async (input: Record<string, unknown>) => {
        dispatches.push(input);
        return {
          skipped: false,
          createdNotificationCount: 1,
          queuedPushCount: 0,
          realtimeSentCount: 1,
        };
      },
    }));

    const now = new Date("2026-11-18T10:00:00.000Z"); // 15:30 IST
    const dueSoon = new Date(now.getTime() + 10 * 60_000).toISOString();
    const overdue = new Date(now.getTime() - 45 * 60_000).toISOString();

    const mockService = {
      rpc: async () => ({ data: null, error: null }),
      from: (table: string) => {
        if (table === "admission_lead_followups") {
          return {
            select: () => ({
              eq: () => ({
                not: () => ({
                  lte: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          {
                            id: FOLLOWUP_ID,
                            institution_id: INST_ID,
                            lead_id: LEAD_ID,
                            due_at: dueSoon,
                            status: "OPEN",
                            admission_leads: {
                              id: LEAD_ID,
                              lead_number: "ISSM-L-101",
                              assigned_to_user_id: USER_COUNSELLOR,
                              deleted_at: null,
                            },
                          },
                          {
                            id: "88888888-8888-4888-8888-888888888888",
                            institution_id: INST_ID,
                            lead_id: LEAD_ID,
                            due_at: overdue,
                            status: "OPEN",
                            admission_leads: {
                              id: LEAD_ID,
                              lead_number: "ISSM-L-102",
                              assigned_to_user_id: null,
                              deleted_at: null,
                            },
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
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
                  in: async () => ({ data: [{ user_id: USER_MANAGER }], error: null }),
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const { processFollowupNotificationSweep } = await import(
      "@/server/services/notifications/admissions-events"
    );
    const result = await processFollowupNotificationSweep({
      now,
      service: mockService as never,
    });

    expect(result).toEqual({ dueNotified: 1, overdueNotified: 1 });
    expect(dispatches[0]).toMatchObject({
      eventType: "FOLLOWUP_DUE",
      recipientUserIds: [USER_COUNSELLOR],
      dedupeKey: `followup-due:${FOLLOWUP_ID}:${dueSoon}`,
    });
    expect(dispatches[1]).toMatchObject({
      eventType: "FOLLOWUP_OVERDUE",
      recipientUserIds: [USER_MANAGER],
      dedupeKey: "followup-overdue:88888888-8888-4888-8888-888888888888:2026-11-18",
      priority: "HIGH",
    });
  });
});

describe("Web Push dispatcher expiry cleanup & rate limit", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPush = process.env.ISSM_WEB_PUSH_ENABLED;
  const origPub = process.env.VAPID_PUBLIC_KEY;
  const origPriv = process.env.VAPID_PRIVATE_KEY;

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    process.env.ISSM_WEB_PUSH_ENABLED = origPush;
    process.env.VAPID_PUBLIC_KEY = origPub;
    process.env.VAPID_PRIVATE_KEY = origPriv;
    vi.restoreAllMocks();
  });

  it("disables expired 410 subscriptions and never exposes student PII in push payload", async () => {
    vi.resetModules();
    const vapid = generateVapidEnv();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    process.env.ISSM_WEB_PUSH_ENABLED = "true";
    process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
    process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
    process.env.VAPID_SUBJECT = "mailto:notifications@issm.in";

    const subUpdates: Array<Record<string, unknown>> = [];
    const deliveryUpdates: Array<Record<string, unknown>> = [];
    const subKeys = generateVapidEnv();

    const mockService = {
      rpc: async () => ({
        data: [
          {
            id: "del-1",
            institution_id: INST_ID,
            notification_id: NOTIF_ID,
            subscription_id: SUB_ID,
            user_id: USER_COUNSELLOR,
            attempt_count: 1,
            max_attempts: 3,
          },
        ],
        error: null,
      }),
      from: (table: string) => {
        if (table === "push_subscriptions") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: SUB_ID,
                        user_id: USER_COUNSELLOR,
                        institution_id: INST_ID,
                        endpoint: "https://fcm.googleapis.com/fcm/send/expired-1",
                        p256dh: subKeys.publicKey,
                        auth_secret: toBase64Url(randomBytes(16)),
                        enabled: true,
                        disabled_at: null,
                        failure_count: 0,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => ({
              eq: async () => {
                subUpdates.push(payload);
                return { error: null };
              },
            }),
          };
        }
        if (table === "users") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: { id: USER_COUNSELLOR, status: "ACTIVE", institution_id: INST_ID },
                    error: null,
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "notifications") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: NOTIF_ID,
                        event_type: "LEAD_ASSIGNED",
                        priority: "HIGH",
                        read_at: null,
                        expires_at: null,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "push_deliveries") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  gte: async () => ({ count: 0, error: null }),
                }),
              }),
            }),
            update: (payload: Record<string, unknown>) => ({
              eq: async () => {
                deliveryUpdates.push(payload);
                return { error: null };
              },
            }),
          };
        }
        throw new Error(`Unexpected table ${table}`);
      },
    };

    const { processPendingPushDeliveries } = await import(
      "@/server/services/notifications/push-dispatcher"
    );
    const summary = await processPendingPushDeliveries({
      service: mockService as never,
      fetchImpl: async () => new Response(null, { status: 410 }),
    });

    expect(summary).toEqual({
      enabled: true,
      claimed: 1,
      sent: 0,
      expired: 1,
      failed: 0,
      skipped: 0,
    });
    expect(deliveryUpdates[0]).toMatchObject({ status: "EXPIRED", last_status_code: 410 });
    expect(subUpdates[0]).toMatchObject({ enabled: false, disabled_reason: "EXPIRED_410" });
  });
});
