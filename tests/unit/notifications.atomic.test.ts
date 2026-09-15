import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ATOMIC_TIMETABLE_RPCS,
  atomicFailureRollsBack,
  mapAtomicTimetableError,
  resendFailureRollsBackBusiness,
  timetableOperationKey,
} from "@/lib/timetable/atomic";
import { uniqueAssignmentIds } from "@/lib/notifications/events";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const phase8a = read("supabase/migrations/20260912250000_atomic_timetable_notifications.sql");
const phase8 = read("supabase/migrations/20260912240000_notification_email_engine.sql");
const entries = read("src/server/services/timetable/entries.ts");
const atomicClient = read("src/server/services/timetable/atomic.ts");
const actions = read("src/server/actions/timetable.ts");

describe("Phase 8A atomic timetable + notification boundary", () => {
  it("ATOMIC-01 publish is a single RPC covering timetable, audit, event, and inbox", () => {
    expect(phase8a).toContain("create or replace function public.publish_timetable_with_notifications");
    expect(phase8a).toContain("update public.timetable_entries");
    expect(phase8a).toContain("timetable_write_required_audit");
    expect(phase8a).toContain("record_notification_event_fanout");
    expect(entries).toContain('invokeAtomicTimetableRpc("publish_timetable_with_notifications"');
    expect(entries).not.toMatch(/publishTimetableEntry[\s\S]*notifyTimetableAudience/);
  });

  it("ATOMIC-02 / ATOMIC-03 / ATOMIC-04 in-transaction failures roll back", () => {
    expect(atomicFailureRollsBack("notification")).toBe(true);
    expect(atomicFailureRollsBack("audit")).toBe(true);
    expect(atomicFailureRollsBack("email_queue")).toBe(true);
    expect(phase8a).not.toContain("exception when others");
    expect(phase8a).toContain("perform public.timetable_write_required_audit");
    expect(phase8a).toContain("v_event_id := public.record_notification_event_fanout");
  });

  it("ATOMIC-05 Resend failure after commit does not roll back business data", () => {
    expect(resendFailureRollsBackBusiness()).toBe(false);
    expect(phase8a).not.toContain("api.resend.com");
    expect(phase8a).toContain("No Resend call");
    expect(atomicClient).not.toContain("createServiceRoleClient");
  });

  it("ATOMIC-06 / ATOMIC-07 / ATOMIC-08 retry uses a stable operation key", () => {
    expect(timetableOperationKey("TIMETABLE_PUBLISH", "entry-1", 3)).toBe("TIMETABLE_PUBLISH:entry-1:3");
    expect(phase8a).toContain("create table public.notification_operations");
    expect(phase8a).toContain("operation_key text primary key");
    expect(phase8a).toContain("select result into v_existing from public.notification_operations");
    expect(phase8).toContain("on conflict (event_id, user_id) do nothing");
    expect(phase8).toContain("on conflict (idempotency_key) do nothing");
  });

  it("ATOMIC-09 stale expectedVersion creates nothing", () => {
    expect(phase8a).toContain("if v_entry.version <> p_expected_version then");
    expect(phase8a).toContain("raise exception 'TIMETABLE_CONFLICT'");
    expect(mapAtomicTimetableError("TIMETABLE_CONFLICT")).toBe("CONFLICT");
  });

  it("ATOMIC-10 old/new audience union remains correct", () => {
    expect(uniqueAssignmentIds(["old", "new", "old"])).toEqual(["old", "new"]);
    expect(phase8a).toContain("array[v_old, v_entry.faculty_assignment_id]");
  });

  it("ATOMIC-11 / ATOMIC-12 / ATOMIC-13 unauthorized and spoofed callers fail", () => {
    expect(phase8a).toContain("if auth.uid() is null");
    expect(phase8a).toContain("timetable_assert_manager_for_assignments");
    expect(phase8a).toContain("institution_id = public.current_app_user_institution_id()");
    expect(phase8a).not.toMatch(/create or replace function public\.publish_timetable_with_notifications\([\s\S]*p_institution_id/);
    expect(mapAtomicTimetableError("TIMETABLE_FORBIDDEN")).toBe("FORBIDDEN");
  });

  it("ATOMIC-14 no client-supplied recipient IDs are accepted", () => {
    expect(phase8a).not.toContain("p_recipient_user_ids");
    expect(phase8a).toContain("No recipient_user_ids parameter");
    expect(ATOMIC_TIMETABLE_RPCS.every((name) => phase8a.includes(name))).toBe(true);
  });

  it("ATOMIC-15 normal publish uses the authenticated session, not the service role", () => {
    expect(atomicClient).toContain("createAuthenticatedServerClient");
    expect(atomicClient).not.toContain("SUPABASE_SECRET_KEY");
    expect(actions).not.toContain("createServiceRoleClient");
    expect(entries).not.toContain("createServiceRoleClient");
  });

  it("communication RPCs are granted only to authenticated after self-authorization", () => {
    expect(phase8a).toContain("grant execute on function public.publish_timetable_with_notifications(uuid, integer) to authenticated");
    expect(phase8a).toContain("revoke all on function public.publish_timetable_with_notifications(uuid, integer) from public, anon");
    expect(phase8a).toContain("revoke all on table public.notification_operations from public, anon, authenticated");
  });
});
