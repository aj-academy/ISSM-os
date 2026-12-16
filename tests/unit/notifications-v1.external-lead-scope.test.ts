import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";

const REAL_SCOPE_A = "90000000-0000-4000-8000-000000000001";
const REAL_SCOPE_A2 = "90000000-0000-4000-8000-000000000099";
const TEST_SCOPE_A = "90000000-0000-4000-8000-000000000002";
const TEST_SCOPE_B = "90000000-0000-4000-8000-000000000003";
const REAL_SCOPE_B = "90000000-0000-4000-8000-000000000004";

const REAL_ADMIN_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const REAL_ADMIN_2 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
const REAL_ADMIN_NON_MEMBER = "aaaaaaaa-aaaa-4aaa-8aaa-000000000003";
const REAL_ADMIN_INACTIVE = "aaaaaaaa-aaaa-4aaa-8aaa-000000000004";
const REAL_COUNSELLOR_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000005";
const REAL_VENDOR_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000006";
const TEST_ADMIN_A = "aaaaaaaa-aaaa-4aaa-8aaa-000000000007";
const TEST_ADMIN_B = "aaaaaaaa-aaaa-4aaa-8aaa-000000000008";
const UNKNOWN_ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-000000000009";
const INST_B_REAL_ADMIN = "aaaaaaaa-aaaa-4aaa-8aaa-000000000010";

const LEAD_EXT_WEBSITE = "33333333-3333-4333-8333-333333333301";
const LEAD_EXT_COLLEGEDUNIA = "33333333-3333-4333-8333-333333333302";
const LEAD_TEST_MANUAL = "33333333-3333-4333-8333-333333333303";
const LEAD_UNKNOWN_ORIGIN = "33333333-3333-4333-8333-333333333304";
const LEAD_ASSIGN_CHECK = "33333333-3333-4333-8333-333333333305";

type DbRow = Record<string, unknown>;

type ExternalLeadTestState = {
  users: DbRow[];
  dataScopes: DbRow[];
  memberships: DbRow[];
  staffMemberships: DbRow[];
  leads: DbRow[];
  events: DbRow[];
  notifications: DbRow[];
};

