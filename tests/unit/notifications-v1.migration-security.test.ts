import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migration = readFileSync(
  path.join(root, "supabase/migrations/20261121140000_issm_notifications_v1.sql"),
  "utf8",
);
const allowlist = readFileSync(
  path.join(root, "scripts/production-migration-allowlist.txt"),
  "utf8",
);

describe("Notifications V1 SQL & RLS security guarantees", () => {
  it("does not add the new notification migration to the production allowlist", () => {
    expect(allowlist).not.toContain("20261121140000_issm_notifications_v1.sql");
  });

  it("pins search_path = public on notifications_protect_immutable_columns()", () => {
    const fnMatch = migration.match(
      /create or replace function public\.notifications_protect_immutable_columns\(\)[\s\S]*?as \$\$/i,
    );
    expect(fnMatch).not.toBeNull();
    expect(fnMatch?.[0]).toMatch(/set search_path\s*=\s*public/i);
  });

  it("enables and forces RLS on all notification and push tables", () => {
    for (const table of [
      "push_subscriptions",
      "notification_preferences",
      "push_deliveries",
    ]) {
      expect(migration).toContain(`alter table public.${table} enable row level security`);
      expect(migration).toContain(`alter table public.${table} force row level security`);
    }
  });

  it("enforces institution + self isolation on notifications and prevents content tampering", () => {
    expect(migration).toContain("notifications_select_own");
    expect(migration).toContain("notifications_update_own_read");
    expect(migration).toContain("user_id = auth.uid()");
    expect(migration).toContain("institution_id = public.current_app_user_institution_id()");
    expect(migration).toContain("public.current_app_user_is_active()");
    expect(migration).toContain("new.user_id is distinct from old.user_id");
    expect(migration).toContain("new.institution_id is distinct from old.institution_id");
    expect(migration).toContain("new.event_type is distinct from old.event_type");
    expect(migration).toContain("new.target_id is distinct from old.target_id");
  });

  it("protects push subscription cryptographic keys from authenticated browser reads", () => {
    expect(migration).toContain("revoke all on table public.push_subscriptions from public, anon, authenticated");
    const selectGrantMatch = migration.match(
      /grant select\s*\(([\s\S]*?)\)\s*on table public\.push_subscriptions to authenticated/i,
    );
    expect(selectGrantMatch).not.toBeNull();
    const columns = selectGrantMatch?.[1] ?? "";
    expect(columns).not.toContain("endpoint");
    expect(columns).not.toContain("p256dh");
    expect(columns).not.toContain("auth_secret");
    expect(migration).not.toMatch(/grant (insert|update) on table public\.push_subscriptions to authenticated/i);
  });

  it("keeps push_deliveries and claim_push_deliveries strictly service_role only", () => {
    expect(migration).toContain("revoke all on table public.push_deliveries from public, anon, authenticated");
    expect(migration).toContain("revoke all on function public.claim_push_deliveries(integer) from public, anon, authenticated");
    expect(migration).toContain("grant execute on function public.claim_push_deliveries(integer) to service_role");
    expect(migration).not.toMatch(/create policy\s+\S+\s+on public\.push_deliveries/i);
  });

  it("restricts private Realtime Broadcast subscriptions to user + institution topic without ALTER TABLE realtime.messages", () => {
    const sqlWithoutComments = migration.replace(/--[^\n]*/g, "");
    expect(sqlWithoutComments).not.toMatch(
      /alter\s+table\s+(?:["']?realtime["']?\.)?["']?messages["']?/i,
    );
    expect(migration).toContain("relrowsecurity");
    expect(migration).toContain("issm_notifications_private_broadcast_select");
    expect(migration).toContain("'notifications:' || public.current_app_user_institution_id()::text || ':' || auth.uid()::text");
    expect(migration).toContain("realtime.messages.extension = 'broadcast'");
  });

  it("provides deduplication and unread-count indexes", () => {
    expect(migration).toContain("notifications_inst_user_dedupe_uidx");
    expect(migration).toContain("notifications_user_inst_unread_idx");
    expect(migration).toContain("notifications_user_inst_created_idx");
    expect(migration).toContain("push_deliveries_notif_sub_uidx");
  });
});
