import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase, memoryId, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST_A = "aaaaaaaa-0000-4000-8000-000000000001";
const INST_B = "bbbbbbbb-0000-4000-8000-000000000002";
const NOW = new Date("2026-10-01T00:00:00.000Z");
const IN_2_DAYS = "2026-10-03T00:00:00.000Z";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
}));
vi.mock("@/server/db/service-role-client", () => ({ createServiceRoleClient: () => h.client }));

function seed(): MemoryDb {
  const db: MemoryDb = {
    tables: {
      admission_automation_rules: [],
      admission_communication_reminders: [],
      admission_domain_events: [],
      admission_lead_followups: [],
      admission_assessment_attempts: [],
      admission_interviews: [],
      admission_offers: [],
    },
    rpc: {
      admissions_emit_domain_event: (args) => {
        const events = db.tables.admission_domain_events!;
        const existing = events.find(
          (e) => e.institution_id === args.p_institution_id && e.event_key === args.p_event_key,
        );
        if (existing) return existing.id;
        const id = memoryId("evt");
        events.push({
          id,
          institution_id: args.p_institution_id,
          event_type: args.p_event_type,
          aggregate_type: args.p_aggregate_type,
          aggregate_id: args.p_aggregate_id,
          event_key: args.p_event_key,
          payload: args.p_payload,
        });
        return id;
      },
    },
  };
  return db;
}

function addRule(kind: string, offsetMinutes: number, overrides: Record<string, unknown> = {}) {
  const rule = {
    id: memoryId("rule"),
    institution_id: INST_A,
    event_type: "REMINDER_DUE",
    enabled: true,
    conditions: { reminder_kind: kind, reminder_offset_minutes: offsetMinutes },
    ...overrides,
  };
  h.client.db.tables.admission_automation_rules!.push(rule);
  return rule;
}

function addInterview(overrides: Record<string, unknown> = {}) {
  const row = {
    id: memoryId("iv"),
    institution_id: INST_A,
    application_id: "app-a",
    scheduled_at: IN_2_DAYS,
    status: "SCHEDULED",
    ...overrides,
  };
  h.client.db.tables.admission_interviews!.push(row);
  return row;
}

const reminders = () => h.client.db.tables.admission_communication_reminders!;
const events = () => h.client.db.tables.admission_domain_events!;

beforeEach(() => {
  h.client = createMemorySupabase(seed());
});

async function load() {
  return import("@/server/services/admissions/communications/reminders");
}

describe("reminderDueAt", () => {
  it("fires offset minutes before the anchor, never in the past, never after the anchor", async () => {
    const { reminderDueAt } = await load();
    expect(reminderDueAt(IN_2_DAYS, 1440, NOW)).toBe("2026-10-02T00:00:00.000Z");
    expect(reminderDueAt(IN_2_DAYS, 90, NOW)).toBe("2026-10-02T22:30:00.000Z");
    expect(reminderDueAt(IN_2_DAYS, 10080, NOW)).toBe(NOW.toISOString());
    expect(reminderDueAt("2026-09-30T00:00:00.000Z", 60, NOW)).toBeNull();
  });
});

