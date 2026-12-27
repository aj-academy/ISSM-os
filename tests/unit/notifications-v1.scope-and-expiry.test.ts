import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";

const REAL_SCOPE_A = "90000000-0000-4000-8000-000000000001";
const TEST_SCOPE_DEV_A = "90000000-0000-4000-8000-000000000002";
const TEST_SCOPE_DEV_B = "90000000-0000-4000-8000-000000000003";
const REAL_SCOPE_INST_B = "90000000-0000-4000-8000-000000000004";

const USER_REAL = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const USER_TEST_A = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
const USER_TEST_B = "aaaaaaaa-aaaa-4aaa-8aaa-000000000003";
const USER_UNKNOWN = "aaaaaaaa-aaaa-4aaa-8aaa-000000000004";

const LEAD_1 = "33333333-3333-4333-8333-333333333331";
const LEAD_2 = "33333333-3333-4333-8333-333333333332";

type MockDbState = {
  users: Array<{ id: string; institution_id: string; status: string; data_class: string }>;
  dataScopes: Array<{ id: string; institution_id: string; kind: "REAL" | "TEST"; owner_user_id: string | null }>;
  memberships: Array<{ scope_id: string; user_id: string }>;
  leads: Array<{
    id: string;
    institution_id: string;
    lead_number?: string;
    assigned_to_user_id?: string | null;
    deleted_at?: string | null;
    scope_id: string | null;
  }>;
  followups?: Array<{
    id: string;
    institution_id: string;
    scope_id: string | null;
    lead_id: string;
    due_at: string;
    status: string;
    admission_leads: Record<string, unknown>;
  }>;
  events: Array<Record<string, unknown>>;
  notifications: Array<Record<string, unknown>>;
};

