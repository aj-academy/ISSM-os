import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const service = read("src/server/services/admissions/lead-calls.ts");
const actions = read("src/server/actions/admissions-crm.ts");
const migration = read("supabase/migrations/20260926120100_admissions_crm_operations.sql");
const validation = read("src/lib/validation/admissions.ts");

describe("admissions CRM call logging contracts", () => {
  it("logs calls against the real admission_lead_calls table with no telephony integration", () => {
    expect(service).toContain("export async function logCall");
    expect(service).toContain('.from("admission_lead_calls")');
    expect(service).not.toMatch(/twilio|exotel|telephony|dial(?!og)/i);
  });

  it("requires CRM writer authz and resolves the lead's institution", () => {
    expect(service).toContain("requireAdmissionsCrmWriter");
    expect(service).toContain("resolveInstitutionId");
  });

  it("requires follow-up due time for CALLBACK_REQUESTED / FOLLOW_UP_REQUIRED and optional opt-in for others", () => {
    expect(service).toContain("createFollowupAfterCall");
    expect(migration).toContain("CALLBACK_REQUESTED");
    expect(validation).toContain('path: ["followupDueAt"]');
    expect(validation).toContain('outcome === "CALLBACK_REQUESTED"');
    expect(validation).toContain('outcome === "FOLLOW_UP_REQUIRED"');
  });

  it("creates a follow-up when opted in or CALLBACK_REQUESTED / FOLLOW_UP_REQUIRED with a due time", () => {
    expect(service).toContain("data.outcome === \"CALLBACK_REQUESTED\"");
    expect(service).toContain("data.outcome === \"FOLLOW_UP_REQUIRED\"");
    expect(service).toContain("createScheduledFollowup");
  });

  it("advances NEW → CONTACTED on CONNECTED or INTERESTED outcomes", () => {
    expect(service).toContain('data.outcome === "CONNECTED" || data.outcome === "INTERESTED"');
    expect(service).toContain('status: "CONTACTED"');
    expect(service).toContain("STATUS_CHANGED");
  });

  it("lists calls for a lead and supports scoped (mine/team) filters", () => {
    expect(service).toContain("export async function listCallsForLead");
    expect(service).toContain("export async function listCalls");
    expect(service).toContain("canManageLeadOps");
    expect(service).toContain("admissionCallsListQuerySchema");
    expect(service).toContain("buildCallsSummary");
  });

  it("wires the log-call server action", () => {
    expect(actions).toContain("logCallAction");
    expect(actions).toContain("logCall(");
  });

  it("does not hard-delete calls", () => {
    expect(service).not.toMatch(/(?:supabase|\.from\([^)]*\))[^;]*\.delete\(/);
  });
});
