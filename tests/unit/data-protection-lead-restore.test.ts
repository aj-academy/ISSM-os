import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseDeletedLeadTrashList,
  parseLeadRestorePreview,
} from "@/lib/data-protection/lead-restore";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261015133000_data_protection_admission_lead_restore.sql",
);
const restoreOwnerMigration = read(
  "supabase/migrations/20261016130000_admissions_lead_restore_owner_validation.sql",
);
const authz = read("src/server/authz/require-user.ts");
const guard = read("src/server/authz/guard-route.ts");
const service = read("src/server/services/data-protection/lead-restore.ts");
const action = read("src/server/actions/data-protection-leads.ts");
const page = read("src/app/(protected)/super-admin/data-protection/trash/page.tsx");
const legacyPage = read("src/app/(protected)/super-admin/deleted-leads/page.tsx");
const nav = read("src/lib/navigation/global-super-admin-links.ts");
const workspace = read("src/components/super-admin/data-protection-trash-workspace.tsx");
const deleteService = read("src/server/services/admissions/leads.ts");

describe("data protection lead restore contract", () => {
  it("authorizes only the canonical GLOBAL_SUPER_ADMIN role", () => {
    expect(migration).toContain("r.code = 'GLOBAL_SUPER_ADMIN'");
    expect(migration).not.toContain("r.code in ('GLOBAL_SUPER_ADMIN', 'SUPER_ADMIN')");
    expect(migration).not.toMatch(/create or replace function public\.is_global_super_admin/i);
    expect(authz).toContain("export async function requireCanonicalGlobalSuperAdmin");
    expect(authz).toContain('session.roles.includes("GLOBAL_SUPER_ADMIN")');
    expect(guard).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(page).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(service).toContain("requireCanonicalGlobalSuperAdmin");
    expect(service).not.toContain("isGlobalSuperAdminRole");
  });

  it("keeps restore helpers off anon and public", () => {
    expect(migration).toContain(
      "revoke all on function public.is_canonical_global_super_admin() from public, anon, authenticated",
    );
    expect(migration).toContain(
      "revoke all on function public.data_protection_lead_restore_code(uuid)",
    );
    expect(migration).toContain(
      "revoke all on function public.data_protection_write_lead_audit(uuid, uuid, text, text, text, text)",
    );
    expect(migration).toContain(
      "grant execute on function public.restore_admission_deleted_lead(uuid, text, text) to authenticated",
    );
    expect(migration).not.toMatch(/grant execute on function public\.restore_admission_deleted_lead[\s\S]*to anon/i);
    expect(migration).not.toMatch(/grant (insert|update|delete) on table public\.audit_logs/i);
  });

  it("restores the original row without side effects", () => {
    expect(migration).toContain("for update");
    expect(migration).toContain("pg_advisory_xact_lock");
    expect(migration).toContain("set_config('issm.suppress_lead_domain_events', 'on', true)");
    expect(migration).toContain("deleted_at = null");
    expect(migration).toContain("LEAD_RESTORED");
    expect(migration).toContain("LEAD_RESTORE_REJECTED");
    expect(migration).not.toContain("delete from public.admission_deleted_leads");
    expect(migration).not.toContain("delete from public.audit_logs");
    expect(migration).not.toMatch(/insert into public\.admission_applications/i);
    expect(migration).not.toMatch(/insert into public\.student_profiles/i);
    expect(migration).not.toMatch(/insert into public\.admission_communication_jobs/i);
    expect(migration).not.toMatch(/insert into public\.admission_domain_events/i);
    expect(migration).not.toContain("p_campus_id");
    expect(migration).toContain("p_lead_id uuid");
    expect(migration).toContain("p_confirm_lead_number text");
    expect(service).not.toMatch(/whatsapp|sendEmail|nodemailer/i);
    expect(action).not.toMatch(/whatsapp|sendEmail/i);
  });

  it("returns the required result codes and confirmation check", () => {
    for (const code of [
      "ELIGIBLE",
      "ALREADY_RESTORED",
      "DEPENDENCY_CONFLICT",
      "DUPLICATE_CONFLICT",
      "NOT_AUTHORIZED",
      "NOT_FOUND",
      "RESTORE_FAILED",
      "RESTORED",
    ]) {
      expect(migration).toContain(`'${code}'`);
    }
    expect(migration).toContain("p_confirm_lead_number");
    expect(migration).toContain("idempotent");
    expect(migration).toContain(
      "v_status = 'ALL' and restore_code is distinct from 'ALREADY_RESTORED'",
    );
  });

  it("places Deleted Leads in Data Protection and keeps the old URL", () => {
    expect(nav).toContain('group: "Data Protection"');
    expect(nav).toContain('href: "/super-admin/data-protection/trash"');
    expect(nav).toContain('label: "Trash & Recovery"');
    expect(nav).not.toContain("/super-admin/deleted-leads");
    expect(legacyPage).toContain('redirect("/super-admin/data-protection/trash")');
    expect(workspace).toContain("DataTableSearch");
    expect(workspace).toContain("TableHeaderFilter");
    expect(workspace).toContain("Recovery");
    expect(workspace).toContain("Filters");
    expect(workspace).toContain("No deleted records");
    expect(workspace).toContain("Campus filtering is not available");
    expect(workspace).toContain("Restore lead");
    expect(workspace).toContain("Type");
    expect(workspace).toContain("DataProtectionSummaryStrip");
    expect(page).not.toContain("Permanent deletion is not available");
  });

  it("does not replace the existing lead soft-delete path", () => {
    expect(deleteService).toContain("export async function deleteLeads");
    expect(deleteService).toContain('rpc("archive_admission_lead"');
    expect(deleteService).toContain("LEAD_DELETED");
  });

  it("clears invalid restore owners to unassigned without resurrecting CRM work", () => {
    expect(restoreOwnerMigration).toContain("create or replace function public.restore_admission_deleted_lead");
    expect(restoreOwnerMigration).toContain("data_protection_lead_owner_eligible");
    expect(restoreOwnerMigration).toContain("Previous owner inactive or ineligible; restored unassigned.");
    expect(restoreOwnerMigration).toContain("ownerCleared");
    expect(restoreOwnerMigration).toContain("is_canonical_global_super_admin");
    expect(restoreOwnerMigration).not.toMatch(/status = 'OPEN'/i);
  });
});

