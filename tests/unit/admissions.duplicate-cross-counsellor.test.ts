import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("institution-wide lead duplicate detection (cross-counsellor)", () => {
  const leads = read("src/server/services/admissions/leads.ts");
  const actions = read("src/server/actions/admissions-leads.ts");
  const modal = read("src/components/admissions/new-lead-modal.tsx");
  const rpc = read(
    "supabase/migrations/20261024120000_admissions_intake_ignore_archived_leads.sql",
  );

  it("create path uses institution-wide SECURITY DEFINER resolver", () => {
    const manualCreate = read(
      "supabase/migrations/20261202045504_admissions_manual_lead_ownership_and_conversion_event.sql",
    );
    expect(leads).toContain('rpc("admissions_create_staff_manual_lead"');
    expect(manualCreate).toContain("public.admissions_intake_resolve_and_create_lead(");
    expect(leads).toContain("createServiceRoleClient");
    expect(rpc).toContain("security definer");
    expect(rpc).toContain("mobile_canonical = v_mobile_canon");
    expect(rpc).toContain("deleted_at is null");
    expect(rpc).toContain("status not in ('CLOSED', 'NOT_INTERESTED')");
  });

  it("pre-check search finds institution matches then redacts inaccessible rows", () => {
    const fnStart = leads.indexOf("export async function searchLeadDuplicates");
    const fnEnd = leads.indexOf("export async function createLead", fnStart);
    const fn = leads.slice(fnStart, fnEnd);
    expect(fn).toContain("restrictedDuplicateCount");
    expect(fn).toContain("canAccessAssignedLead");
    expect(fn).toContain('select("id, assigned_to_user_id")');
    // Must not keep counsellor-only filter that hid other assignees from the warning.
    expect(fn).not.toContain("isCounsellorLeadScoped(ctx)");
  });

  it("inaccessible duplicates block create without opening the lead", () => {
    expect(leads).toContain("DUPLICATE_RESTRICTED");
    expect(leads).toContain("lead: null");
    expect(actions).toContain(
      "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Please contact the Admissions Admin if reassignment is required.",
    );
  });

  it("new-lead modal warns for restricted matches without open links", () => {
    expect(modal).toContain("restrictedDuplicateCount");
    expect(modal).toContain(
      "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Please contact the Admissions Admin if reassignment is required.",
    );
    expect(modal).not.toContain("outside your assignment");
  });

  it("staff manual duplicates are recorded in Duplicate Inbox without extra PII", () => {
    expect(leads).toContain("recordStaffManualDuplicateAttempt");
    expect(leads).toContain('duplicateType: "OTHER"');
    expect(leads).toContain("STAFF_MANUAL_DUPLICATE:");
    expect(leads).toContain("// Minimal PII: no name/email/mobile of the attempted enquiry.");
  });
});
