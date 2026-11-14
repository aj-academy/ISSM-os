import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string) =>
  readFileSync(path.resolve(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");

describe("Website intake permission matrix (lead-create path)", () => {
  const websiteApi = read("src/server/services/admissions/providers/website-api.ts");
  const integrations = read("src/server/services/admissions/integrations.ts");
  const leadIntake = read("src/server/services/admissions/lead-intake.ts");
  const engine = read("src/server/services/admissions/intake/engine.ts");
  const assignmentCore = read("src/server/services/admissions/lead-assignment-core.ts");
  const staffFoundation = read(
    "supabase/migrations/20260916200000_admissions_access_foundation.sql",
  );
  const integrationsSelect = read(
    "supabase/migrations/20261112153000_admissions_integrations_service_role_select.sql",
  );

  it("authorizes Website leads via path institution + WEBSITE_API + timing-safe key", () => {
    expect(websiteApi).toContain('provider: "WEBSITE_API"');
    expect(websiteApi).toContain("loadIntegrationForWebhook");
    expect(websiteApi).toContain("safeTimingEqual(input.apiKey, expected)");
    expect(websiteApi).toContain("loadIntegrationSecrets(input.institutionId, integration.id)");
  });

  it("service-role integration loader always filters institution_id + enabled provider", () => {
    const start = integrations.indexOf("export async function loadIntegrationForWebhook");
    const body = integrations.slice(start, start + 800);
    expect(body).toContain("createServiceRoleClient()");
    expect(body).toContain('.eq("institution_id", input.institutionId)');
    expect(body).toContain('.eq("provider", input.provider)');
    expect(body).toContain('.eq("enabled", true)');
  });

  it("session assignment helpers remain institution-scoped (authenticated CRM path)", () => {
    expect(assignmentCore).toContain('.from("admissions_staff_memberships")');
    expect(assignmentCore).toContain('.eq("institution_id", institutionId)');
    expect(assignmentCore).toContain('.eq("status", "ACTIVE")');
    expect(assignmentCore).toContain("ASSIGNMENT_ELIGIBLE_ROLE_CODES");
  });

  it("service-role intake resolve/timeline use institution-checked RPCs not broad table grants", () => {
    expect(leadIntake).toContain('rpc("admissions_resolve_intake_assignee"');
    expect(leadIntake).toContain('rpc("admissions_record_intake_crm_event"');
    expect(leadIntake).toContain('rpc("admissions_intake_assign_lead_once"');
    expect(leadIntake).not.toContain('.from("admissions_staff_memberships")');
    expect(leadIntake).not.toContain('.from("admission_lead_assignment_settings")');
    expect(leadIntake).not.toContain('.from("admission_lead_crm_events")');
  });

  it("assignment failures are non-fatal after lead create", () => {
    expect(engine).toContain("Intake assignment failed (lead still created)");
    expect(engine).toContain("assignCreatedLead");
    expect(engine).toContain('result: "CREATED"');
  });

  it("records LEAD_ASSIGNED CRM timeline only when intake assignment succeeded", () => {
    expect(engine).toContain('"LEAD_ASSIGNED"');
    expect(engine).toContain("assignment.assignedToUserId");
  });

  it("staff memberships keep FORCE RLS and no anon grants in foundation", () => {
    expect(staffFoundation).toContain(
      "alter table public.admissions_staff_memberships force row level security;",
    );
    expect(staffFoundation).toContain(
      "revoke all on table public.admissions_staff_memberships from public, anon, authenticated;",
    );
    expect(staffFoundation).toContain(
      "grant select, insert, update on table public.admissions_staff_memberships to authenticated;",
    );
    expect(staffFoundation).not.toMatch(
      /grant\s+select[\s\S]*admissions_staff_memberships[\s\S]*service_role/i,
    );
  });

  it("does not re-grant secrets or broaden integrations beyond SELECT in the 404 fix migration", () => {
    const executable = integrationsSelect
      .split(/\r?\n/)
      .filter((line) => !line.trimStart().startsWith("--"))
      .join("\n");
    expect(executable).toContain(
      "grant select on table public.admission_integrations to service_role;",
    );
    expect(executable).not.toMatch(/admission_integration_secrets/i);
    expect(executable).not.toMatch(/grant\s+insert\b/i);
    expect(executable).not.toMatch(/admissions_staff_memberships/i);
  });

  it("programme resolution for Website codes uses institution-scoped programmes reads", () => {
    expect(leadIntake).toContain('.from("programmes")');
    expect(leadIntake).toContain('.eq("institution_id", institutionId)');
  });
});