function createScopedMockService(state: MockDbState) {
  function buildFilterableQuery(
    rowsInput: Array<Record<string, unknown>>,
    mode: "select" | "insert" | "upsert",
    payload?: Record<string, unknown> | Array<Record<string, unknown>>,
  ) {
    const filters: Array<(r: Record<string, unknown>) => boolean> = [];
    let limitCount: number | null = null;

    const api = {
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return api;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return api;
      },
      not(col: string, op: string, val: unknown) {
        if (op === "is" && val === null) {
          filters.push((r) => r[col] !== null && r[col] !== undefined);
        }
        return api;
      },
      lte(col: string, val: unknown) {
        filters.push((r) => String(r[col] ?? "") <= String(val));
        return api;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (val === null ? r[col] === null || r[col] === undefined : r[col] === val));
        return api;
      },
      order() {
        return api;
      },
      limit(n: number) {
        limitCount = n;
        return api;
      },
      async maybeSingle() {
        const matched = rowsInput.filter((r) => filters.every((fn) => fn(r)));
        return { data: matched[0] ?? null, error: null };
      },
      async single() {
        const matched = rowsInput.filter((r) => filters.every((fn) => fn(r)));
        return { data: matched[0] ?? null, error: matched[0] ? null : { code: "PGRST116" } };
      },
      select() {
        if (mode === "insert" && payload && !Array.isArray(payload)) {
          const dup = state.events.find(
            (e) => e.institution_id === payload.institution_id && e.dedupe_key === payload.dedupe_key,
          );
          if (dup) {
            return {
              maybeSingle: async () => ({ data: null, error: { code: "23505" } }),
            };
          }
          const created = { id: `evt-${state.events.length + 1}`, ...payload };
          state.events.push(created);
          return {
            maybeSingle: async () => ({ data: { id: created.id }, error: null }),
          };
        }
        if ((mode === "insert" || mode === "upsert") && Array.isArray(payload)) {
          return Promise.resolve().then(() => {
            const batchKeys = new Set<string>();
            const eventUsers = new Set<string>();
            const pending: Array<Record<string, unknown>> = [];
            for (const item of payload) {
              const eventUserKey = `${item.event_id}:${item.user_id}`;
              if (mode === "upsert" && (eventUsers.has(eventUserKey) || state.notifications.some((n) => n.event_id === item.event_id && n.user_id === item.user_id))) continue;
              eventUsers.add(eventUserKey);
              if (item.dedupe_key !== null && item.dedupe_key !== undefined) {
                const key = `${item.institution_id}:${item.user_id}:${item.dedupe_key}`;
                const dup = state.notifications.some(
                  (n) =>
                    n.institution_id === item.institution_id &&
                    n.user_id === item.user_id &&
                    n.dedupe_key === item.dedupe_key,
                );
                if (dup || batchKeys.has(key)) {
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
              pending.push(item);
            }
            const fresh: Array<{ id: string; user_id: string; created_at: string }> = [];
            for (const item of pending) {
              const row: Record<string, unknown> = {
                ...item,
                id: `notif-${state.notifications.length + 1}`,
                created_at: new Date().toISOString(),
              };
              state.notifications.push(row);
              fresh.push({
                id: String(row.id),
                user_id: String(row.user_id),
                created_at: String(row.created_at),
              });
            }
            return { data: fresh, error: null };
          });
        }
        return api;
      },
      then(resolve: (res: { data: unknown[]; error: null }) => unknown) {
        let matched = rowsInput.filter((r) => filters.every((fn) => fn(r)));
        if (limitCount !== null) matched = matched.slice(0, limitCount);
        return Promise.resolve({ data: matched, error: null }).then(resolve);
      },
    };
    return api;
  }

  return {
    channel: () => ({ httpSend: async () => "ok" }),
    removeChannel: async () => "ok",
    rpc: async () => ({ data: null, error: null }),
    from(table: string) {
      if (table === "users") return buildFilterableQuery(state.users, "select");
      if (table === "data_scopes") return buildFilterableQuery(state.dataScopes, "select");
      if (table === "data_scope_memberships") return buildFilterableQuery(state.memberships, "select");
      if (table === "admission_leads") return buildFilterableQuery(state.leads, "select");
      if (table === "admission_lead_followups") return buildFilterableQuery(state.followups ?? [], "select");
      if (table === "admissions_staff_memberships") {
        return buildFilterableQuery(
          state.users.map((u) => ({ user_id: u.id, institution_id: u.institution_id, status: "ACTIVE" })),
          "select",
        );
      }
      if (table === "user_module_roles" || table === "user_roles" || table === "notification_preferences") {
        return buildFilterableQuery([], "select");
      }
      if (table === "notification_events") {
        return {
          select: () => buildFilterableQuery(state.events, "select"),
          insert: (row: Record<string, unknown>) => buildFilterableQuery(state.events, "insert", row),
        };
      }
      if (table === "notifications") {
        return {
          insert: (rows: Array<Record<string, unknown>>) =>
            buildFilterableQuery(state.notifications, "insert", rows),
          upsert: (rows: Array<Record<string, unknown>>, opts?: { onConflict?: string; ignoreDuplicates?: boolean }) => {
            if (opts?.onConflict !== "event_id,user_id" || !opts.ignoreDuplicates) {
              return { select: async () => ({ data: null, error: { code: "42P10", message: "invalid conflict target" } }) };
            }
            return buildFilterableQuery(state.notifications, "upsert", rows);
          },
        };
      }
      return buildFilterableQuery([], "select");
    },
  };
}

function baseState(): MockDbState {
  return {
    users: [
      { id: USER_REAL, institution_id: INST_A, status: "ACTIVE", data_class: "REAL" },
      { id: USER_TEST_A, institution_id: INST_A, status: "ACTIVE", data_class: "TEST" },
      { id: USER_TEST_B, institution_id: INST_A, status: "ACTIVE", data_class: "TEST" },
      { id: USER_UNKNOWN, institution_id: INST_A, status: "ACTIVE", data_class: "UNKNOWN" },
    ],
    dataScopes: [
      { id: REAL_SCOPE_A, institution_id: INST_A, kind: "REAL", owner_user_id: null },
      { id: TEST_SCOPE_DEV_A, institution_id: INST_A, kind: "TEST", owner_user_id: USER_TEST_A },
      { id: TEST_SCOPE_DEV_B, institution_id: INST_A, kind: "TEST", owner_user_id: USER_TEST_B },
      { id: REAL_SCOPE_INST_B, institution_id: INST_B, kind: "REAL", owner_user_id: null },
    ],
    memberships: [
      { scope_id: REAL_SCOPE_A, user_id: USER_REAL },
      { scope_id: TEST_SCOPE_DEV_A, user_id: USER_TEST_A },
      { scope_id: TEST_SCOPE_DEV_B, user_id: USER_TEST_B },
    ],
    leads: [
      { id: LEAD_1, institution_id: INST_A, lead_number: "L-REAL-1", assigned_to_user_id: USER_REAL, deleted_at: null, scope_id: REAL_SCOPE_A },
      { id: LEAD_2, institution_id: INST_A, lead_number: "L-TEST-A", assigned_to_user_id: USER_TEST_A, deleted_at: null, scope_id: TEST_SCOPE_DEV_A },
    ],
    events: [],
    notifications: [],
  };
}

