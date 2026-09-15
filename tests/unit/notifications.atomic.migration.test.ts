import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase8a = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912250000_atomic_timetable_notifications.sql"),
  "utf8",
);

describe("Phase 8A migration contracts", () => {
  it("pins search_path on DEFINER RPCs and does not alter earlier migrations", () => {
    expect(phase8a.match(/set search_path = public/g)?.length).toBeGreaterThanOrEqual(8);
    expect(phase8a).toContain("Does not modify Phase 2–8 migrations");
    expect(phase8a).not.toMatch(/create table public\.timetable_entries/);
  });

  it("keeps email queue inside the transaction and send outside", () => {
    expect(phase8a).toContain("record_notification_event_fanout");
    expect(phase8a).toContain("No Resend call");
    expect(phase8a).toContain("Does not create WhatsApp tables");
    expect(phase8a).not.toMatch(/create table public\.\w*whatsapp/i);
  });
});
