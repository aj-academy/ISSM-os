import { beforeEach, describe, expect, it, vi } from "vitest";
import { createMemorySupabase, type MemoryDb } from "../helpers/memory-supabase";

vi.mock("server-only", () => ({}));

const INST = "aaaaaaaa-0000-4000-8000-000000000001";
const USER = "user-1";

const h = vi.hoisted(() => ({
  client: null as unknown as ReturnType<typeof import("../helpers/memory-supabase").createMemorySupabase>,
  audit: [] as Array<Record<string, unknown>>,
  templatesEnsured: 0,
}));

vi.mock("@/lib/env/public", () => ({ isPublicSupabaseConfigured: () => true }));
vi.mock("@/server/authz/admissions", () => ({
  requireAdmissionsLeadOpsManager: async () => ({
    session: { user: { id: USER, institution_id: INST }, roles: ["MODULE_ADMIN"] },
  }),
}));
vi.mock("@/server/services/academic-masters/hierarchy", () => ({
  resolveInstitutionId: (_own: string, requested: string) => requested || INST,
}));
vi.mock("@/server/db/authenticated-client", () => ({
  createAuthenticatedServerClient: async () => h.client,
}));
vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: async (entry: Record<string, unknown>) => {
    h.audit.push(entry);
  },
}));
vi.mock("@/server/services/admissions/communications/default-templates", () => ({
  ensureDefaultAdmissionsTemplates: async () => {
    h.templatesEnsured += 1;
    return { created: [], existing: [] };
  },
}));

function seed(templates = true): MemoryDb {
  return {
    tables: {
      admission_automation_rules: [],
      admission_communication_templates: templates
        ? [
            { id: "tpl-met", institution_id: INST, code: "MET_REMINDER", channel: "EMAIL", active: true },
            { id: "tpl-iv", institution_id: INST, code: "INTERVIEW_REMINDER", channel: "EMAIL", active: true },
            {
              id: "tpl-offer",
              institution_id: INST,
              code: "OFFER_EXPIRY_REMINDER",
              channel: "EMAIL",
              active: true,
            },
            {
              id: "tpl-counselling",
              institution_id: INST,
              code: "COUNSELLING_REMINDER",
              channel: "EMAIL",
              active: true,
            },
            {
              id: "tpl-fee",
              institution_id: INST,
              code: "FEE_DISCUSSION_REMINDER",
              channel: "EMAIL",
              active: true,
            },
          ]
        : [],
    },
  };
}

const rules = () => h.client.db.tables.admission_automation_rules!;

beforeEach(() => {
  h.client = createMemorySupabase(seed());
  h.audit = [];
  h.templatesEnsured = 0;
});

describe("default reminder rule definitions (offset convention)", () => {
  it("uses positive minutes-before offsets: 24h (1440) and 2h (120) for ASSESSMENT and INTERVIEW", async () => {
    const { ADMISSION_DEFAULT_REMINDER_RULES } = await import(
      "@/lib/admissions/communications/default-reminder-rules"
    );
    expect(
      ADMISSION_DEFAULT_REMINDER_RULES.map((r) => [r.kind, r.offsetMinutes, r.templateCode]),
    ).toEqual([
      ["ASSESSMENT", 1440, "MET_REMINDER"],
      ["ASSESSMENT", 120, "MET_REMINDER"],
      ["INTERVIEW", 1440, "INTERVIEW_REMINDER"],
      ["INTERVIEW", 120, "INTERVIEW_REMINDER"],
      ["COUNSELLING", 1440, "COUNSELLING_REMINDER"],
      ["FEE_DISCUSSION", 1440, "FEE_DISCUSSION_REMINDER"],
      ["OFFER_EXPIRY", 4320, "OFFER_EXPIRY_REMINDER"],
      ["OFFER_EXPIRY", 1440, "OFFER_EXPIRY_REMINDER"],
    ]);
    expect(ADMISSION_DEFAULT_REMINDER_RULES.every((r) => r.offsetMinutes > 0)).toBe(true);
  });

  it("every default is a valid reminder config and fires `offset` minutes before the anchor", async () => {
    const { ADMISSION_DEFAULT_REMINDER_RULES } = await import(
      "@/lib/admissions/communications/default-reminder-rules"
    );
    const { reminderRuleConfig } = await import("@/lib/admissions/domain-event-policy");
    const { reminderDueAt } = await import("@/server/services/admissions/communications/reminders");
    const now = new Date("2026-10-01T00:00:00.000Z");
    const anchor = "2026-10-05T10:00:00.000Z";
    for (const rule of ADMISSION_DEFAULT_REMINDER_RULES) {
      const config = reminderRuleConfig({
        reminder_kind: rule.kind,
        reminder_offset_minutes: rule.offsetMinutes,
      });
      expect(config).toEqual({ kind: rule.kind, offsetMinutes: rule.offsetMinutes });
      expect(Date.parse(anchor) - Date.parse(reminderDueAt(anchor, rule.offsetMinutes, now)!)).toBe(
        rule.offsetMinutes * 60_000,
      );
    }
    // Negative offsets are not a valid convention.
    expect(reminderRuleConfig({ reminder_kind: "ASSESSMENT", reminder_offset_minutes: -1440 })).toBeNull();
  });

  it("missingDefaultReminderRules matches on kind + offset only", async () => {
    const { missingDefaultReminderRules } = await import(
      "@/lib/admissions/communications/default-reminder-rules"
    );
    expect(missingDefaultReminderRules([])).toHaveLength(8);
    const missing = missingDefaultReminderRules([
      { reminder_kind: "ASSESSMENT", reminder_offset_minutes: 1440 },
      { reminder_kind: "INTERVIEW", reminder_offset_minutes: 60 },
      null,
      {},
    ]);
    expect(missing.map((r) => `${r.kind}:${r.offsetMinutes}`)).toEqual([
      "ASSESSMENT:120",
      "INTERVIEW:1440",
      "INTERVIEW:120",
      "COUNSELLING:1440",
      "FEE_DISCUSSION:1440",
      "OFFER_EXPIRY:4320",
      "OFFER_EXPIRY:1440",
    ]);
  });
});

