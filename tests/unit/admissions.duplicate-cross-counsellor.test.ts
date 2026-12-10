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
      "supabase/migrations/20261202135537_admissions_manual_lead_ownership_and_conversion_event.sql",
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

  it("staff manual duplicates are recorded in Duplicate Inbox with incoming enquiry fields", () => {
    expect(leads).toContain("recordStaffManualDuplicateAttempt");
    expect(leads).toContain('duplicateType: "OTHER"');
    expect(leads).toContain('vendorLabel: "Staff manual"');
    expect(leads).toContain("incomingFirstName: data.firstName");
    expect(leads).toContain("incomingMobile: data.mobile");
    expect(leads).toContain("Staff re-entry matched an existing lead.");
  });

  it("Duplicate Inbox persists recorded_by and scopes non-admin list to self", () => {
    const inbox = read("src/server/services/admissions/lead-duplicate-inbox.ts");
    const page = read("src/app/(protected)/admissions/duplicates/page.tsx");
    const nav = read("src/lib/navigation/module-links.ts");
    const migration = read(
      "supabase/migrations/20261209120000_admissions_duplicate_inbox_recorded_by_scope.sql",
    );
    expect(inbox).toContain("recorded_by: input.actorUserId ?? null");
    expect(inbox).toContain('query.eq("recorded_by", actorUserId)');
    expect(inbox).toContain("isMissingRecordedByColumnError");
    expect(inbox).toContain('buildQuery("vendor_label")');
    expect(inbox).toContain("canManageLeadSources");
    expect(inbox).toContain("canManageLeads");
    expect(page).toContain("canManageLeads");
    expect(page).not.toContain(
      "Duplicate Inbox is available to Admissions ops managers and source managers.",
    );
    expect(nav).toContain("const showDuplicateInbox = isOps");
    expect(migration).toContain("add column if not exists recorded_by");
    expect(migration).toContain("is_admissions_lead_source_manager()");
    expect(migration).toContain("recorded_by = (select auth.uid())");
  });
});