describe("Notifications V1 PR #359 scope assignment and REAL/TEST isolation", () => {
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

  it("delivers REAL notification only to authorized REAL recipients with REAL scope_id on event and rows", async () => {
    const state = baseState();
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    const res = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: REAL_SCOPE_A,
        eventType: "NEW_LEAD_RECEIVED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_REAL, USER_TEST_A, USER_TEST_B, USER_UNKNOWN],
        title: "New lead",
        bodyText: "Lead L-REAL-1 received.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `lead:${LEAD_1}`,
      },
      { service: createScopedMockService(state) as never },
    );

    expect(res.skipped).toBe(false);
    expect(res.scopeId).toBe(REAL_SCOPE_A);
    expect(res.createdNotificationCount).toBe(1);
    expect(state.events).toHaveLength(1);
    expect(state.events[0]?.scope_id).toBe(REAL_SCOPE_A);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]?.user_id).toBe(USER_REAL);
    expect(state.notifications[0]?.scope_id).toBe(REAL_SCOPE_A);
  });

  it("delivers TEST notification only within developer A's TEST scope and blocks REAL and developer B leakage", async () => {
    const state = baseState();
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    const res = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "NEW_LEAD_RECEIVED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_REAL, USER_TEST_A, USER_TEST_B, USER_UNKNOWN],
        title: "New test lead",
        bodyText: "Lead L-TEST-A received.",
        ctaPath: `/admissions/leads/${LEAD_2}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: `lead:${LEAD_2}`,
      },
      { service: createScopedMockService(state) as never },
    );

    expect(res.skipped).toBe(false);
    expect(res.scopeId).toBe(TEST_SCOPE_DEV_A);
    expect(res.createdNotificationCount).toBe(1);
    expect(state.events[0]?.scope_id).toBe(TEST_SCOPE_DEV_A);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]?.user_id).toBe(USER_TEST_A);
    expect(state.notifications[0]?.scope_id).toBe(TEST_SCOPE_DEV_A);
  });

  it("rejects unresolved, cross-institution, and ambiguous scopes without writing NULL-scoped TEST notifications", async () => {
    const state = baseState();
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");
    const mock = createScopedMockService(state);

    // 1. Cross-institution scopeId rejected
    const crossInst = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: REAL_SCOPE_INST_B,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_REAL],
        title: "Assigned",
        bodyText: "Lead assigned",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: "cross-inst",
      },
      { service: mock as never },
    );
    expect(crossInst.skipped).toBe(true);
    expect(crossInst.reason).toBe("UNRESOLVED_SCOPE");

    // 2. TEST user without explicit/entity/actor TEST scope rejected (never NULL-scoped)
    const testUnscoped = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "SYSTEM_WORKFLOW_FAILURE",
        sourceEntityType: "AUTOMATION",
        sourceEntityId: "55555555-5555-4555-8555-555555555555",
        recipientUserIds: [USER_TEST_A],
        title: "Alert",
        bodyText: "Alert body",
        ctaPath: "/admissions/notifications",
        targetType: "AUTOMATION",
        targetId: null,
        dedupeKey: "unscoped-test",
      },
      { service: mock as never },
    );
    expect(testUnscoped.skipped).toBe(true);
    expect(testUnscoped.reason).toBe("UNRESOLVED_SCOPE");

    // 3. Mixed REAL + TEST recipients without explicit scope rejected as AMBIGUOUS_SCOPE
    const ambiguous = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "SYSTEM_WORKFLOW_FAILURE",
        sourceEntityType: "AUTOMATION",
        sourceEntityId: "55555555-5555-4555-8555-555555555556",
        recipientUserIds: [USER_REAL, USER_TEST_A],
        title: "Alert",
        bodyText: "Alert body",
        ctaPath: "/admissions/notifications",
        targetType: "AUTOMATION",
        targetId: null,
        dedupeKey: "ambiguous-mix",
      },
      { service: mock as never },
    );
    expect(ambiguous.skipped).toBe(true);
    expect(ambiguous.reason).toBe("AMBIGUOUS_SCOPE");

    // 4. Invalid institution ID rejected
    const invalidInst = await dispatchNotificationEvent(
      {
        institutionId: "not-a-uuid",
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_REAL],
        title: "Assigned",
        bodyText: "Body",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: "bad-inst",
      },
      { service: mock as never },
    );
    expect(invalidInst.skipped).toBe(true);
    expect(invalidInst.reason).toBe("INVALID_SCOPE");

    expect(state.events).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);
  });

  it("keeps dedupe isolation across TEST scopes and prevents duplicates within the same scope", async () => {
    const state = baseState();
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");
    const mock = createScopedMockService(state);

    const firstA = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "NEW_LEAD_RECEIVED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_A],
        title: "Bulk import",
        bodyText: "Imported",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "bulk:2026-11-23T12",
      },
      { service: mock as never },
    );
    const dupA = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "NEW_LEAD_RECEIVED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_A],
        title: "Bulk import",
        bodyText: "Imported",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "bulk:2026-11-23T12",
      },
      { service: mock as never },
    );
    const firstB = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_B,
        eventType: "NEW_LEAD_RECEIVED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_B],
        title: "Bulk import",
        bodyText: "Imported",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "bulk:2026-11-23T12",
      },
      { service: mock as never },
    );

    expect(firstA.createdNotificationCount).toBe(1);
    expect(dupA.createdNotificationCount).toBe(0);
    expect(firstB.createdNotificationCount).toBe(1);
    expect(state.notifications).toHaveLength(2);
    expect(state.notifications[0]?.scope_id).toBe(TEST_SCOPE_DEV_A);
    expect(state.notifications[1]?.scope_id).toBe(TEST_SCOPE_DEV_B);
  });

  it("propagates lead scope_id through Admissions domain event and follow-up sweep", async () => {
    const state = baseState();
    state.followups = [
      {
        id: "77777777-7777-4777-8777-777777777771",
        institution_id: INST_A,
        scope_id: TEST_SCOPE_DEV_A,
        lead_id: LEAD_2,
        due_at: "2026-11-23T12:10:00.000Z",
        status: "OPEN",
        admission_leads: {
          id: LEAD_2,
          scope_id: TEST_SCOPE_DEV_A,
          lead_number: "L-TEST-A",
          assigned_to_user_id: USER_TEST_A,
          deleted_at: null,
        },
      },
    ];

    const { dispatchNotificationsForAdmissionDomainEvent, processFollowupNotificationSweep } =
      await import("@/server/services/notifications/admissions-events");
    const mock = createScopedMockService(state);

    const leadEvtRes = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "evt-dom-1",
        institution_id: INST_A,
        scope_id: TEST_SCOPE_DEV_A,
        event_type: "LEAD_ASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_2,
        event_key: "lead-assign-1",
        payload: { lead_id: LEAD_2, new_owner_user_id: USER_TEST_A },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-11-23T12:00:00.000Z",
      },
      { service: mock as never },
    );
    expect(leadEvtRes?.createdNotificationCount).toBe(1);
    expect(leadEvtRes?.scopeId).toBe(TEST_SCOPE_DEV_A);

    const sweepRes = await processFollowupNotificationSweep({
      now: new Date("2026-11-23T12:00:00.000Z"),
      service: mock as never,
    });
    expect(sweepRes).toEqual({ dueNotified: 1, overdueNotified: 0 });
    expect(state.notifications).toHaveLength(2);
    expect(state.notifications.every((n) => n.scope_id === TEST_SCOPE_DEV_A)).toBe(true);
  });
});

describe("Notifications V1 expired notification filtering & pagination", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPilot = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = "false";
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = origPilot;
    vi.restoreAllMocks();
  });

  it("excludes expired notifications from inbox listing, pagination totals, and unread count while keeping no-expiry rows", async () => {
    const nowMs = Date.now();
    const rows = [
      {
        id: "10000000-0000-4000-8000-000000000001",
        user_id: USER_TEST_A,
        institution_id: INST_A,
        title: "Active no expiry",
        body_text: "Still valid",
        cta_path: "/admissions/leads",
        importance: "NORMAL",
        event_type: "NEW_LEAD_RECEIVED",
        category: "ADMISSIONS_LEADS",
        priority: "NORMAL",
        target_type: "ADMISSION_LEAD",
        target_id: LEAD_2,
        read_at: null,
        expires_at: null,
        created_at: new Date(nowMs - 1000).toISOString(),
      },
      {
        id: "10000000-0000-4000-8000-000000000002",
        user_id: USER_TEST_A,
        institution_id: INST_A,
        title: "Active future expiry",
        body_text: "Valid until tomorrow",
        cta_path: "/admissions/leads",
        importance: "NORMAL",
        event_type: "LEAD_ASSIGNED",
        category: "ADMISSIONS_LEADS",
        priority: "HIGH",
        target_type: "ADMISSION_LEAD",
        target_id: LEAD_2,
        read_at: new Date(nowMs - 500).toISOString(),
        expires_at: new Date(nowMs + 86_400_000).toISOString(),
        created_at: new Date(nowMs - 2000).toISOString(),
      },
      {
        id: "10000000-0000-4000-8000-000000000003",
        user_id: USER_TEST_A,
        institution_id: INST_A,
        title: "Expired unread",
        body_text: "Should be excluded",
        cta_path: "/admissions/leads",
        importance: "NORMAL",
        event_type: "FOLLOWUP_DUE",
        category: "ADMISSIONS_FOLLOWUPS",
        priority: "NORMAL",
        target_type: "ADMISSION_LEAD",
        target_id: LEAD_2,
        read_at: null,
        expires_at: new Date(nowMs - 60_000).toISOString(),
        created_at: new Date(nowMs - 3000).toISOString(),
      },
    ];

    vi.doMock("@/lib/env/public", () => ({
      isPublicSupabaseConfigured: () => true,
      getPublicEnv: () => ({
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      }),
    }));
    vi.doMock("@/server/services/notifications/enrich-new-lead-bodies", () => ({
      enrichNewLeadNotificationBodies: async <T>(_institutionId: string, items: T[]) => items,
    }));
    vi.doMock("@/server/authz/require-user", () => ({
      requireActiveUser: async () => ({
        user: { id: USER_TEST_A, institution_id: INST_A },
      }),
    }));
    vi.doMock("@/server/authz/admissions", () => ({
      requireAdmissionsUser: async () => ({
        session: { user: { id: USER_TEST_A, institution_id: INST_A } },
        admissionsRole: "COUNSELLOR",
        canManageLeadOps: false,
        canManageSetup: false,
        canManageTeam: false,
      }),
    }));
    vi.doMock("@/server/db/authenticated-client", () => ({
      createAuthenticatedServerClient: async () => ({
        from: () => {
          const filters: Array<(r: (typeof rows)[number]) => boolean> = [];
          let rangeFrom = 0;
          let rangeTo = 49;
          let headOnly = false;
          const q = {
            select(_cols: string, opts?: { count?: string; head?: boolean }) {
              headOnly = Boolean(opts?.head);
              return q;
            },
            eq(col: string, val: unknown) {
              filters.push((r) => (r as Record<string, unknown>)[col] === val);
              return q;
            },
            is(col: string, val: unknown) {
              filters.push((r) =>
                val === null
                  ? (r as Record<string, unknown>)[col] === null
                  : (r as Record<string, unknown>)[col] === val,
              );
              return q;
            },
            gt(col: string, val: unknown) {
              filters.push((r) => {
                const current = (r as Record<string, unknown>)[col];
                if (current == null) return false;
                return Date.parse(String(current)) > Date.parse(String(val));
              });
              return q;
            },
            gte(col: string, val: unknown) {
              filters.push((r) => String((r as Record<string, unknown>)[col] ?? "") >= String(val));
              return q;
            },
            lte(col: string, val: unknown) {
              filters.push((r) => String((r as Record<string, unknown>)[col] ?? "") <= String(val));
              return q;
            },
            or(expr: string) {
              if (expr.includes("expires_at.is.null")) {
                const gtMatch = expr.match(/expires_at\.gt\.([^,]+)/);
                const cutoff = gtMatch ? Date.parse(gtMatch[1]!) : Date.now();
                filters.push(
                  (r) => r.expires_at === null || Date.parse(String(r.expires_at)) > cutoff,
                );
              }
              return q;
            },
            order() {
              return q;
            },
            range(from: number, to: number) {
              rangeFrom = from;
              rangeTo = to;
              return q;
            },
            async maybeSingle() {
              const matched = rows.filter((r) => filters.every((fn) => fn(r)));
              return { data: matched[0] ?? null, error: null };
            },
            then(resolve: (res: { data: unknown[] | null; count: number; error: null }) => unknown) {
              const matched = rows.filter((r) => filters.every((fn) => fn(r)));
              const sliced = headOnly ? null : matched.slice(rangeFrom, rangeTo + 1);
              return Promise.resolve({
                data: sliced,
                count: matched.length,
                error: null,
              }).then(resolve);
            },
          };
          return q;
        },
      }),
    }));

    const { listOwnNotificationsPaginated, resolveAuthorizedNotificationTarget } = await import(
      "@/server/services/notifications/v1-inbox"
    );

    const page1 = await listOwnNotificationsPaginated({ filter: "all", page: 1, pageSize: 1 });
    expect(page1.total).toBe(2);
    expect(page1.unreadCount).toBe(1);
    expect(page1.hasMore).toBe(true);
    expect(page1.items.map((i) => i.id)).toEqual(["10000000-0000-4000-8000-000000000001"]);

    const page2 = await listOwnNotificationsPaginated({ filter: "all", page: 2, pageSize: 1 });
    expect(page2.total).toBe(2);
    expect(page2.hasMore).toBe(false);
    expect(page2.items.map((i) => i.id)).toEqual(["10000000-0000-4000-8000-000000000002"]);

    const unreadOnly = await listOwnNotificationsPaginated({ filter: "unread", page: 1, pageSize: 10 });
    expect(unreadOnly.total).toBe(1);
    expect(unreadOnly.unreadCount).toBe(1);
    expect(unreadOnly.items.map((i) => i.id)).toEqual(["10000000-0000-4000-8000-000000000001"]);

    // Direct open of an expired notification fails closed without marking read
    rows[0] = rows[2]!;
    const openExpired = await resolveAuthorizedNotificationTarget(
      "10000000-0000-4000-8000-000000000003",
    );
    expect(openExpired.allowed).toBe(false);
    expect(openExpired.targetPath).toBe("/admissions/notifications?notice=unavailable");
  });

  it("fails closed when service_role receives 42501 permission denied on data_scopes or data_scope_memberships and restores strict scoping once granted", async () => {
    const state = baseState();
    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");
    const baseMock = createScopedMockService(state);

    let denyDataScopes = true;
    let denyMemberships = false;
    let simulateMissingDataClass = false;

    const permissionGuardedMock = {
      ...baseMock,
      from(table: string) {
        if (table === "users" && simulateMissingDataClass) {
          const origUsers = baseMock.from("users") as unknown as { select: () => unknown };
          return {
            select(cols: string) {
              if (cols.includes("data_class")) {
                const chain = {
                  eq: () => chain,
                  in: async () => ({
                    data: null,
                    error: { code: "42703", message: "column users.data_class does not exist" },
                  }),
                };
                return chain;
              }
              return origUsers.select();
            },
          };
        }
        if (table === "data_scopes" && denyDataScopes) {
          const err42501 = {
            code: "42501",
            message: "permission denied for table data_scopes",
          };
          const chain = {
            select: () => chain,
            eq: () => chain,
            limit: async () => ({ data: null, error: err42501 }),
            maybeSingle: async () => ({ data: null, error: err42501 }),
            single: async () => ({ data: null, error: err42501 }),
          };
          return chain;
        }
        if (table === "data_scope_memberships" && denyMemberships) {
          const err42501 = {
            code: "42501",
            message: "permission denied for table data_scope_memberships",
          };
          const chain = {
            select: () => chain,
            eq: () => chain,
            in: async () => ({ data: null, error: err42501 }),
          };
          return chain;
        }
        return baseMock.from(table);
      },
    };

    // 1. 42501 on data_scopes fails closed (UNRESOLVED_SCOPE)
    const deniedScopesRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_A, USER_REAL],
        title: "Assigned",
        bodyText: "Lead assigned",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "perm-denied-scopes",
      },
      { service: permissionGuardedMock as never },
    );
    expect(deniedScopesRes.skipped).toBe(true);
    expect(deniedScopesRes.reason).toBe("UNRESOLVED_SCOPE");
    expect(state.events).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);

    // 2. Even if data_class column were missing, 42501 on data_scopes must NEVER fall back to legacy unscoped allow
    simulateMissingDataClass = true;
    const deniedWithMissingClassRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_A],
        title: "Assigned",
        bodyText: "Lead assigned",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "perm-denied-no-fallback",
      },
      { service: permissionGuardedMock as never },
    );
    expect(deniedWithMissingClassRes.skipped).toBe(true);
    expect(deniedWithMissingClassRes.reason).toBe("UNRESOLVED_SCOPE");
    expect(state.events).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);
    simulateMissingDataClass = false;

    // 3. 42501 on data_scope_memberships also fails closed (UNRESOLVED_SCOPE)
    denyDataScopes = false;
    denyMemberships = true;
    const deniedMembershipsRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_A, USER_TEST_B],
        title: "Assigned",
        bodyText: "Lead assigned",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "perm-denied-memberships",
      },
      { service: permissionGuardedMock as never },
    );
    expect(deniedMembershipsRes.skipped).toBe(true);
    expect(deniedMembershipsRes.reason).toBe("UNRESOLVED_SCOPE");
    expect(state.events).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);

    // 4. Once SELECT is granted on both tables, only the authorized TEST scope member receives the notification
    denyMemberships = false;
    const grantedRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_A, USER_TEST_B, USER_REAL],
        title: "Assigned",
        bodyText: "Lead assigned",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "perm-granted-scoped",
      },
      { service: permissionGuardedMock as never },
    );
    expect(grantedRes.skipped).toBe(false);
    expect(grantedRes.scopeId).toBe(TEST_SCOPE_DEV_A);
    expect(grantedRes.createdNotificationCount).toBe(1);
    expect(state.events).toHaveLength(1);
    expect(state.events[0]?.scope_id).toBe(TEST_SCOPE_DEV_A);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]?.user_id).toBe(USER_TEST_A);
    expect(state.notifications[0]?.scope_id).toBe(TEST_SCOPE_DEV_A);
  });
});

describe("Notifications V1 Stage 3A Pilot TEST-Scope-Only Gate", () => {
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

  it("delivers TEST-scoped notifications while suppressing REAL and UNKNOWN events before persistence, push queueing, or Realtime", async () => {
    const state = baseState();
    const realtimeBroadcasts: Array<{ channel: string; event: string }> = [];
    const prefAndQueueTouches: string[] = [];

    const baseMock = createScopedMockService(state);
    const spiedService = {
      ...baseMock,
      channel(topic: string) {
        return {
          httpSend: async (event: string) => {
            realtimeBroadcasts.push({ channel: topic, event });
            return "ok";
          },
        };
      },
      from(table: string) {
        if (
          table === "notification_preferences" ||
          table === "push_subscriptions" ||
          table === "push_deliveries"
        ) {
          prefAndQueueTouches.push(table);
        }
        return baseMock.from(table);
      },
    };

    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");

    // 1. Default unset ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY suppresses explicit REAL scope
    const realExplicitRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: REAL_SCOPE_A,
        eventType: "NEW_LEAD_RECEIVED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_REAL, USER_TEST_A],
        title: "Real lead",
        bodyText: "Lead L-REAL-1 received.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `pilot-real-explicit:${LEAD_1}`,
      },
      { service: spiedService as never },
    );
    expect(realExplicitRes).toEqual({
      skipped: true,
      reason: "PILOT_TEST_SCOPE_ONLY",
      createdNotificationCount: 0,
      queuedPushCount: 0,
      realtimeSentCount: 0,
    });

    // 2. Unscoped REAL notification (derived from source entity scope or REAL recipients) is also suppressed
    const realUnscopedRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_1,
        recipientUserIds: [USER_REAL],
        title: "Real lead unscoped",
        bodyText: "Lead L-REAL-1 assigned.",
        ctaPath: `/admissions/leads/${LEAD_1}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_1,
        dedupeKey: `pilot-real-entity:${LEAD_1}`,
      },
      { service: spiedService as never },
    );
    expect(realUnscopedRes.skipped).toBe(true);
    expect(realUnscopedRes.reason).toBe("PILOT_TEST_SCOPE_ONLY");

    // 3. REAL actor without scopeId is suppressed
    const realActorRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        actorUserId: USER_REAL,
        eventType: "SYSTEM_WORKFLOW_FAILURE",
        sourceEntityType: "AUTOMATION",
        sourceEntityId: "55555555-5555-4555-8555-555555555599",
        recipientUserIds: [USER_REAL],
        title: "System alert",
        bodyText: "Workflow warning.",
        ctaPath: "/admissions/notifications",
        targetType: "AUTOMATION",
        targetId: null,
        dedupeKey: "pilot-real-actor",
      },
      { service: spiedService as never },
    );
    expect(realActorRes.skipped).toBe(true);
    expect(realActorRes.reason).toBe("PILOT_TEST_SCOPE_ONLY");

    // 4. UNKNOWN user / scope is suppressed
    const unknownRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        eventType: "SYSTEM_WORKFLOW_FAILURE",
        sourceEntityType: "AUTOMATION",
        sourceEntityId: "55555555-5555-4555-8555-555555555598",
        recipientUserIds: [USER_UNKNOWN],
        title: "Unknown alert",
        bodyText: "Should not deliver.",
        ctaPath: "/admissions/notifications",
        targetType: "AUTOMATION",
        targetId: null,
        dedupeKey: "pilot-unknown",
      },
      { service: spiedService as never },
    );
    expect(unknownRes.skipped).toBe(true);
    expect(unknownRes.reason).toBe("UNRESOLVED_SCOPE");

    // Verify ZERO DB event/notification writes, ZERO preference/push lookups, and ZERO Realtime signals occurred
    expect(state.events).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);
    expect(prefAndQueueTouches).toHaveLength(0);
    expect(realtimeBroadcasts).toHaveLength(0);

    // 5. TEST-scoped notification succeeds when recipients match verified TEST scope and blocks REAL/DEV_B leakage
    const testRes = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "NEW_LEAD_RECEIVED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_REAL, USER_TEST_A, USER_TEST_B, USER_UNKNOWN],
        title: "Test lead",
        bodyText: "Lead L-TEST-A received.",
        ctaPath: `/admissions/leads/${LEAD_2}`,
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: `pilot-test:${LEAD_2}`,
      },
      { service: spiedService as never },
    );
    expect(testRes.skipped).toBe(false);
    expect(testRes.scopeId).toBe(TEST_SCOPE_DEV_A);
    expect(testRes.createdNotificationCount).toBe(1);
    expect(testRes.queuedPushCount).toBe(0);
    expect(testRes.realtimeSentCount).toBe(1);
    expect(state.events).toHaveLength(1);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]?.user_id).toBe(USER_TEST_A);
    expect(state.notifications[0]?.scope_id).toBe(TEST_SCOPE_DEV_A);
    expect(realtimeBroadcasts).toHaveLength(1);
    expect(realtimeBroadcasts[0]?.channel).toBe(`notifications:${INST_A}:${USER_TEST_A}`);
  });

  it("fails closed when users.data_class is unavailable under pilot mode", async () => {
    const state = baseState();
    const baseMock = createScopedMockService(state);
    const missingDataClassMock = {
      ...baseMock,
      from(table: string) {
        if (table === "users") {
          const origUsers = baseMock.from("users") as unknown as { select: () => unknown };
          return {
            select(cols: string) {
              if (cols.includes("data_class")) {
                const chain = {
                  eq: () => chain,
                  in: async () => ({
                    data: null,
                    error: { code: "42703", message: "column users.data_class does not exist" },
                  }),
                };
                return chain;
              }
              return origUsers.select();
            },
          };
        }
        return baseMock.from(table);
      },
    };

    const { dispatchNotificationEvent } = await import("@/server/services/notifications/service");
    const res = await dispatchNotificationEvent(
      {
        institutionId: INST_A,
        scopeId: TEST_SCOPE_DEV_A,
        eventType: "LEAD_ASSIGNED",
        sourceEntityType: "ADMISSION_LEAD",
        sourceEntityId: LEAD_2,
        recipientUserIds: [USER_TEST_A],
        title: "Missing data_class",
        bodyText: "Should fail closed.",
        ctaPath: "/admissions/leads",
        targetType: "ADMISSION_LEAD",
        targetId: LEAD_2,
        dedupeKey: "pilot-missing-data-class",
      },
      { service: missingDataClassMock as never },
    );
    expect(res.skipped).toBe(true);
    expect(res.reason).toBe("PILOT_TEST_SCOPE_ONLY");
    expect(state.events).toHaveLength(0);
    expect(state.notifications).toHaveLength(0);
  });
});