describe("planReminders — timing comes from the rule (no hardcoded 24h / 48h)", () => {
  it("creates one reminder per active interview using the configured lead time", async () => {
    const rule = addRule("INTERVIEW", 90);
    const iv = addInterview();
    const { planReminders } = await load();
    const result = await planReminders({ now: NOW });
    expect(result).toEqual({ created: 1, cancelled: 0 });
    expect(reminders()[0]).toMatchObject({
      rule_id: rule.id,
      anchor_type: "INTERVIEW",
      anchor_id: iv.id,
      anchor_at: IN_2_DAYS,
      due_at: "2026-10-02T22:30:00.000Z",
      aggregate_type: "ADMISSION_INTERVIEW",
      status: "PENDING",
    });
  });

  const kinds: Array<[string, string, Record<string, unknown>]> = [
    ["FOLLOW_UP", "admission_lead_followups", { lead_id: "lead-a", due_at: IN_2_DAYS, status: "OPEN" }],
    ["ASSESSMENT", "admission_assessment_attempts", { application_id: "app-a", scheduled_at: IN_2_DAYS, attempt_status: "SCHEDULED" }],
    ["OFFER_EXPIRY", "admission_offers", { application_id: "app-a", valid_until: IN_2_DAYS, status: "ISSUED" }],
  ];
  for (const [kind, table, row] of kinds) {
    it(`supports ${kind} reminders`, async () => {
      addRule(kind, 30);
      h.client.db.tables[table]!.push({ id: memoryId(kind), institution_id: INST_A, ...row });
      const { planReminders } = await load();
      expect((await planReminders({ now: NOW })).created).toBe(1);
      expect(reminders()[0]!.due_at).toBe("2026-10-02T23:30:00.000Z");
    });
  }

  describe("ASSESSMENT reminders include MET attempts (deadline_at, else available_until)", () => {
    const addMetAttempt = (overrides: Record<string, unknown> = {}) => {
      const row = {
        id: memoryId("met"),
        institution_id: INST_A,
        application_id: "app-a",
        status: "SCHEDULED",
        available_from: "2026-10-01T00:00:00.000Z",
        available_until: IN_2_DAYS,
        deadline_at: null,
        ...overrides,
      };
      h.client.db.tables.admission_met_attempts!.push(row);
      return row;
    };
    beforeEach(() => {
      h.client.db.tables.admission_met_attempts = [];
    });

    it("anchors a scheduled MET attempt to available_until, with the positive offset before it", async () => {
      const rule = addRule("ASSESSMENT", 1440);
      const met = addMetAttempt();
      const { planReminders } = await load();
      expect(await planReminders({ now: NOW })).toEqual({ created: 1, cancelled: 0 });
      expect(reminders()[0]).toMatchObject({
        rule_id: rule.id,
        anchor_type: "ASSESSMENT",
        anchor_id: met.id,
        anchor_at: IN_2_DAYS,
        due_at: "2026-10-02T00:00:00.000Z",
        aggregate_type: "ADMISSION_ASSESSMENT",
      });
    });

    it("prefers deadline_at over available_until when both are set", async () => {
      addRule("ASSESSMENT", 120);
      addMetAttempt({ deadline_at: "2026-10-02T12:00:00.000Z" });
      const { planReminders } = await load();
      await planReminders({ now: NOW });
      expect(reminders()[0]).toMatchObject({
        anchor_at: "2026-10-02T12:00:00.000Z",
        due_at: "2026-10-02T10:00:00.000Z",
      });
    });

    it("ignores MET attempts without a window end or that are no longer scheduled", async () => {
      addRule("ASSESSMENT", 120);
      addMetAttempt({ available_until: null });
      addMetAttempt({ status: "SUBMITTED" });
      addMetAttempt({ status: "CANCELLED" });
      addMetAttempt({ institution_id: INST_B });
      const { planReminders } = await load();
      expect((await planReminders({ now: NOW })).created).toBe(0);
    });

    it("fires with met_attempt_id, is idempotent, and cancels when the attempt is cancelled", async () => {
      addRule("ASSESSMENT", 60);
      const met = addMetAttempt();
      const { planReminders, fireDueReminders } = await load();
      await planReminders({ now: NOW });
      expect(await planReminders({ now: NOW })).toEqual({ created: 0, cancelled: 0 });
      expect(await fireDueReminders({ now: new Date("2026-10-02T23:30:00.000Z") })).toBe(1);
      expect(events()[0]).toMatchObject({
        event_type: "REMINDER_DUE",
        aggregate_type: "ADMISSION_ASSESSMENT",
        aggregate_id: met.id,
        payload: expect.objectContaining({
          reminder_kind: "ASSESSMENT",
          application_id: "app-a",
          met_attempt_id: met.id,
        }),
      });

      const second = addMetAttempt();
      await planReminders({ now: NOW });
      second.status = "CANCELLED";
      expect(await fireDueReminders({ now: new Date("2026-10-02T23:30:00.000Z") })).toBe(0);
      expect(reminders().find((r) => r.anchor_id === second.id)).toMatchObject({
        status: "CANCELLED",
        cancelled_reason: "STALE_AT_FIRE",
      });
    });
  });

  it("re-running is idempotent (no duplicate reminders)", async () => {
    addRule("INTERVIEW", 60);
    addInterview();
    const { planReminders } = await load();
    await planReminders({ now: NOW });
    const second = await planReminders({ now: NOW });
    expect(second).toEqual({ created: 0, cancelled: 0 });
    expect(reminders()).toHaveLength(1);
  });

  it("reschedule cancels the stale reminder and creates one at the new time", async () => {
    addRule("INTERVIEW", 60);
    const iv = addInterview();
    const { planReminders } = await load();
    await planReminders({ now: NOW });
    iv.scheduled_at = "2026-10-05T00:00:00.000Z";
    const result = await planReminders({ now: NOW });
    expect(result).toEqual({ created: 1, cancelled: 1 });
    expect(reminders().map((r) => [r.status, r.cancelled_reason ?? null, r.due_at])).toEqual([
      ["CANCELLED", "RESCHEDULED", "2026-10-02T23:00:00.000Z"],
      ["PENDING", null, "2026-10-04T23:00:00.000Z"],
    ]);
  });

  it("cancelling the interview cancels its pending reminder", async () => {
    addRule("INTERVIEW", 60);
    const iv = addInterview();
    const { planReminders } = await load();
    await planReminders({ now: NOW });
    iv.status = "CANCELLED";
    expect(await planReminders({ now: NOW })).toEqual({ created: 0, cancelled: 1 });
    expect(reminders()[0]).toMatchObject({ status: "CANCELLED", cancelled_reason: "ANCHOR_INACTIVE" });
  });

  it("disabling the rule cancels its pending reminders", async () => {
    const rule = addRule("INTERVIEW", 60);
    addInterview();
    const { planReminders } = await load();
    await planReminders({ now: NOW });
    rule.enabled = false;
    expect(await planReminders({ now: NOW })).toEqual({ created: 0, cancelled: 1 });
    expect(reminders()[0]).toMatchObject({ status: "CANCELLED", cancelled_reason: "RULE_DISABLED" });
  });

  it("never plans reminders for another institution's records", async () => {
    addRule("INTERVIEW", 60);
    addInterview({ institution_id: INST_B });
    const { planReminders } = await load();
    expect((await planReminders({ now: NOW })).created).toBe(0);
  });

  it("rules without a valid reminder configuration plan nothing", async () => {
    addRule("INTERVIEW", 60, { conditions: { reminder_kind: "INTERVIEW" } });
    addInterview();
    const { planReminders } = await load();
    expect((await planReminders({ now: NOW })).created).toBe(0);
  });
});

