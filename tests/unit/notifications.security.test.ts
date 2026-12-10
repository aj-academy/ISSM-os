import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SERVER_ONLY_ENV_KEYS } from "@/lib/env/server-only-keys";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const phase8 = read("supabase/migrations/20260912240000_notification_email_engine.sql");
const phase8a = read("supabase/migrations/20260912250000_atomic_timetable_notifications.sql");
const phase7 = read("supabase/migrations/20260912230000_timetable.sql");
const recipients = read("src/server/services/timetable/recipients.ts");
const entries = read("src/server/services/timetable/entries.ts");
const exceptions = read("src/server/services/timetable/exceptions.ts");
const createEvent = read("src/server/services/notifications/create-event.ts");
const workerRoute = read("src/app/api/internal/email-worker/route.ts");
const webhookRoute = read("src/app/api/webhooks/resend/route.ts");
const resendProvider = read("src/server/services/email/resend-provider.ts");
const publicEnv = read("src/lib/env/public.ts");
const actions = read("src/server/actions/timetable.ts");
const inbox = read("src/server/services/notifications/inbox.ts");

describe("notification security and integration source contracts", () => {
  it("SEC-NOT-01 Option A revokes direct EXECUTE on timetable_recipient_user_ids", () => {
    expect(phase8).toContain("revoke all on function public.timetable_recipient_user_ids(uuid) from public, anon, authenticated");
    expect(recipients).not.toContain("timetable_recipient_user_ids");
    expect(recipients).toContain("count_timetable_notification_recipients");
    expect(phase7).toContain("grant execute on function public.timetable_recipient_user_ids(uuid) to authenticated");
  });

  it("SEC-NOT-02 / SEC-NOT-03 recipient functions do not dump IDs to unauthorized callers", () => {
    expect(phase8).toContain("revoke all on function public.notification_assignment_recipients(uuid) from public, anon, authenticated");
    expect(phase8).toContain("Unauthorized callers receive 0. No user IDs.");
    expect(phase8).toContain("a.institution_id is distinct from public.current_app_user_institution_id()");
    expect(phase8).toContain("coordinator_has_scope");
    expect(phase8).not.toContain("is_faculty()");
  });

  it("SEC-NOT-04 students have no email_deliveries policy path", () => {
    expect(phase8).toContain("email_deliveries_select_super_admin");
    expect(phase8).toContain("public.is_super_admin()");
    expect(phase8).not.toMatch(/create policy email_deliveries_select_own/i);
    expect(phase8).not.toMatch(/grant insert on table public.email_deliveries to authenticated/i);
  });

  it("SEC-NOT-05 / SEC-NOT-06 normal users cannot insert events or enqueue recipients", () => {
    expect(phase8).not.toMatch(/grant insert on table public.notification_events to authenticated/i);
    expect(phase8).not.toMatch(/create policy notification_events_insert/i);
    expect(createEvent).not.toContain("recipientUserIds");
    expect(createEvent).toContain("record_notification_event_fanout");
    expect(actions).not.toContain("resend");
  });

  it("SEC-NOT-07 worker rejects unauthorized requests", () => {
    expect(workerRoute).toContain("isCronAuthorized");
    expect(workerRoute).toContain("status: 401");
    expect(workerRoute).not.toContain("NEXT_PUBLIC_");
  });

  it("SEC-NOT-08 webhook rejects unverified requests", () => {
    expect(webhookRoute).toContain("verifyResendWebhook");
    expect(webhookRoute).toContain("status: 401");
    expect(webhookRoute).not.toContain("trust");
  });

  it("SEC-NOT-09 / EMAIL-08 server secrets stay off the public env helper", () => {
    expect(SERVER_ONLY_ENV_KEYS).toEqual(expect.arrayContaining([
      "SUPABASE_SECRET_KEY",
      "EMAIL_PROVIDER",
      "RESEND_API_KEY",
      "CRON_SECRET",
      "RESEND_WEBHOOK_SECRET",
      "SMTP_PASSWORD",
      "SMTP_USER",
    ]));
    expect(publicEnv).not.toContain("process.env.RESEND_API_KEY");
    expect(publicEnv).not.toContain("process.env.CRON_SECRET");
    expect(publicEnv).not.toContain("process.env.SMTP_PASSWORD");
    expect(resendProvider).toContain('import "server-only"');
    expect(read("src/server/services/email/smtp-provider.ts")).toContain('import "server-only"');
  });

  it("EMAIL-01 / EMAIL-02 worker claim is atomic SKIP LOCKED", () => {
    expect(phase8).toContain("for update skip locked");
    expect(phase8).toContain("claim_email_deliveries");
    expect(phase8).toContain("revoke all on function public.claim_email_deliveries(integer) from public, anon, authenticated");
    expect(phase8).toContain("grant execute on function public.claim_email_deliveries(integer) to service_role");
  });

  it("EMAIL-07 missing outbound email config fails closed", () => {
    expect(read("src/server/services/email/worker.ts")).toContain(
      "selected email provider is not configured",
    );
    expect(resendProvider).toContain("isResendConfigured");
    expect(read("src/lib/env/server.ts")).toContain("isOutboundEmailConfigured");
  });

  it("NOT-10 to NOT-14 inbox is own-user only", () => {
    expect(phase8).toContain("notifications_select_own");
    expect(phase8).toContain("user_id = auth.uid()");
    expect(phase8).toContain("notifications_protect_immutable_columns");
    expect(inbox).toContain('.eq("user_id", session.user.id)');
    expect(inbox).toContain('head: true');
    expect(inbox).not.toContain("service-role");
  });

  it("NOT-05 / NOT-06 email send is outside the business write", () => {
    expect(entries).toContain("publish_timetable_with_notifications");
    expect(entries).not.toContain("ResendProvider");
    expect(entries).not.toContain("api.resend.com");
    expect(exceptions).not.toContain("api.resend.com");
    expect(phase8).toContain("Email send is not performed here");
  });

  it("TT-NOT published timetable notifies; drafts do not", () => {
    expect(entries).toContain("publish_timetable_with_notifications");
    expect(entries).toContain("unpublishedTimetableContext");
    expect(entries).toContain("previousAssignment");
    expect(phase8a).toContain("array[v_old, v_entry.faculty_assignment_id]");
    expect(exceptions).toContain("cancel_timetable_occurrence_with_notifications");
    expect(exceptions).toContain("reschedule_timetable_occurrence_with_notifications");
    expect(entries).toContain("archive_published_timetable_with_notifications");
    expect(entries).not.toMatch(/ARCHIVED email/i);
  });

  it("does not implement WhatsApp", () => {
    expect(phase8).toContain("Does not create WhatsApp");
    expect(phase8).not.toMatch(/create table public\.\w*whatsapp/i);
    expect(phase8).not.toMatch(/whatsapp_deliveries/i);
  });
});
