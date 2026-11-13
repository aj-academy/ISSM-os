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

const EXPAND =
  "supabase/migrations/20261112160000_admissions_intake_assignment_crm_timeline_rpcs.sql";
const CONTRACT =
  "supabase/migrations/20261113233000_admissions_intake_round_robin_service_role_contract.sql";
const PHASE_A_SECRETS =
  "supabase/migrations/20261111120000_admissions_integration_secrets_service_role_grants.sql";
const PHASE_A_INTEGRATIONS =
  "supabase/migrations/20261112153000_admissions_integrations_service_role_select.sql";
const NEW_APP_INTAKE = "src/server/services/admissions/lead-intake.ts";

describe("Website CRM intake RPC expand → deploy → contract", () => {
  const expand = executable(read(EXPAND));
  const contract = executable(read(CONTRACT));
  const secrets = executable(read(PHASE_A_SECRETS));
  const integrations = executable(read(PHASE_A_INTEGRATIONS));
  // #324 tip intake (new app)
  const newIntake = read(NEW_APP_INTAKE);

  it("Phase A grant migrations remain pure idempotent GRANT-only", () => {
    expect(secrets).toMatch(/grant\s+select,\s*insert,\s*update/i);
    expect(secrets).not.toMatch(/\b(delete|drop|alter|create|revoke)\b/i);
    expect(integrations).toContain(
      "grant select on table public.admission_integrations to service_role;",
    );
    expect(integrations).not.toMatch(/\b(delete|drop|alter|create|revoke|insert|update)\b/i);
  });

  it("expand creates new SECURITY DEFINER RPCs with fixed search_path", () => {
    expect(expand).toContain("create or replace function public.admissions_resolve_intake_assignee");
    expect(expand).toContain("create or replace function public.admissions_record_intake_crm_event");
    expect(expand).toMatch(/security definer/i);
    expect(expand).toContain("set search_path = pg_catalog, public");
  });

  it("expand keeps old Production app compatible (service_role round-robin EXECUTE)", () => {
    // Current Production main path (also still present until #324 tip replaces callers).
    // After expand, service_role must retain EXECUTE on the legacy RPC.
    expect(expand).toContain(
      "grant execute on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])\n  to service_role;",
    );
    expect(expand).toContain(
      "revoke all on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])\n  from public, anon, authenticated;",
    );
    expect(expand).not.toContain(
      "revoke all on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])\n  from public, anon, authenticated, service_role;",
    );
  });

  it("expand makes new #324 app compatible (resolve + record + assign-once)", () => {
    expect(newIntake).toContain('rpc("admissions_resolve_intake_assignee"');
    expect(newIntake).toContain('rpc("admissions_record_intake_crm_event"');
    expect(newIntake).toContain("admissions_intake_assign_lead_once");
    expect(expand).toContain(
      "grant execute on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)\n  to service_role;",
    );
    expect(expand).toContain(
      "grant execute on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)\n  to service_role;",
    );
  });

  it("expand locks new RPCs away from anon/authenticated", () => {
    expect(expand).toContain(
      "revoke all on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)\n  from public, anon, authenticated;",
    );
    expect(expand).toContain(
      "revoke all on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)\n  from public, anon, authenticated;",
    );
    expect(expand).toContain(
      "grant execute on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)\n  to service_role;",
    );
    expect(expand).toContain(
      "grant execute on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)\n  to service_role;",
    );
    expect(expand).not.toContain(
      "grant execute on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)\n  to anon",
    );
    expect(expand).not.toContain(
      "grant execute on function public.admissions_resolve_intake_assignee(uuid, uuid, uuid, uuid)\n  to authenticated",
    );
    expect(expand).not.toContain(
      "grant execute on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)\n  to anon",
    );
    expect(expand).not.toContain(
      "grant execute on function public.admissions_record_intake_crm_event(uuid, uuid, text, text)\n  to authenticated",
    );
  });

  it("contract migrates after expand and only then removes service_role round-robin EXECUTE", () => {
    expect(CONTRACT > EXPAND).toBe(true);
    expect(contract).toContain(
      "revoke all on function public.admissions_next_round_robin_assignee_intake(uuid, uuid[])\n  from public, anon, authenticated, service_role;",
    );
    expect(contract).not.toMatch(/create\s+or\s+replace\s+function/i);
    expect(contract).not.toMatch(/drop\s+function/i);
    expect(contract).not.toMatch(/grant\s+/i);
  });

  it("rollback to previous app remains possible before contract", () => {
    // Before contract: expand still grants service_role on the legacy RPC the old app calls.
    expect(expand).toMatch(
      /grant\s+execute\s+on\s+function\s+public\.admissions_next_round_robin_assignee_intake/,
    );
    // Contract is a separate later file — operator must not apply it until rollback window closes.
    expect(contract).toMatch(/revoke\s+all\s+on\s+function\s+public\.admissions_next_round_robin_assignee_intake/);
  });

  it("expand never broadens table privileges", () => {
    expect(expand).not.toMatch(
      /grant\s+select\s+on\s+table\s+public\.admissions_staff_memberships\s+to\s+service_role/i,
    );
    expect(expand).not.toMatch(
      /grant\s+select\s+on\s+table\s+public\.admission_lead_assignment_settings\s+to\s+service_role/i,
    );
    expect(expand).not.toMatch(
      /grant\s+insert\s+on\s+table\s+public\.admission_lead_crm_events\s+to\s+service_role/i,
    );
  });
});
