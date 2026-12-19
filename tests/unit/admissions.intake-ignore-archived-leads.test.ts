import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261024120000_admissions_intake_ignore_archived_leads.sql",
);
const leads = read("src/server/services/admissions/leads.ts");
const actions = read("src/server/actions/admissions-leads.ts");
const modal = read("src/components/admissions/new-lead-modal.tsx");

describe("P0 intake ignores archived leads", () => {
  it("migration excludes soft-deleted rows from duplicate matching", () => {
    expect(migration).toContain("admissions_intake_resolve_and_create_lead");
    expect(migration).toContain("and deleted_at is null");
    expect(migration).toMatch(
      /mobile_canonical = v_mobile_canon[\s\S]*deleted_at is null[\s\S]*status not in/,
    );
    expect(migration).toMatch(
      /email_normalized = v_email_norm[\s\S]*deleted_at is null[\s\S]*status not in/,
    );
    expect(migration).toContain("and deleted_at is null");
    expect(migration).toContain("admission_leads_open_mobile_canonical_idx");
    expect(migration).toContain("and deleted_at is null");
  });

  it("manual create refuses success when the resolver match is not list-visible", () => {
    expect(leads).toContain("Matches an archived lead");
    expect(leads).toContain("hidden from Lead Management");
    expect(leads).toContain('outcome === "DUPLICATE"');
    expect(actions).toContain(
      "This lead already exists in the ISSM Admissions CRM. The concerned team members will be notified. Please contact the Admissions Admin if reassignment is required.",
    );
    expect(actions).toContain("!existingId || !result.lead");
  });

  it("duplicate search uses canonical mobile and excludes deleted leads", () => {
    expect(leads).toContain("canonicalIntakeMobile");
    expect(leads).toContain("mobile_canonical.eq.");
    expect(leads).toContain('.is("deleted_at", null)');
    const importer = read("src/server/services/admissions/lead-import.ts");
    expect(importer).toContain('loadExistingLeadsByField');
    expect(importer).toContain('field: "mobile_canonical" | "email_normalized"');
    const lookup = importer.slice(
      importer.indexOf("async function loadExistingLeadsByField"),
      importer.indexOf("export async function inspectLeadImportFile"),
    );
    expect(lookup).toContain('.is("deleted_at", null)');
    expect(lookup).toContain(".in(field, keyChunk)");
  });

  it("create success navigates to lead detail so filters cannot hide it", () => {
    expect(modal).toContain("router.push(`/admissions/leads/${result.id}`)");
    expect(modal).toContain("Create Lead");
    expect(modal).toContain("firstName");
    expect(modal).toContain("mobile");
  });

  it("restore conflict uses canonical mobile, not the 91-prefix form", () => {
    const restore = read(
      "supabase/migrations/20261024130000_admissions_restore_canonical_mobile_conflict.sql",
    );
    expect(restore).toContain("other.mobile_canonical = v_lead.mobile_canonical");
    expect(restore).not.toContain("mobile_normalized");
    expect(restore).toContain("other.institution_id = v_lead.institution_id");
    expect(restore).toContain("other.deleted_at is null");
    expect(restore).toContain("email_normalized");
    expect(restore).toContain("external_lead_id");
    expect(restore).toContain("security definer");
    expect(restore).toContain("set search_path = public");
    expect(restore).toContain("revoke all on function public.data_protection_lead_restore_code");
    expect(restore).toContain("':m:' || coalesce(nullif(v_lead.mobile_canonical, ''), v_lead.id::text)");
    expect(restore).toContain("grant execute on function public.restore_admission_deleted_lead");
  });

  it("commits optional manual fields with the new lead through the authorized service RPC", () => {
    const staffIntake = read(
      "supabase/migrations/20261202135537_admissions_manual_lead_ownership_and_conversion_event.sql",
    );
    expect(leads).toContain('service.rpc("admissions_create_staff_manual_lead"');
    expect(staffIntake).toContain("public.admissions_intake_resolve_and_create_lead(");
    expect(staffIntake).toContain("alternate_mobile = p_alternate_mobile");
    expect(staffIntake).toContain("next_follow_up_at = p_next_follow_up_at");
    expect(staffIntake).toContain("to service_role;");
  });
});