describe("ensureDefaultAdmissionsReminderRules", () => {
  async function run() {
    const { ensureDefaultAdmissionsReminderRules } = await import(
      "@/server/services/admissions/communications/default-reminder-rules"
    );
    return ensureDefaultAdmissionsReminderRules(INST);
  }

  it("installs templates first, then enabled REMINDER_DUE rules bound to the right templates", async () => {
    const result = await run();
    expect(h.templatesEnsured).toBe(1);
    expect(result.created.sort()).toEqual([
      "ASSESSMENT:120",
      "ASSESSMENT:1440",
      "COUNSELLING:1440",
      "FEE_DISCUSSION:1440",
      "INTERVIEW:120",
      "INTERVIEW:1440",
      "OFFER_EXPIRY:1440",
      "OFFER_EXPIRY:4320",
    ]);
    expect(result.existing).toEqual([]);
    expect(rules()).toHaveLength(8);
    for (const rule of rules()) {
      expect(rule).toMatchObject({
        institution_id: INST,
        event_type: "REMINDER_DUE",
        channel: "EMAIL",
        recipient_type: "APPLICANT",
        enabled: true,
        delay_seconds: 0,
      });
    }
    const byKey = Object.fromEntries(
      rules().map((r) => {
        const c = r.conditions as Record<string, unknown>;
        return [`${c.reminder_kind}:${c.reminder_offset_minutes}`, r.template_id];
      }),
    );
    expect(byKey).toEqual({
      "ASSESSMENT:1440": "tpl-met",
      "ASSESSMENT:120": "tpl-met",
      "INTERVIEW:1440": "tpl-iv",
      "INTERVIEW:120": "tpl-iv",
      "COUNSELLING:1440": "tpl-counselling",
      "FEE_DISCUSSION:1440": "tpl-fee",
      "OFFER_EXPIRY:4320": "tpl-offer",
      "OFFER_EXPIRY:1440": "tpl-offer",
    });
    expect(h.audit).toHaveLength(1);
  });

  it("is idempotent: a second run creates nothing and does not duplicate", async () => {
    await run();
    const second = await run();
    expect(second.created).toEqual([]);
    expect(second.existing).toHaveLength(8);
    expect(rules()).toHaveLength(8);
    expect(h.audit).toHaveLength(1);
  });

  it("does not duplicate or re-enable staff-managed rules with the same kind + offset", async () => {
    rules().push({
      id: "custom",
      institution_id: INST,
      event_type: "REMINDER_DUE",
      enabled: false,
      name: "Custom MET 24h",
      template_id: "other",
      conditions: { reminder_kind: "ASSESSMENT", reminder_offset_minutes: 1440 },
    });
    const result = await run();
    expect(result.created.sort()).toEqual([
      "ASSESSMENT:120",
      "COUNSELLING:1440",
      "FEE_DISCUSSION:1440",
      "INTERVIEW:120",
      "INTERVIEW:1440",
      "OFFER_EXPIRY:1440",
      "OFFER_EXPIRY:4320",
    ]);
    expect(result.existing).toEqual(["ASSESSMENT:1440"]);
    expect(rules().filter((r) => (r.conditions as Record<string, unknown>).reminder_offset_minutes === 1440 && (r.conditions as Record<string, unknown>).reminder_kind === "ASSESSMENT")).toHaveLength(1);
    expect(rules().find((r) => r.id === "custom")).toMatchObject({ enabled: false, template_id: "other" });
  });

  it("skips rules whose template is missing or inactive instead of failing", async () => {
    h.client = createMemorySupabase(seed(false));
    const result = await run();
    expect(result.created).toEqual([]);
    expect(result.skipped).toHaveLength(8);
    expect(rules()).toHaveLength(0);
    expect(h.audit).toHaveLength(0);
  });
});