describe("lead restore payload parsing", () => {
  it("hides lead details when the caller is not authorized", () => {
    const parsed = parseLeadRestorePreview({
      code: "NOT_AUTHORIZED",
      displayName: "Hidden",
      leadNumber: "ISSM-LEAD-2026-000001",
    });
    expect(parsed.code).toBe("NOT_AUTHORIZED");
    expect(parsed.displayName).toBeNull();
    expect(parsed.leadNumber).toBeNull();
  });

  it("keeps an eligible preview and an idempotent restore result", () => {
    const preview = parseLeadRestorePreview({
      code: "ELIGIBLE",
      leadId: "11111111-1111-4111-8111-111111111111",
      leadNumber: "ISSM-LEAD-2026-000010",
      displayName: "Asha Rao",
      institutionName: "ISSM",
      source: "WALK_IN",
      deletionReason: null,
      dependencies: { followups: 2, calls: 1, activityEvents: 3, communicationJobs: 0, reminders: 0 },
      warnings: [],
      expectedOutcome: "The original lead will return to the active CRM.",
      audit: [{ at: "2026-10-15T00:00:00.000Z", action: "LEAD_DELETED", result: null, role: "COUNSELLOR" }],
    });
    expect(preview.displayName).toBe("Asha Rao");
    expect(preview.dependencies.followups).toBe(2);
    expect(preview.campusSupported).toBe(false);

    const restored = parseLeadRestorePreview({
      code: "ALREADY_RESTORED",
      leadId: preview.leadId,
      idempotent: true,
    });
    expect(restored.idempotent).toBe(true);
    expect(restored.code).toBe("ALREADY_RESTORED");
  });

  it("drops trash rows when the caller is not authorized", () => {
    const list = parseDeletedLeadTrashList({
      code: "NOT_AUTHORIZED",
      items: [{ leadId: "x", displayName: "Hidden" }],
      summary: { totalDeleted: 4, eligible: 1, recentlyDeleted: 1, restored: 1, conflicts: 2 },
    });
    expect(list.code).toBe("NOT_AUTHORIZED");
    expect(list.items).toEqual([]);
    expect(list.summary.conflicts).toBe(2);
  });
});
