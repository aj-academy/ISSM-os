import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migration = readFileSync(
  path.join(root, "supabase/migrations/20261121140000_issm_notifications_v1.sql"),
  "utf8",
);
const scopeSelectMigration = readFileSync(
  path.join(root, "supabase/migrations/20261124120000_data_scopes_service_role_select.sql"),
  "utf8",
);
const consolidatedGrantsMigration = readFileSync(
  path.join(
    root,
    "supabase/migrations/20261124150000_notifications_v1_service_role_least_privilege_grants.sql",
  ),
  "utf8",
);
const allowlist = readFileSync(
  path.join(root, "scripts/production-migration-allowlist.txt"),
  "utf8",
);

describe("Notifications V1 SQL & RLS security guarantees", () => {
  it("does not add the new notification migration to the production allowlist", () => {
    expect(allowlist).not.toContain("20261121140000_issm_notifications_v1.sql");
    expect(allowlist).not.toContain("20261124120000_data_scopes_service_role_select.sql");
    expect(allowlist).not.toContain(
      "20261124150000_notifications_v1_service_role_least_privilege_grants.sql",
    );
  });

  it("enforces least-privilege service_role grants across notification and admissions dependency tables without QA-only UPDATE/DELETE grants", () => {
    const sqlWithoutComments = consolidatedGrantsMigration
      .replace(/--[^\n]*/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    // Notification tables: exact least-privilege grants
    expect(sqlWithoutComments).toMatch(
      /grant\s+select,\s*insert\s+on\s+table\s+public\.notification_events\s+to\s+service_role\s*;/i,
    );
    expect(sqlWithoutComments).toMatch(
      /grant\s+select,\s*insert\s+on\s+table\s+public\.notifications\s+to\s+service_role\s*;/i,
    );
    expect(sqlWithoutComments).toMatch(
      /grant\s+select\s+on\s+table\s+public\.notification_preferences\s+to\s+service_role\s*;/i,
    );
    expect(sqlWithoutComments).toMatch(
      /grant\s+select,\s*insert,\s*update,\s*delete\s+on\s+table\s+public\.push_subscriptions\s+to\s+service_role\s*;/i,
    );
    expect(sqlWithoutComments).toMatch(
      /grant\s+select,\s*insert,\s*update\s+on\s+table\s+public\.push_deliveries\s+to\s+service_role\s*;/i,
    );

    // Admissions dependency tables: strictly SELECT-only
    for (const table of [
      "admissions_staff_memberships",
      "user_module_roles",
      "admission_domain_events",
      "admission_lead_followups",
      "admission_assessment_attempts",
      "admission_offers",
    ]) {
      expect(sqlWithoutComments).toMatch(
        new RegExp(`revoke\\s+all\\s+on\\s+table\\s+public\\.${table}\\s+from\\s+public,\\s*anon\\s*;`, "i"),
      );
      expect(sqlWithoutComments).toMatch(
        new RegExp(`grant\\s+select\\s+on\\s+table\\s+public\\.${table}\\s+to\\s+service_role\\s*;`, "i"),
      );
      expect(sqlWithoutComments).not.toMatch(
        new RegExp(`grant\\s+[^;]*(?:insert|update|delete)[^;]*on\\s+table\\s+public\\.${table}\\b`, "i"),
      );
    }

    // Must NOT grant UPDATE or DELETE on notification_events, notifications, or notification_preferences
    expect(sqlWithoutComments).not.toMatch(
      /grant\s+[^;]*(?:update|delete)[^;]*on\s+table\s+public\.(?:notification_events|notifications|notification_preferences)\b/i,
    );
    // Must NOT grant INSERT on notification_preferences
    expect(sqlWithoutComments).not.toMatch(
      /grant\s+[^;]*insert[^;]*on\s+table\s+public\.notification_preferences\b/i,
    );
    // Must NOT grant DELETE on push_deliveries
    expect(sqlWithoutComments).not.toMatch(
      /grant\s+[^;]*delete[^;]*on\s+table\s+public\.push_deliveries\b/i,
    );

    // Must not contain destructive DDL or grants to public, anon, or authenticated
    expect(sqlWithoutComments).not.toMatch(/\b(truncate|drop|alter|create)\b/i);
    expect(sqlWithoutComments).not.toMatch(/grant\s+[\s\S]*?\bto\s+(?:public|anon|authenticated)\b/i);
  });

  it("grants only additive SELECT to service_role on data_scopes and data_scope_memberships", () => {
    const sqlWithoutComments = scopeSelectMigration
      .replace(/--[^\n]*/g, "")
      .replace(/\/\*[\s\S]*?\*\//g, "");

    expect(sqlWithoutComments).toMatch(
      /revoke\s+all\s+on\s+table\s+public\.data_scopes\s+from\s+public,\s*anon\s*;/i,
    );
    expect(sqlWithoutComments).toMatch(
      /revoke\s+all\s+on\s+table\s+public\.data_scope_memberships\s+from\s+public,\s*anon\s*;/i,
    );
    expect(sqlWithoutComments).toMatch(
      /grant\s+select\s+on\s+table\s+public\.data_scopes\s+to\s+service_role\s*;/i,
    );
    expect(sqlWithoutComments).toMatch(
      /grant\s+select\s+on\s+table\s+public\.data_scope_memberships\s+to\s+service_role\s*;/i,
    );

    // Must not grant any write privilege or grant to anon/public/authenticated
    expect(sqlWithoutComments).not.toMatch(/\b(insert|update|delete|truncate|drop|alter|create)\b/i);
    expect(sqlWithoutComments).not.toMatch(/grant\s+[\s\S]*?\bto\s+(?:public|anon|authenticated)\b/i);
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