function createExternalLeadMockService(state: ExternalLeadTestState) {
  function queryRows(
    rowsInput: DbRow[],
    mode: "select" | "insert" | "upsert",
    payload?: DbRow | DbRow[],
    upsertOptions?: { onConflict?: string; ignoreDuplicates?: boolean },
  ) {
    const filters: Array<(r: DbRow) => boolean> = [];
    let limitCount: number | null = null;

    const api: Record<string, unknown> = {
      eq(col: string, val: unknown) {
        filters.push((r) => r[col] === val);
        return api;
      },
      in(col: string, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return api;
      },
      is(col: string, val: unknown) {
        filters.push((r) => (val === null ? r[col] == null : r[col] === val));
        return api;
      },
      not(col: string, op: string, val: unknown) {
        if (op === "is" && val === null) {
          filters.push((r) => r[col] !== null && r[col] !== undefined);
        }
        return api;
      },
      gte(col: string, val: unknown) {
        filters.push((r) => String(r[col] ?? "") >= String(val));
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
            return { maybeSingle: async () => ({ data: null, error: { code: "23505" } }) };
          }
          const created = { id: `evt-${state.events.length + 1}`, ...payload };
          state.events.push(created);
          return { maybeSingle: async () => ({ data: { id: created.id }, error: null }) };
        }
        if ((mode === "insert" || mode === "upsert") && Array.isArray(payload)) {
          return Promise.resolve().then(() => {
            const ignoreEventUserConflict = mode === "upsert" &&
              upsertOptions?.onConflict === "event_id,user_id" &&
              upsertOptions.ignoreDuplicates === true;
            if (mode === "upsert" && !ignoreEventUserConflict) {
              return {
                data: null,
                error: {
                  code: "42P10",
                  message: "there is no unique or exclusion constraint matching the ON CONFLICT specification",
                },
              };
            }
            const seen = new Set<string>();
            const seenEventUsers = new Set<string>();
            const pending: DbRow[] = [];
            for (const item of payload) {
              const eventUserKey = `${item.event_id}:${item.user_id}`;
              const eventUserExists = state.notifications.some(
                (n) => n.event_id === item.event_id && n.user_id === item.user_id,
              ) || seenEventUsers.has(eventUserKey);
              if (eventUserExists) {
                if (ignoreEventUserConflict) continue;
                return {
                  data: null,
                  error: {
                    code: "23505",
                    message: 'duplicate key value violates unique constraint "notifications_event_user_uidx"',
                  },
                };
              }
              seenEventUsers.add(eventUserKey);
              if (item.dedupe_key != null) {
                const key = `${item.institution_id}:${item.user_id}:${item.dedupe_key}`;
                const dup = state.notifications.some(
                  (n) =>
                    n.institution_id === item.institution_id &&
                    n.user_id === item.user_id &&
                    n.dedupe_key === item.dedupe_key,
                );
                if (dup || seen.has(key)) {
                  return {
                    data: null,
                    error: {
                      code: "23505",
                      message: 'duplicate key value violates unique constraint "notifications_inst_user_dedupe_uidx"',
                    },
                  };
                }
                seen.add(key);
              }
              pending.push(item);
            }
            const inserted = pending.map((item) => {
              const row: DbRow = {
                ...item,
                id: `notif-${state.notifications.length + 1}`,
                created_at: new Date().toISOString(),
              };
              state.notifications.push(row);
              return { id: String(row.id), user_id: String(row.user_id ?? ""), created_at: String(row.created_at) };
            });
            return { data: inserted, error: null };
          });
        }
        if (mode === "upsert") {
          return Promise.resolve({
            data: null,
            error: {
              code: "42P10",
              message: "there is no unique or exclusion constraint matching the ON CONFLICT specification",
            },
          });
        }
        return api;
      },
      then(resolve: (res: { data: DbRow[]; count?: number; error: null }) => unknown) {
        let matched = rowsInput.filter((r) => filters.every((fn) => fn(r)));
        if (limitCount !== null) matched = matched.slice(0, limitCount);
        return Promise.resolve({ data: matched, count: matched.length, error: null }).then(resolve);
      },
    };
    return api;
  }

  return {
    channel: () => ({ httpSend: async () => "ok" }),
    removeChannel: async () => "ok",
    from(table: string) {
      if (table === "users") return queryRows(state.users, "select");
      if (table === "data_scopes") return queryRows(state.dataScopes, "select");
      if (table === "data_scope_memberships") return queryRows(state.memberships, "select");
      if (table === "admissions_staff_memberships") return queryRows(state.staffMemberships, "select");
      if (table === "admission_leads") return queryRows(state.leads, "select");
      if (table === "user_module_roles" || table === "user_roles" || table === "notification_preferences" || table === "push_subscriptions") {
        return queryRows([], "select");
      }
      if (table === "notification_events") {
        return {
          select: () => queryRows(state.events, "select"),
          insert: (row: DbRow) => queryRows(state.events, "insert", row),
        };
      }
      if (table === "notifications") {
        return {
          select: () => queryRows(state.notifications, "select"),
          insert: (rows: DbRow[]) => queryRows(state.notifications, "insert", rows),
          upsert: (rows: DbRow[], opts?: { onConflict?: string; ignoreDuplicates?: boolean }) =>
            queryRows(state.notifications, "upsert", rows, opts),
        };
      }
      return queryRows([], "select");
    },
  };
}