describe("fireDueReminders — replay safe, never stale", () => {
  const DUE_NOW = new Date("2026-10-02T23:30:00.000Z");

  it("fires once into the outbox with the anchor id, and replay does not re-fire", async () => {
    const rule = addRule("INTERVIEW", 60);
    const iv = addInterview();
    const { planReminders, fireDueReminders } = await load();
    await planReminders({ now: NOW });
    expect(await fireDueReminders({ now: DUE_NOW })).toBe(1);
    expect(await fireDueReminders({ now: DUE_NOW })).toBe(0);
    expect(events()).toHaveLength(1);
    expect(events()[0]).toMatchObject({
      event_type: "REMINDER_DUE",
      event_key: `REMINDER_DUE:${reminders()[0]!.id}`,
      payload: expect.objectContaining({ rule_id: rule.id, reminder_kind: "INTERVIEW", interview_id: iv.id }),
    });
    expect(reminders()[0]).toMatchObject({ status: "FIRED", domain_event_id: events()[0]!.id });
    // Planner does not recreate a reminder for an anchor that already fired.
    expect((await planReminders({ now: DUE_NOW })).created).toBe(0);
  });

  it("a reschedule that the planner has not seen yet is cancelled at fire time", async () => {
    addRule("INTERVIEW", 60);
    const iv = addInterview();
    const { planReminders, fireDueReminders } = await load();
    await planReminders({ now: NOW });
    iv.scheduled_at = "2026-10-06T00:00:00.000Z";
    expect(await fireDueReminders({ now: DUE_NOW })).toBe(0);
    expect(events()).toHaveLength(0);
    expect(reminders()[0]).toMatchObject({ status: "CANCELLED", cancelled_reason: "STALE_AT_FIRE" });
  });

  it("a cancelled interview or disabled rule is cancelled at fire time", async () => {
    const rule = addRule("INTERVIEW", 60);
    const iv = addInterview();
    const { planReminders, fireDueReminders } = await load();
    await planReminders({ now: NOW });
    iv.status = "CANCELLED";
    rule.enabled = false;
    expect(await fireDueReminders({ now: DUE_NOW })).toBe(0);
    expect(events()).toHaveLength(0);
  });
});
