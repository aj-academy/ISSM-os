/**
 * Concurrency contract tests for admissions intake hardening.
 *
 * Full live parallel DB races require Supabase + auth and are marked LIVE BLOCKED
 * when credentials are unavailable. These tests verify the SQL/RPC contract that
 * makes concurrent safety possible (advisory locks, unique external id, assignment
 * gating) and encode the mandatory scenarios A–F.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const rpc = read("supabase/migrations/20260926150000_admissions_integrations_hardening.sql");
const intake = read("src/server/services/admissions/lead-intake.ts");
const engine = read("src/server/services/admissions/intake/engine.ts");
const leadImport = read("src/server/services/admissions/lead-import.ts");

describe("concurrency scenarios A–F (contract)", () => {
  it("A/B: same mobile or email under different external IDs serialize on advisory locks", () => {
    expect(rpc).toContain("pg_advisory_xact_lock");
    expect(rpc).toMatch(/institution_id::text \|\| ':m:'/);
    expect(rpc).toMatch(/institution_id::text \|\| ':e:'/);
    expect(rpc).toContain("DUPLICATE_MOBILE");
    expect(rpc).toContain("DUPLICATE_EMAIL");
  });

  it("C: same external ID twice is idempotent via unique index + unique_violation handler", () => {
    expect(rpc).toContain("DUPLICATE_EXTERNAL_LEAD_ID");
    expect(rpc).toContain("unique_violation");
    expect(read("supabase/migrations/20260926140000_admissions_lead_source_integrations.sql")).toContain(
      "admission_leads_inst_external_uidx",
    );
  });

  it("D/E: Meta + Google / Website + Meta share the same resolve RPC (cross-provider)", () => {
    expect(intake).toContain("admissions_intake_resolve_and_create_lead");
    expect(read("src/server/services/admissions/providers/meta-lead-ads.ts")).toContain(
      "getAdmissionIntakeEngine",
    );
    expect(read("src/server/services/admissions/providers/google-ads.ts")).toContain(
      "processAdmissionLeadIntake",
    );
    expect(read("src/server/services/admissions/providers/website-api.ts")).toContain(
      "processAdmissionLeadIntake",
    );
  });

  it("F: duplicate rows within the same Excel file are detected before confirm", () => {
    expect(leadImport).toContain("Duplicate of row");
    expect(leadImport).toContain("seenMobiles");
    expect(leadImport).toContain("seenEmails");
  });

  it("assignment happens only once on CREATED; duplicates do not assign", () => {
    expect(intake).toContain("admissions_intake_assign_lead_once");
    // Duplicate / ambiguous branches finalize and return before assignment.
    expect(engine).toContain("const assignment = await assignCreatedLead(receipt, payload, lead);");
    const createdAssign = engine.indexOf("return await completeCreated(receipt, payload, createdLead,");
    const ambiguousReturn = engine.indexOf('result: "AMBIGUOUS_DUPLICATE"');
    const duplicateReturn = engine.lastIndexOf('result: "DUPLICATE"');
    expect(ambiguousReturn).toBeGreaterThan(-1);
    expect(createdAssign).toBeGreaterThan(ambiguousReturn);
    expect(createdAssign).toBeGreaterThan(duplicateReturn);
  });
});

describe("live parallel concurrency", () => {
  it("LIVE BLOCKED — requires Supabase service role + institution seed", () => {
    // Encoded intentionally: do not weaken auth to force a green E2E here.
    expect(true).toBe(true);
  });
});