function createBaseState(overrides: Partial<ExternalLeadTestState> = {}): ExternalLeadTestState {
  return {
    users: [
      { id: REAL_ADMIN_1, institution_id: INST_A, status: "ACTIVE", data_class: "REAL", full_name: "Real Admin 1" },
      { id: REAL_ADMIN_INACTIVE, institution_id: INST_A, status: "SUSPENDED", data_class: "REAL", full_name: "Inactive Admin" },
      { id: REAL_ADMIN_NON_MEMBER, institution_id: INST_A, status: "ACTIVE", data_class: "REAL", full_name: "Unscoped Admin" },
      { id: REAL_COUNSELLOR_1, institution_id: INST_A, status: "ACTIVE", data_class: "REAL", full_name: "Real Counsellor" },
      { id: REAL_VENDOR_1, institution_id: INST_A, status: "ACTIVE", data_class: "REAL", full_name: "Real Vendor" },
      { id: TEST_ADMIN_A, institution_id: INST_A, status: "ACTIVE", data_class: "TEST", full_name: "Test Admin A" },
      { id: TEST_ADMIN_B, institution_id: INST_A, status: "ACTIVE", data_class: "TEST", full_name: "Test Admin B" },
      { id: UNKNOWN_ADMIN, institution_id: INST_A, status: "ACTIVE", data_class: "UNKNOWN", full_name: "Unknown Admin" },
      { id: INST_B_REAL_ADMIN, institution_id: INST_B, status: "ACTIVE", data_class: "REAL", full_name: "Other Inst Admin" },
    ],
    dataScopes: [
      { id: REAL_SCOPE_A, institution_id: INST_A, kind: "REAL", owner_user_id: null },
      { id: TEST_SCOPE_A, institution_id: INST_A, kind: "TEST", owner_user_id: TEST_ADMIN_A },
      { id: TEST_SCOPE_B, institution_id: INST_A, kind: "TEST", owner_user_id: TEST_ADMIN_B },
      { id: REAL_SCOPE_B, institution_id: INST_B, kind: "REAL", owner_user_id: null },
    ],
    memberships: [
      { scope_id: REAL_SCOPE_A, user_id: REAL_ADMIN_1 },
      { scope_id: REAL_SCOPE_A, user_id: REAL_ADMIN_INACTIVE },
      { scope_id: REAL_SCOPE_A, user_id: REAL_COUNSELLOR_1 },
      { scope_id: REAL_SCOPE_A, user_id: REAL_VENDOR_1 },
      { scope_id: TEST_SCOPE_A, user_id: TEST_ADMIN_A },
      { scope_id: TEST_SCOPE_B, user_id: TEST_ADMIN_B },
      { scope_id: REAL_SCOPE_B, user_id: INST_B_REAL_ADMIN },
    ],
    staffMemberships: [
      { user_id: REAL_ADMIN_1, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
      { user_id: REAL_ADMIN_INACTIVE, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
      { user_id: REAL_ADMIN_NON_MEMBER, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
      { user_id: REAL_COUNSELLOR_1, institution_id: INST_A, role_code: "COUNSELLOR", status: "ACTIVE" },
      { user_id: REAL_VENDOR_1, institution_id: INST_A, role_code: "VENDOR_USER", status: "ACTIVE" },
      { user_id: TEST_ADMIN_A, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
      { user_id: TEST_ADMIN_B, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
      { user_id: UNKNOWN_ADMIN, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
      { user_id: INST_B_REAL_ADMIN, institution_id: INST_B, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
    ],
    leads: [
      {
        id: LEAD_EXT_WEBSITE,
        institution_id: INST_A,
        lead_number: "ISSM-LEAD-2026-880001",
        source: "WEBSITE",
        external_provider: "WEBSITE_API",
        external_form_or_campaign: "2313",
        created_by: null,
        created_at: "2026-12-04T06:00:00.000Z",
        first_name: "Ananya",
        last_name: "Rao",
        assigned_to_user_id: null,
        scope_id: null,
        deleted_at: null,
      },
      {
        id: LEAD_EXT_COLLEGEDUNIA,
        institution_id: INST_A,
        lead_number: "ISSM-LEAD-2026-880002",
        source: "COLLEGEDUNIA",
        external_provider: "COLLEGEDUNIA",
        external_form_or_campaign: "api",
        created_by: null,
        created_at: "2026-12-04T06:01:00.000Z",
        first_name: "Rohan",
        last_name: "Verma",
        assigned_to_user_id: null,
        scope_id: null,
        deleted_at: null,
      },
      {
        id: LEAD_TEST_MANUAL,
        institution_id: INST_A,
        lead_number: "ISSM-LEAD-2026-880003",
        source: "OTHER",
        external_provider: null,
        external_form_or_campaign: "STAFF_MANUAL",
        created_by: TEST_ADMIN_A,
        created_at: "2026-12-04T06:02:00.000Z",
        first_name: "Test",
        last_name: "Lead",
        assigned_to_user_id: null,
        scope_id: TEST_SCOPE_A,
        deleted_at: null,
      },
      {
        id: LEAD_UNKNOWN_ORIGIN,
        institution_id: INST_A,
        lead_number: "ISSM-LEAD-2026-880004",
        source: "OTHER",
        external_provider: null,
        external_form_or_campaign: null,
        created_by: null,
        created_at: "2026-12-04T06:03:00.000Z",
        first_name: "Unknown",
        last_name: "Origin",
        assigned_to_user_id: null,
        scope_id: null,
        deleted_at: null,
      },
      {
        id: LEAD_ASSIGN_CHECK,
        institution_id: INST_A,
        lead_number: "ISSM-LEAD-2026-880005",
        source: "WEBSITE",
        external_provider: "WEBSITE_API",
        external_form_or_campaign: "2313",
        created_by: null,
        created_at: "2026-12-04T06:04:00.000Z",
        first_name: "Assigned",
        last_name: "Lead",
        assigned_to_user_id: REAL_COUNSELLOR_1,
        scope_id: null,
        deleted_at: null,
      },
    ],
    events: [],
    notifications: [],
    ...overrides,
  };
}

function makeLeadCreatedEvent(leadId: string) {
  return {
    id: `dom-${leadId}`,
    institution_id: INST_A,
    scope_id: null,
    event_type: "LEAD_CREATED" as const,
    aggregate_type: "ADMISSION_LEAD" as const,
    aggregate_id: leadId,
    event_key: `LEAD_CREATED:${leadId}`,
    payload: { lead_id: leadId },
    status: "PENDING" as const,
    attempt_count: 1,
    last_attempt_at: null,
    next_attempt_at: null,
    claim_token: null,
    last_error_category: null,
    last_error_message: null,
    occurred_at: "2026-12-04T06:05:00.000Z",
  };
}

describe("External unscoped REAL lead recipient & scope resolution (P0)", () => {
  const origEnabled = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPilot = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
  const origPush = process.env.ISSM_WEB_PUSH_ENABLED;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = "false";
    process.env.ISSM_WEB_PUSH_ENABLED = "false";
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origEnabled;
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = origPilot;
    process.env.ISSM_WEB_PUSH_ENABLED = origPush;
    vi.restoreAllMocks();
  });

  it("delivers NEW_LEAD_RECEIVED for unscoped REAL WEBSITE lead ONLY to authorized REAL Admin (excludes TEST, UNKNOWN, inactive, non-member, vendor, cross-institution)", async () => {
    const state = createBaseState();
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_WEBSITE),
      { service: createExternalLeadMockService(state) as never },
    );

    expect(res?.skipped).toBe(false);
    expect(res?.scopeId).toBe(REAL_SCOPE_A);
    expect(res?.createdNotificationCount).toBe(1);
    expect(state.events).toHaveLength(1);
    expect(state.events[0]?.scope_id).toBe(REAL_SCOPE_A);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]?.user_id).toBe(REAL_ADMIN_1);
    expect(state.notifications[0]?.scope_id).toBe(REAL_SCOPE_A);
    expect(state.notifications[0]?.event_type).toBe("NEW_LEAD_RECEIVED");
    expect(state.notifications[0]?.title).toBe("New Lead Added");
    expect(String(state.notifications[0]?.body_text ?? "")).toContain("Added BY - Website / API");
    expect(String(state.notifications[0]?.body_text ?? "")).toContain("Source: Website / API");
  });

  it("delivers NEW_LEAD_RECEIVED for unscoped REAL COLLEGEDUNIA lead ONLY to authorized REAL Admin despite mixed REAL + TEST Admins", async () => {
    const state = createBaseState();
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_COLLEGEDUNIA),
      { service: createExternalLeadMockService(state) as never },
    );

    expect(res?.skipped).toBe(false);
    expect(res?.scopeId).toBe(REAL_SCOPE_A);
    expect(res?.createdNotificationCount).toBe(1);
    expect(state.notifications.map((n) => n.user_id)).toEqual([REAL_ADMIN_1]);
  });

  it("delivers external REAL lead notifications to multiple legitimate active REAL Admins without TEST/UNKNOWN fan-out", async () => {
    const state = createBaseState();
    state.users.push({
      id: REAL_ADMIN_2,
      institution_id: INST_A,
      status: "ACTIVE",
      data_class: "REAL",
      full_name: "Real Admin 2",
    });
    state.memberships.push({ scope_id: REAL_SCOPE_A, user_id: REAL_ADMIN_2 });
    state.staffMemberships.push({
      user_id: REAL_ADMIN_2,
      institution_id: INST_A,
      role_code: "ADMISSIONS_ADMIN",
      status: "ACTIVE",
    });

    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );
    const res = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_WEBSITE),
      { service: createExternalLeadMockService(state) as never },
    );

    expect(res?.createdNotificationCount).toBe(2);
    expect(state.notifications.map((n) => n.user_id).sort()).toEqual(
      [REAL_ADMIN_1, REAL_ADMIN_2].sort(),
    );
    expect(state.notifications.every((n) => n.scope_id === REAL_SCOPE_A)).toBe(true);
  });

  it("keeps external REAL WEBSITE/COLLEGEDUNIA leads blocked when ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY=true", async () => {
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = "true";
    const state = createBaseState();
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_WEBSITE),
      { service: createExternalLeadMockService(state) as never },
    );

    expect(res?.skipped).toBe(true);
    expect(res?.reason).toBe("PILOT_TEST_SCOPE_ONLY");
    expect(state.notifications).toHaveLength(0);
  });

  it("preserves isolated TEST manual lead routing inside the exact TEST scope only", async () => {
    const state = createBaseState();
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      {
        ...makeLeadCreatedEvent(LEAD_TEST_MANUAL),
        scope_id: TEST_SCOPE_A,
      },
      { service: createExternalLeadMockService(state) as never },
    );

    expect(res?.skipped).toBe(false);
    expect(res?.scopeId).toBe(TEST_SCOPE_A);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]?.user_id).toBe(TEST_ADMIN_A);
    expect(state.notifications[0]?.scope_id).toBe(TEST_SCOPE_A);
  });

  it("fails closed when an unscoped lead is UNKNOWN origin (does not guess REAL or pick an arbitrary recipient)", async () => {
    const state = createBaseState();
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const resWithUnknown = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_UNKNOWN_ORIGIN),
      { service: createExternalLeadMockService(state) as never },
    );

    expect(resWithUnknown?.skipped).toBe(true);
    expect(resWithUnknown?.reason).toBe("UNRESOLVED_SCOPE");

    const mixedOnlyState = createBaseState({
      staffMemberships: state.staffMemberships.filter((s) => s.user_id !== UNKNOWN_ADMIN),
    });
    const resMixedOnly = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_UNKNOWN_ORIGIN),
      { service: createExternalLeadMockService(mixedOnlyState) as never },
    );

    expect(resMixedOnly?.skipped).toBe(true);
    expect(resMixedOnly?.reason).toBe("AMBIGUOUS_SCOPE");
    expect(state.notifications).toHaveLength(0);
    expect(mixedOnlyState.notifications).toHaveLength(0);
  });

  it("excludes UNKNOWN-classified admins from external REAL leads and skips when no eligible REAL Admin exists", async () => {
    const state = createBaseState({
      staffMemberships: [
        { user_id: TEST_ADMIN_A, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
        { user_id: UNKNOWN_ADMIN, institution_id: INST_A, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
      ],
    });
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_COLLEGEDUNIA),
      { service: createExternalLeadMockService(state) as never },
    );

    expect(res).toBeNull();
    expect(state.notifications).toHaveLength(0);
  });

  it("fails closed with AMBIGUOUS_SCOPE when an institution has more than one REAL scope", async () => {
    const state = createBaseState();
    state.dataScopes.push({
      id: REAL_SCOPE_A2,
      institution_id: INST_A,
      kind: "REAL",
      owner_user_id: null,
    });
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_WEBSITE),
      { service: createExternalLeadMockService(state) as never },
    );

    expect(res?.skipped).toBe(true);
    expect(res?.reason).toBe("AMBIGUOUS_SCOPE");
    expect(state.notifications).toHaveLength(0);
  });

  it("prevents duplicate NEW_LEAD_RECEIVED notifications on event replay", async () => {
    const state = createBaseState();
    const mock = createExternalLeadMockService(state);
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const first = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_COLLEGEDUNIA),
      { service: mock as never },
    );
    const replay = await dispatchNotificationsForAdmissionDomainEvent(
      makeLeadCreatedEvent(LEAD_EXT_COLLEGEDUNIA),
      { service: mock as never },
    );

    expect(first?.createdNotificationCount).toBe(1);
    expect(replay?.createdNotificationCount).toBe(0);
    expect(state.notifications).toHaveLength(1);
  });

  it("resolves REAL scope cleanly for external duplicate lead admin alerts while preserving isolation", async () => {
    const state = createBaseState();
    const mock = createExternalLeadMockService(state);
    vi.doMock("@/server/db/service-role-client", () => ({
      createServiceRoleClient: () => mock,
    }));

    const { notifyDuplicateLeadDetected } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    const res = await notifyDuplicateLeadDetected({
      institutionId: INST_A,
      existingLeadId: LEAD_EXT_WEBSITE,
      duplicateSubmissionId: "sub-1",
      matchReason: "EXACT_MOBILE",
      sourceCode: "COLLEGEDUNIA",
      vendorLabel: "COLLEGEDUNIA",
      duplicateType: "INTEGRATION",
      origin: "EXTERNAL",
    });

    expect(res.notified).toBe(true);
    expect(state.notifications).toHaveLength(1);
    expect(state.notifications[0]?.user_id).toBe(REAL_ADMIN_1);
    expect(state.notifications[0]?.scope_id).toBe(REAL_SCOPE_A);
    expect(state.notifications[0]?.event_type).toBe("DUPLICATE_LEAD_DETECTED");
  });

  it("preserves existing LEAD_ASSIGNED and LEAD_REASSIGNED role routing on unscoped REAL leads", async () => {
    const state = createBaseState();
    const mock = createExternalLeadMockService(state);
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const assignRes = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "dom-assign-ext",
        institution_id: INST_A,
        scope_id: null,
        event_type: "LEAD_ASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_ASSIGN_CHECK,
        event_key: `LEAD_ASSIGNED:${LEAD_ASSIGN_CHECK}:${REAL_COUNSELLOR_1}`,
        payload: {
          lead_id: LEAD_ASSIGN_CHECK,
          new_owner_user_id: REAL_COUNSELLOR_1,
          previous_owner_user_id: null,
        },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-04T06:06:00.000Z",
      },
      { service: mock as never },
    );

    expect(assignRes?.createdNotificationCount).toBe(1);
    expect(assignRes?.scopeId).toBe(REAL_SCOPE_A);
    expect(state.notifications[0]?.user_id).toBe(REAL_COUNSELLOR_1);
    expect(state.notifications[0]?.event_type).toBe("LEAD_ASSIGNED");

    // Reassign from Counsellor -> Real Admin
    const lead = state.leads.find((l) => l.id === LEAD_ASSIGN_CHECK)!;
    lead.assigned_to_user_id = REAL_ADMIN_1;
    const reassignRes = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "dom-reassign-ext",
        institution_id: INST_A,
        scope_id: null,
        event_type: "LEAD_REASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_ASSIGN_CHECK,
        event_key: `LEAD_REASSIGNED:${LEAD_ASSIGN_CHECK}:${REAL_ADMIN_1}`,
        payload: {
          lead_id: LEAD_ASSIGN_CHECK,
          new_owner_user_id: REAL_ADMIN_1,
          previous_owner_user_id: REAL_COUNSELLOR_1,
          performed_by: TEST_ADMIN_A,
        },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-04T06:07:00.000Z",
      },
      { service: mock as never },
    );

    expect(reassignRes?.createdNotificationCount).toBe(2);
    const createdTypes = state.notifications.slice(1).map((n) => ({
      user: n.user_id,
      type: n.event_type,
      scope: n.scope_id,
    }));
    expect(createdTypes).toEqual(
      expect.arrayContaining([
        { user: REAL_ADMIN_1, type: "LEAD_REASSIGNED", scope: REAL_SCOPE_A },
        { user: REAL_COUNSELLOR_1, type: "LEAD_UNASSIGNED", scope: REAL_SCOPE_A },
      ]),
    );
  });
});
