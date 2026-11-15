import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(path.resolve(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");

const executable = (sql: string) =>
  sql
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");

describe("Intake assignment + CRM timeline RPC migration", () => {
  const sql = read(
    "supabase/migrations/20261112160000_admissions_intake_assignment_crm_timeline_rpcs.sql",
  );
  const body = executable(sql);

  it("creates institution-scoped resolve and CRM timeline SECURITY DEFINER RPCs", () => {
    expect(body).toContain("create or replace function public.admissions_resolve_intake_assignee");
    expect(body).toContain("create or replace function public.admissions_record_intake_crm_event");
    expect(body).toMatch(/security definer/i);
    expect(body).toContain("set search_path = pg_catalog, public");
    expect(body).toMatch(/\bbegin;/i);
    expect(body).toMatch(/\bcommit;/i);
  });

  it("never grants broad service_role table privileges on staff/settings/crm_events", () => {
    expect(body).not.toMatch(
      /grant\s+select\s+on\s+table\s+public\.admissions_staff_memberships\s+to\s+service_role/i,
    );
    expect(body).not.toMatch(
      /grant\s+select\s+on\s+table\s+public\.admission_lead_assignment_settings\s+to\s+service_role/i,
    );
    expect(body).not.toMatch(
      /grant\s+insert\s+on\s+table\s+public\.admission_lead_crm_events\s+to\s+service_role/i,
    );
  });

  it("revokes PUBLIC/anon/authenticated execute then grants service_role only on intake RPCs", () => {
    expect(body).toContain(
      "revoke all on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)\n  from public, anon, authenticated;",
    );
    expect(body).toContain(
      "grant execute on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)\n  to service_role;",
    );
    expect(body).toContain(
      "revoke all on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)\n  from public, anon, authenticated;",
    );
    expect(body).toContain(
      "grant execute on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)\n  to service_role;",
    );
  });

  it("re-locks assign-once PUBLIC access and keeps round-robin service_role EXECUTE (expand)", () => {
    expect(body).toContain(
      "revoke all on function public.admissions_intake_assign_lead_once(uuid, uuid, uuid, text, text, text)\n  from public, anon, authenticated;",
    );
    expect(body).toContain(
      "grant execute on function public.admissions_intake_assign_lead_once(",
    );
    // Expand must NOT revoke service_role from round-robin (Production main still calls it).
    expect(body).not.toMatch(
      /revoke\s+all\s+on\s+function\s+public\.admissions_next_round_robin_assignee_intake\(uuid,\s*uuid\[\]\)\s+from\s+public,\s*anon,\s*authenticated,\s*service_role/i,
    );
    expect(body).toContain(
      "revoke all on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])\n  from public, anon, authenticated;",
    );
    expect(body).toContain(
      "grant execute on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])\n  to service_role;",
    );
  });

  it("resolve RPC filters staff by institution + ACTIVE eligible roles", () => {
    expect(body).toContain("m.institution_id = p_institution_id");
    expect(body).toContain("m.status = 'ACTIVE'");
    expect(body).toContain("'ADMISSIONS_ADMIN', 'ADMISSIONS_MANAGER', 'COUNSELLOR'");
    expect(body).toContain("u.status = 'ACTIVE'");
  });

  it("CRM timeline RPC verifies lead institution and whitelists intake event types", () => {
    expect(body).toContain("l.institution_id = p_institution_id");
    expect(body).toContain("'LEAD_CREATED_FROM_INTEGRATION'");
    expect(body).toContain("'LEAD_IMPORTED'");
    expect(body).toContain("'INTEGRATION_DUPLICATE'");
    expect(body).toContain("'LEAD_ASSIGNED'");
    expect(body).toContain("unsupported intake CRM event type");
  });

  it("does not re-touch secret tables or integrations SELECT", () => {
    expect(body).not.toMatch(/admission_integration_secrets/i);
    expect(body).not.toMatch(/admission_integrations/i);
  });

  it("grants execute on existing assign-once RPC for service_role", () => {
    expect(body).toContain(
      "grant execute on function public.admissions_intake_assign_lead_once(",
    );
  });
});
