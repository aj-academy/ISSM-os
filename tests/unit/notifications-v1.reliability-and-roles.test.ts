import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const INST_A = "11111111-1111-4111-8111-111111111111";
const SCOPE_REAL = "90000000-0000-4000-8000-000000000001";
const ADMIN_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
const ADMIN_2 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000002";
const MANAGER_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000003";
const COUNSELLOR_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000004";
const REVIEWER_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000005";
const VENDOR_1 = "aaaaaaaa-aaaa-4aaa-8aaa-000000000006";
const LEAD_1 = "33333333-3333-4333-8333-333333333331";
const BATCH_1 = "44444444-4444-4444-8444-444444444441";

function createRoleMatrixService(options: {
  leadOwner?: string | null;
  createdBy?: string | null;
  createdAt?: string;
  externalProvider?: string | null;
  staffMemberships?: Array<{ user_id: string; role_code: string; status: string }>;
  moduleRoles?: Array<{ user_id: string; module_code: string; role_code: string; status: string }>;
  domainEvents?: Array<Record<string, unknown>>;
  pushDeliveries?: Array<{ id: string; status: string; updated_at?: string }>;
  preferences?: Array<{ user_id: string; category: string; in_app_enabled: boolean; push_enabled: boolean; non_critical_enabled: boolean }>;
  recentAssignCount?: number;
} = {}) {
  const insertedEvents: Array<Record<string, unknown>> = [];
  const insertedNotifications: Array<Record<string, unknown>> = [];
  const domainEventSinceFilters: string[] = [];
  const seenNotifDedupe = new Set<string>();
  const staffMemberships = options.staffMemberships ?? [
    { user_id: ADMIN_1, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
    { user_id: ADMIN_2, role_code: "ADMISSIONS_ADMIN", status: "ACTIVE" },
    { user_id: MANAGER_1, role_code: "ADMISSIONS_MANAGER", status: "ACTIVE" },
    { user_id: COUNSELLOR_1, role_code: "COUNSELLOR", status: "ACTIVE" },
    { user_id: REVIEWER_1, role_code: "APPLICATION_REVIEWER", status: "ACTIVE" },
    { user_id: VENDOR_1, role_code: "VENDOR_USER", status: "ACTIVE" },
  ];
  const allUserIds = new Set([
    ...staffMemberships.map((s) => s.user_id),
    ...(options.moduleRoles ?? []).map((m) => m.user_id),
  ]);

  function chainable(resolveFn: () => unknown) {
    const api: Record<string, unknown> = {
      eq: () => api,
      in: () => api,
      gte: () => api,
      lt: () => api,
      is: () => api,
      not: () => api,
      order: () => api,
      limit: () => api,
      maybeSingle: async () => resolveFn(),
      single: async () => resolveFn(),
      then: (onFulfilled: (v: unknown) => unknown) => Promise.resolve(resolveFn()).then(onFulfilled),
    };
    return api;
  }

  const service = {
    insertedEvents,
    insertedNotifications,
    domainEventSinceFilters,
    channel: () => ({ httpSend: async () => "ok" }),
    removeChannel: async () => "ok",
    from(table: string) {
      if (table === "admission_leads") {
        return {
          select: () =>
            chainable(() => ({
              data: {
                id: LEAD_1,
                lead_number: "ISSM-LEAD-2026-990001",
                source: "OTHER",
                external_provider: options.externalProvider ?? null,
                external_form_or_campaign: "STAFF_MANUAL",
                created_by: options.createdBy ?? ADMIN_1,
                created_at: options.createdAt ?? "2026-12-03T10:00:00.000Z",
                first_name: "Priya",
                last_name: "Nair",
                assigned_to_user_id: options.leadOwner !== undefined ? options.leadOwner : COUNSELLOR_1,
                scope_id: SCOPE_REAL,
                deleted_at: null,
              },
              error: null,
            })),
        };
      }
      if (table === "users") {
        return {
          select: () => ({
            eq: (_c1: string, idOrInst: string) => ({
              maybeSingle: async () => ({
                data: allUserIds.has(idOrInst)
                  ? { id: idOrInst, status: "ACTIVE", institution_id: INST_A }
                  : null,
                error: null,
              }),
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: ADMIN_1, data_class: "REAL", status: "ACTIVE" },
                  error: null,
                }),
                in: async (_c3: string, ids: string[]) => ({
                  data: ids
                    .filter((id) => allUserIds.has(id))
                    .map((id) => ({ id, data_class: "REAL" })),
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "admissions_staff_memberships") {
        const filters: Record<string, unknown> = {};
        const api: Record<string, unknown> = {
          select: () => api,
          eq(col: string, val: unknown) {
            filters[col] = val;
            return api;
          },
          in(_col: string, vals: unknown[]) {
            const matched = staffMemberships.filter(
              (m) =>
                m.status === (filters.status ?? m.status) &&
                (Array.isArray(vals) ? vals.includes(m.role_code || "") || vals.includes(m.user_id) : true),
            );
            return Promise.resolve({ data: matched, error: null });
          },
          maybeSingle: async () => {
            const matched = staffMemberships.find(
              (m) => m.user_id === filters.user_id && m.status === (filters.status ?? "ACTIVE"),
            );
            return { data: matched ?? null, error: null };
          },
        };
        return api;
      }
      if (table === "user_module_roles") {
        const filters: Record<string, unknown> = {};
        const api: Record<string, unknown> = {
          select: () => api,
          eq(col: string, val: unknown) {
            filters[col] = val;
            return api;
          },
          in: async () => ({
            data: (options.moduleRoles ?? []).filter((m) => m.status === "ACTIVE"),
            error: null,
          }),
          maybeSingle: async () => {
            const matched = (options.moduleRoles ?? []).find(
              (m) => m.user_id === filters.user_id && m.status === "ACTIVE",
            );
            return { data: matched ?? null, error: null };
          },
        };
        return api;
      }
      if (table === "user_roles") {
        return { select: () => chainable(() => ({ data: [], error: null })) };
      }
      if (table === "data_scopes") {
        return {
          select: () => ({
            eq: () => ({
              limit: async () => ({ data: [{ id: SCOPE_REAL }], error: null }),
              eq: () => ({
                maybeSingle: async () => ({ data: { id: SCOPE_REAL, kind: "REAL" }, error: null }),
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
                data: ids.map((user_id) => ({ user_id })),
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "notification_preferences") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: async () => ({ data: options.preferences ?? [], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === "notification_events") {
        return {
          select: () =>
            chainable(() => ({
              data: null,
              error: null,
            })),
          insert: (payload: Record<string, unknown>) => ({
            select: () => ({
              maybeSingle: async () => {
                const evt = { id: `evt-${insertedEvents.length + 1}`, ...payload };
                insertedEvents.push(evt);
                return { data: { id: evt.id }, error: null };
              },
            }),
          }),
        };
      }
      if (table === "notifications") {
        let isHeadCount = false;
        const api: Record<string, unknown> = {
          select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
            isHeadCount = Boolean(opts?.head);
            return chainable(() =>
              isHeadCount ? { count: options.recentAssignCount ?? 0, error: null } : { data: [], error: null },
            );
          },
          upsert: (
            rows: Array<Record<string, unknown>>,
            opts?: { onConflict?: string; ignoreDuplicates?: boolean },
          ) => ({
            select: async () => {
              if (opts?.onConflict !== "event_id,user_id" || opts.ignoreDuplicates !== true) {
                return {
                  data: null,
                  error: {
                    code: "42P10",
                    message: "there is no unique or exclusion constraint matching the ON CONFLICT specification",
                  },
                };
              }
              const batchEventUsers = new Set<string>();
              const batchDedupeKeys = new Set<string>();
              const pending: Array<Record<string, unknown>> = [];
              for (const row of rows) {
                const eventUserKey = `${row.event_id}:${row.user_id}`;
                if (insertedNotifications.some((n) => n.event_id === row.event_id && n.user_id === row.user_id) ||
                    batchEventUsers.has(eventUserKey)) continue;
                batchEventUsers.add(eventUserKey);
                const key = `${row.institution_id}:${row.user_id}:${row.dedupe_key}`;
                if (row.dedupe_key != null && (seenNotifDedupe.has(key) || batchDedupeKeys.has(key))) {
                  return {
                    data: null,
                    error: {
                      code: "23505",
                      message: 'duplicate key value violates unique constraint "notifications_inst_user_dedupe_uidx"',
                    },
                  };
                }
                if (row.dedupe_key != null) batchDedupeKeys.add(key);
                pending.push(row);
              }
              const fresh = pending.map((row) => {
                if (row.dedupe_key != null) {
                  seenNotifDedupe.add(`${row.institution_id}:${row.user_id}:${row.dedupe_key}`);
                }
                insertedNotifications.push(row);
                return {
                  id: `notif-${insertedNotifications.length}`,
                  user_id: String(row.user_id),
                  created_at: new Date().toISOString(),
                };
              });
              return { data: fresh, error: null };
            },
          }),
        };
        return api;
      }
      if (table === "push_subscriptions") {
        return { select: () => chainable(() => ({ data: [], error: null })) };
      }
      if (table === "push_deliveries") {
        return {
          select: () =>
            chainable(() => ({
              data: null,
              count: (options.pushDeliveries ?? []).length,
              error: null,
            })),
        };
      }
      if (table === "admission_domain_events") {
        let sinceIso: string | null = null;
        let asc = true;
        let maxRows = 100;
        const resolveRows = () => {
          const filtered = (options.domainEvents ?? []).filter((row) => {
            if (!sinceIso || typeof row.occurred_at !== "string") return true;
            return Date.parse(row.occurred_at) >= Date.parse(sinceIso);
          });
          return [...filtered]
            .sort((a, b) => {
              const ta = Date.parse(String(a.occurred_at ?? "")) || 0;
              const tb = Date.parse(String(b.occurred_at ?? "")) || 0;
              return asc ? ta - tb : tb - ta;
            })
            .slice(0, maxRows);
        };
        return {
          select: (_c?: string, opts?: { count?: string; head?: boolean }) => {
            const api: Record<string, unknown> = {
              eq: () => api,
              gte: (col: string, val: string) => {
                if (col === "occurred_at") {
                  sinceIso = val;
                  domainEventSinceFilters.push(val);
                }
                return api;
              },
              order: (_col: string, o?: { ascending?: boolean }) => {
                asc = o?.ascending !== false;
                return api;
              },
              limit: (n: number) => {
                maxRows = n;
                return api;
              },
              maybeSingle: async () => ({
                data: resolveRows()[0] ?? null,
                error: null,
              }),
              then: (onFulfilled: (v: unknown) => unknown) =>
                Promise.resolve(
                  opts?.head
                    ? { count: resolveRows().length, error: null }
                    : { data: resolveRows(), error: null },
                ).then(onFulfilled),
            };
            return api;
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  return service;
}

describe("Centralized Notification Template Registry & Desktop/Mobile Push Copy", () => {
  it("provides exact ISSM College OS templates, priorities, paths, and zero-PII push payloads", async () => {
    const {
      ISSM_NOTIFICATION_APP_NAME,
      NOTIFICATION_TEMPLATE_REGISTRY,
      buildWebPushTemplatePayload,
      dbEventKeyForNotificationEventType,
    } = await import("@/lib/notifications/v1-config");

    expect(ISSM_NOTIFICATION_APP_NAME).toBe("ISSM College OS");
    expect(NOTIFICATION_TEMPLATE_REGISTRY.NEW_LEAD_RECEIVED).toMatchObject({
      title: "New Lead Added",
      body: "A new admissions lead has been received. Open ISSM to review it.",
      priority: "NORMAL",
    });
    expect(NOTIFICATION_TEMPLATE_REGISTRY.LEAD_ASSIGNED).toMatchObject({
      title: "New Lead Assigned",
      body: "A new admissions lead has been assigned to you. Open ISSM to view the details.",
      priority: "HIGH",
    });
    expect(NOTIFICATION_TEMPLATE_REGISTRY.LEAD_REASSIGNED).toMatchObject({
      title: "Lead Reassigned to You",
      body: "A lead has been reassigned to you. Open ISSM to review it.",
      priority: "HIGH",
    });
    expect(NOTIFICATION_TEMPLATE_REGISTRY.LEAD_UNASSIGNED).toMatchObject({
      title: "Lead Assignment Updated",
      body: "A lead is no longer assigned to you. Open ISSM for details.",
      priority: "NORMAL",
      dbEventKey: "LEAD_REASSIGNED",
    });
    expect(NOTIFICATION_TEMPLATE_REGISTRY.FOLLOWUP_DUE).toMatchObject({
      title: "Follow-Up Due",
      body: "You have an admissions follow-up due. Open ISSM to take action.",
      priority: "NORMAL",
    });
    expect(NOTIFICATION_TEMPLATE_REGISTRY.FOLLOWUP_OVERDUE).toMatchObject({
      title: "Follow-Up Overdue",
      body: "An admissions follow-up is overdue. Open ISSM to review it.",
      priority: "HIGH",
    });
    expect(dbEventKeyForNotificationEventType("LEAD_UNASSIGNED")).toBe("LEAD_REASSIGNED");

    const push = buildWebPushTemplatePayload("LEAD_ASSIGNED", "abc-123");
    expect(push).toEqual({
      appName: "ISSM College OS",
      title: "New Lead Assigned",
      body: "A new admissions lead has been assigned to you. Open ISSM to view the details.",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "issm-notif-abc-123",
      url: "/api/notifications/abc-123/open",
    });
    expect(push.body).not.toMatch(/priya|nair|@|\d{8,}/i);
  });

  it("uses ISSM College OS fallback branding in public/sw.js and suppresses duplicate banners when focused", async () => {
    const showNotification = vi.fn(async () => {});
    const listeners = new Map<string, (e: object) => void>();
    const sandbox = {
      self: {
        location: { origin: "https://issm-os.vercel.app", href: "https://issm-os.vercel.app/sw.js" },
        addEventListener: (t: string, fn: (e: object) => void) => listeners.set(t, fn),
        registration: { showNotification },
        clients: {
          matchAll: async () => [{ focused: false, visibilityState: "hidden" }],
          openWindow: async () => {},
        },
      },
      caches: { open: async () => ({}), keys: async () => [], delete: async () => false },
      fetch: async () => new Response("", { status: 200 }),
      Request,
      Response,
      URL,
      Headers,
    };
    vm.createContext(sandbox);
    vm.runInContext(readFileSync(path.join(process.cwd(), "public/sw.js"), "utf8"), sandbox);

    let p: Promise<unknown> | undefined;
    listeners.get("push")?.({
      data: { json: () => ({}) },
      waitUntil: (promise: Promise<unknown>) => {
        p = promise;
      },
    });
    await p;
    expect(showNotification).toHaveBeenCalledWith(
      "ISSM College OS",
      expect.objectContaining({
        body: "You have a new update in ISSM College OS.",
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        renotify: false,
      }),
    );
  });
});

describe("Role-Based Lead Assignment, Reassignment, Bulk Coalescing & Backlog Cutover", () => {
  const origMaster = process.env.ISSM_NOTIFICATIONS_ENABLED;
  const origPilot = process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY;
  const origPush = process.env.ISSM_WEB_PUSH_ENABLED;
  const origCutover = process.env.ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT;

  beforeEach(() => {
    vi.resetModules();
    process.env.ISSM_NOTIFICATIONS_ENABLED = "true";
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = "false";
    process.env.ISSM_WEB_PUSH_ENABLED = "false";
    delete process.env.ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT;
  });

  afterEach(() => {
    process.env.ISSM_NOTIFICATIONS_ENABLED = origMaster;
    process.env.ISSM_NOTIFICATIONS_PILOT_TEST_SCOPE_ONLY = origPilot;
    process.env.ISSM_WEB_PUSH_ENABLED = origPush;
    if (origCutover === undefined) delete process.env.ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT;
    else process.env.ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT = origCutover;
    vi.restoreAllMocks();
  });

  it.each([
    ["Counsellor", COUNSELLOR_1],
    ["Application Reviewer / Admissions Officer role", REVIEWER_1],
    ["Admissions Manager", MANAGER_1],
    ["Another Admissions Admin", ADMIN_2],
  ])("delivers LEAD_ASSIGNED when Admin assigns lead to %s", async (_label, assigneeId) => {
    const service = createRoleMatrixService({
      leadOwner: assigneeId,
      createdBy: ADMIN_1,
      createdAt: "2026-12-03T10:00:00.000Z",
    });
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "evt-assign-1",
        institution_id: INST_A,
        scope_id: SCOPE_REAL,
        event_type: "LEAD_ASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_1,
        event_key: `LEAD_ASSIGNED:${LEAD_1}:${assigneeId}:1`,
        payload: { lead_id: LEAD_1, new_owner_user_id: assigneeId, previous_owner_user_id: null },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-03T10:01:00.000Z",
      },
      { service: service as never },
    );

    expect(res?.createdNotificationCount).toBe(1);
    expect(service.insertedNotifications[0]).toMatchObject({
      user_id: assigneeId,
      event_type: "LEAD_ASSIGNED",
      title: "New Lead Assigned",
    });
  });

  it("blocks reserved non-CRM VENDOR_USER from receiving LEAD_ASSIGNED alerts", async () => {
    const service = createRoleMatrixService({ leadOwner: VENDOR_1, createdBy: ADMIN_1 });
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );
    const res = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "evt-vendor-block",
        institution_id: INST_A,
        scope_id: SCOPE_REAL,
        event_type: "LEAD_ASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_1,
        event_key: `LEAD_ASSIGNED:${LEAD_1}:${VENDOR_1}:1`,
        payload: { lead_id: LEAD_1, new_owner_user_id: VENDOR_1, previous_owner_user_id: null },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-03T10:05:00.000Z",
      },
      { service: service as never },
    );
    expect(res).toBeNull();
    expect(service.insertedNotifications).toHaveLength(0);
  });

  it("notifies new assignee (LEAD_REASSIGNED) and previous assignee (LEAD_UNASSIGNED) without schema conflict", async () => {
    const service = createRoleMatrixService({ leadOwner: MANAGER_1, createdBy: ADMIN_1 });
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const res = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "evt-reassign-1",
        institution_id: INST_A,
        scope_id: SCOPE_REAL,
        event_type: "LEAD_REASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_1,
        event_key: `LEAD_REASSIGNED:${LEAD_1}:${MANAGER_1}:2`,
        payload: {
          lead_id: LEAD_1,
          new_owner_user_id: MANAGER_1,
          previous_owner_user_id: COUNSELLOR_1,
          performed_by: ADMIN_1,
        },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-03T10:10:00.000Z",
      },
      { service: service as never },
    );

    expect(res?.createdNotificationCount).toBe(2);
    expect(service.insertedEvents.map((e) => e.event_key)).toEqual([
      "LEAD_REASSIGNED",
      "LEAD_REASSIGNED",
    ]);
    const assigned = service.insertedNotifications.find((n) => n.user_id === MANAGER_1);
    const removed = service.insertedNotifications.find((n) => n.user_id === COUNSELLOR_1);
    expect(assigned).toMatchObject({
      event_type: "LEAD_REASSIGNED",
      title: "Lead Reassigned to You",
      cta_path: `/admissions/leads/${LEAD_1}`,
    });
    expect(removed).toMatchObject({
      event_type: "LEAD_UNASSIGNED",
      title: "Lead Assignment Updated",
      cta_path: "/admissions/leads",
      target_id: null,
    });
  });

  it("suppresses historical pre-cutover events and MANUAL_IMPORT backlog while allowing post-cutover events", async () => {
    process.env.ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT = "2026-12-03T16:00:00.000Z";
    const service = createRoleMatrixService({ leadOwner: COUNSELLOR_1, createdBy: ADMIN_1 });
    const { dispatchNotificationsForAdmissionDomainEvent } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const oldEvent = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "evt-old-1",
        institution_id: INST_A,
        scope_id: SCOPE_REAL,
        event_type: "LEAD_ASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_1,
        event_key: `LEAD_ASSIGNED:${LEAD_1}:old`,
        payload: { lead_id: LEAD_1, new_owner_user_id: COUNSELLOR_1, previous_owner_user_id: null },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-03T15:03:56.000Z",
      },
      { service: service as never },
    );
    expect(oldEvent?.skipped).toBe(true);
    expect(oldEvent?.reason).toBe("BEFORE_NOTIFICATION_CUTOVER");

    const importLeadAssigned = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "evt-import-1",
        institution_id: INST_A,
        scope_id: SCOPE_REAL,
        event_type: "LEAD_ASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_1,
        event_key: `LEAD_ASSIGNED:${LEAD_1}:imp`,
        payload: {
          lead_id: LEAD_1,
          new_owner_user_id: COUNSELLOR_1,
          external_provider: "MANUAL_IMPORT",
        },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-03T16:05:00.000Z",
      },
      { service: service as never },
    );
    expect(importLeadAssigned).toBeNull();
    expect(service.insertedNotifications).toHaveLength(0);

    const freshEvent = await dispatchNotificationsForAdmissionDomainEvent(
      {
        id: "evt-fresh-1",
        institution_id: INST_A,
        scope_id: SCOPE_REAL,
        event_type: "LEAD_ASSIGNED",
        aggregate_type: "ADMISSION_LEAD",
        aggregate_id: LEAD_1,
        event_key: `LEAD_ASSIGNED:${LEAD_1}:fresh`,
        payload: { lead_id: LEAD_1, new_owner_user_id: COUNSELLOR_1, previous_owner_user_id: null },
        status: "PENDING",
        attempt_count: 1,
        last_attempt_at: null,
        next_attempt_at: null,
        claim_token: null,
        last_error_category: null,
        last_error_message: null,
        occurred_at: "2026-12-03T16:01:00.000Z",
      },
      { service: service as never },
    );
    expect(freshEvent?.createdNotificationCount).toBe(1);
  });

  it("coalesces bulk assignment and reassignment summaries (1 alert per user, zero per-row storm)", async () => {
    const service = createRoleMatrixService();
    const { notifyBulkLeadAssignmentSummary } = await import(
      "@/server/services/notifications/lead-operational-notifications"
    );
    const res = await notifyBulkLeadAssignmentSummary({
      institutionId: INST_A,
      operationBatchId: BATCH_1,
      actorUserId: ADMIN_1,
      scopeId: SCOPE_REAL,
      assignedCountsByUser: { [COUNSELLOR_1]: 25 },
      reassignedCountsByUser: { [MANAGER_1]: 12 },
      removedCountsByUser: { [ADMIN_2]: 12, [ADMIN_1]: 5 },
      service: service as never,
    });

    expect(res.sent).toBe(3);
    expect(service.insertedNotifications).toHaveLength(3);
    expect(service.insertedNotifications.find((n) => n.user_id === COUNSELLOR_1)?.body_text).toContain(
      "25 new admissions leads",
    );
    expect(service.insertedNotifications.find((n) => n.user_id === MANAGER_1)?.body_text).toContain(
      "12 admissions leads",
    );
    expect(service.insertedNotifications.find((n) => n.user_id === ADMIN_2)?.title).toBe(
      "Lead Assignment Updated",
    );
    expect(service.insertedNotifications.some((n) => n.user_id === ADMIN_1)).toBe(false);
  });

  it("isolates errors in scheduleDurableNotificationFlush and exposes queue health metrics", async () => {
    const service = createRoleMatrixService({
      domainEvents: [{ occurred_at: "2026-12-03T08:00:00.000Z" }],
      pushDeliveries: [{ id: "pd-1", status: "FAILED" }],
    });
    const { getNotificationPipelineHealth, scheduleDurableNotificationFlush } = await import(
      "@/server/services/notifications/admissions-events"
    );

    await expect(
      scheduleDurableNotificationFlush(async () => {
        throw new Error("Transient DB hiccup");
      }),
    ).resolves.toBeUndefined();

    const health = await getNotificationPipelineHealth({
      service: service as never,
      now: new Date("2026-12-03T10:00:00.000Z"),
    });
    expect(health.healthy).toBe(false);
    expect(health.pendingDomainEvents).toBe(1);
    expect(health.failedPushDeliveries).toBe(1);
    expect(health.alerts.some((a) => a.startsWith("STALE_PENDING_DOMAIN_EVENT"))).toBe(true);
    expect(health.alerts).toContain("FAILED_PUSH_DELIVERIES:1");
  });

  it("processes recent PENDING non-import events newest-first despite historical MANUAL_IMPORT backlog", async () => {
    const service = createRoleMatrixService({
      leadOwner: COUNSELLOR_1,
      createdBy: ADMIN_1,
      createdAt: "2026-12-03T16:00:00.000Z",
      domainEvents: [
        {
          id: "evt-recent-import",
          institution_id: INST_A,
          scope_id: SCOPE_REAL,
          event_type: "LEAD_ASSIGNED",
          aggregate_type: "ADMISSION_LEAD",
          aggregate_id: LEAD_1,
          event_key: `LEAD_ASSIGNED:${LEAD_1}:import-recent`,
          payload: {
            lead_id: LEAD_1,
            new_owner_user_id: COUNSELLOR_1,
            source: "MANUAL_IMPORT",
          },
          status: "PENDING",
          attempt_count: 1,
          last_attempt_at: null,
          next_attempt_at: null,
          claim_token: null,
          last_error_category: null,
          last_error_message: null,
          occurred_at: "2026-12-03T16:10:00.000Z",
        },
        {
          id: "evt-recent-real",
          institution_id: INST_A,
          scope_id: SCOPE_REAL,
          event_type: "LEAD_ASSIGNED",
          aggregate_type: "ADMISSION_LEAD",
          aggregate_id: LEAD_1,
          event_key: `LEAD_ASSIGNED:${LEAD_1}:real-recent`,
          payload: {
            lead_id: LEAD_1,
            new_owner_user_id: COUNSELLOR_1,
            previous_owner_user_id: null,
          },
          status: "PENDING",
          attempt_count: 1,
          last_attempt_at: null,
          next_attempt_at: null,
          claim_token: null,
          last_error_category: null,
          last_error_message: null,
          occurred_at: "2026-12-03T16:15:00.000Z",
        },
        {
          id: "evt-old-backlog",
          institution_id: INST_A,
          scope_id: SCOPE_REAL,
          event_type: "LEAD_ASSIGNED",
          aggregate_type: "ADMISSION_LEAD",
          aggregate_id: LEAD_1,
          event_key: `LEAD_ASSIGNED:${LEAD_1}:old-backlog`,
          payload: {
            lead_id: LEAD_1,
            new_owner_user_id: COUNSELLOR_1,
            previous_owner_user_id: null,
          },
          status: "PENDING",
          attempt_count: 1,
          last_attempt_at: null,
          next_attempt_at: null,
          claim_token: null,
          last_error_category: null,
          last_error_message: null,
          occurred_at: "2026-12-03T14:30:00.000Z",
        },
      ],
    });
    const { processRecentNotificationEvents } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const summary = await processRecentNotificationEvents({
      limit: 25,
      lookbackMinutes: 60,
      service: service as never,
      now: new Date("2026-12-03T16:20:00.000Z"),
    });

    expect(summary).toEqual({
      scanned: 2,
      dispatched: 1,
      skippedManualImport: 1,
      errors: 0,
    });
    expect(service.insertedNotifications).toHaveLength(1);
    expect(service.insertedNotifications[0]?.user_id).toBe(COUNSELLOR_1);
  });

  it("clamps processRecentNotificationEvents lookback window to ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT", async () => {
    process.env.ISSM_NOTIFICATIONS_EVENT_CUTOVER_AT = "2026-12-03T16:12:00.000Z";
    const service = createRoleMatrixService({
      leadOwner: COUNSELLOR_1,
      createdBy: ADMIN_1,
      domainEvents: [
        {
          id: "evt-before-cutover",
          institution_id: INST_A,
          scope_id: SCOPE_REAL,
          event_type: "LEAD_ASSIGNED",
          aggregate_type: "ADMISSION_LEAD",
          aggregate_id: LEAD_1,
          event_key: `LEAD_ASSIGNED:${LEAD_1}:before-cutover`,
          payload: { lead_id: LEAD_1, new_owner_user_id: COUNSELLOR_1, previous_owner_user_id: null },
          status: "PENDING",
          attempt_count: 1,
          last_attempt_at: null,
          next_attempt_at: null,
          claim_token: null,
          last_error_category: null,
          last_error_message: null,
          occurred_at: "2026-12-03T16:05:00.000Z",
        },
        {
          id: "evt-after-cutover",
          institution_id: INST_A,
          scope_id: SCOPE_REAL,
          event_type: "LEAD_ASSIGNED",
          aggregate_type: "ADMISSION_LEAD",
          aggregate_id: LEAD_1,
          event_key: `LEAD_ASSIGNED:${LEAD_1}:after-cutover`,
          payload: { lead_id: LEAD_1, new_owner_user_id: COUNSELLOR_1, previous_owner_user_id: null },
          status: "PENDING",
          attempt_count: 1,
          last_attempt_at: null,
          next_attempt_at: null,
          claim_token: null,
          last_error_category: null,
          last_error_message: null,
          occurred_at: "2026-12-03T16:14:00.000Z",
        },
      ],
    });
    const { processRecentNotificationEvents } = await import(
      "@/server/services/notifications/admissions-events"
    );

    const summary = await processRecentNotificationEvents({
      limit: 25,
      lookbackMinutes: 60,
      service: service as never,
      now: new Date("2026-12-03T16:20:00.000Z"),
    });

    expect(service.domainEventSinceFilters).toContain("2026-12-03T16:12:00.000Z");
    expect(summary).toEqual({
      scanned: 1,
      dispatched: 1,
      skippedManualImport: 0,
      errors: 0,
    });
  });
});
