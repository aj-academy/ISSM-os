import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const phase8 = readFileSync(
  path.resolve(process.cwd(), "supabase/migrations/20260912240000_notification_email_engine.sql"),
  "utf8",
);

describe("Phase 8 notification migration", () => {
  it("creates the three required tables with uniqueness and statuses", () => {
    expect(phase8).toContain("create table public.notification_events");
    expect(phase8).toContain("create table public.notifications");
    expect(phase8).toContain("create table public.email_deliveries");
    expect(phase8).toContain("constraint notifications_event_user_uidx unique (event_id, user_id)");
    expect(phase8).toContain("constraint email_deliveries_idempotency_uidx unique (idempotency_key)");
    expect(phase8).toContain("PROVIDER_ACCEPTED");
    expect(phase8).toContain("SKIPPED");
    expect(phase8).toContain("TIMETABLE_CREATED");
    expect(phase8).toContain("ATTENDANCE_WARNING");
  });

  it("enables forced RLS and seeds email policy disabled", () => {
    for (const table of ["notification_events", "notifications", "email_deliveries"]) {
      expect(phase8).toContain(`alter table public.${table} enable row level security`);
      expect(phase8).toContain(`alter table public.${table} force row level security`);
    }
    expect(phase8).toContain('"TIMETABLE_CREATED": false');
    expect(phase8).toContain("email.events");
  });

  it("pins search_path on new DEFINER helpers", () => {
    expect(phase8.match(/set search_path = public/g)?.length).toBeGreaterThanOrEqual(4);
  });
});
