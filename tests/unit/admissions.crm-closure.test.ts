/**
 * CRM closure: every Admissions mutation schema rejects unknown keys, and the
 * first-contact SLA is configuration-driven, bounded and null-safe.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  FIRST_CONTACT_SLA_MAX_MINUTES,
  isFirstContactSlaBreached,
  normalizeFirstContactSlaMinutes,
} from "@/lib/admissions/first-contact-sla";
import * as validation from "@/lib/validation/admissions";

function innerObject(schema: unknown): z.ZodObject | null {
  let current = schema as { _zod?: { def?: Record<string, unknown> } } | null;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    if (current instanceof z.ZodObject) return current;
    const def = current._zod?.def;
    if (!def) return null;
    current = (def.in ?? def.innerType ?? def.schema ?? null) as typeof current;
  }
  return null;
}

/** URL search-param parsers tolerate unrelated query keys by design. */
const QUERY_SCHEMA = /(Query|Search)Schema$/;

describe("CRM action schemas", () => {
  const objects = Object.entries(validation)
    .map(([name, value]) => [name, innerObject(value)] as const)
    .filter((entry): entry is readonly [string, z.ZodObject] => entry[1] !== null);

  it("covers the Admissions schemas", () => {
    expect(objects.length).toBeGreaterThan(60);
  });

  it("every mutation schema is strict (unknown keys rejected)", () => {
    const loose = objects
      .filter(([name]) => !QUERY_SCHEMA.test(name))
      .filter(([, schema]) => !(schema._zod.def.catchall instanceof z.ZodNever))
      .map(([name]) => name);
    expect(loose).toEqual([]);
  });

  it("strict CRM forms reject injected ownership / institution fields", () => {
    for (const schema of [
      validation.admissionLeadCallLogSchema,
      validation.admissionLeadFollowupInputSchema,
      validation.admissionCrmTaskInputSchema,
      validation.admissionLeadConvertSchema,
      validation.admissionLeadReassignSchema,
    ]) {
      const result = schema.safeParse({ institution_id: "x", institutionId: "x" });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.code === "unrecognized_keys")).toBe(true);
      }
    }
  });
});

describe("first-contact SLA", () => {
  const settings = validation.admissionsLeadAssignmentSettingsUpdateSchema;
  const base = { mode: "ROUND_ROBIN", fallbackMode: "MANUAL" };

  it("settings accept 1..10080 minutes or blank/null (not configured)", () => {
    expect(settings.safeParse({ ...base, firstContactSlaMinutes: "30" }).data?.firstContactSlaMinutes).toBe(30);
    expect(settings.safeParse({ ...base, firstContactSlaMinutes: FIRST_CONTACT_SLA_MAX_MINUTES }).success).toBe(true);
    expect(settings.safeParse({ ...base, firstContactSlaMinutes: "" }).data?.firstContactSlaMinutes).toBeNull();
    expect(settings.safeParse({ ...base, firstContactSlaMinutes: null }).data?.firstContactSlaMinutes).toBeNull();
    expect(settings.safeParse({ ...base }).data?.firstContactSlaMinutes).toBeNull();
    for (const bad of [0, -5, 10081, 12.5, "abc"]) {
      expect(settings.safeParse({ ...base, firstContactSlaMinutes: bad }).success, String(bad)).toBe(false);
    }
  });

  it("the database enforces the same bounds and scopes the setting per institution", () => {
    const sql = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20260927120000_admissions_lead_tracker_reliability.sql"),
      "utf8",
    );
    expect(sql).toMatch(/first_contact_sla_minutes integer/);
    expect(sql).toMatch(/first_contact_sla_minutes is null\s+or \(first_contact_sla_minutes between 1 and 10080\)/);
    expect(sql).toContain("alter table public.admission_lead_assignment_settings");
  });

  it("null / invalid configuration never flags a lead", () => {
    for (const raw of [null, undefined, 0, -1, 10081, 2.5, "30"]) {
      expect(normalizeFirstContactSlaMinutes(raw), String(raw)).toBeNull();
    }
    expect(isFirstContactSlaBreached("2026-09-27T00:00:00.000Z", null, Date.parse("2026-09-30T00:00:00Z"))).toBe(false);
  });

  it("breach is strictly after the SLA, using UTC instants regardless of offset", () => {
    const now = Date.parse("2026-09-27T10:30:00.000Z");
    expect(isFirstContactSlaBreached("2026-09-27T10:00:00.000Z", 30, now)).toBe(false);
    expect(isFirstContactSlaBreached("2026-09-27T09:59:59.000Z", 30, now)).toBe(true);
    expect(isFirstContactSlaBreached("2026-09-27T15:29:00+05:30", 30, now)).toBe(true);
    expect(isFirstContactSlaBreached("not a date", 30, now)).toBe(false);
    expect(isFirstContactSlaBreached(null, 30, now)).toBe(false);
  });
});
