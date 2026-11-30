import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migration = read(
  "supabase/migrations/20261004140000_admissions_deleted_leads_archive.sql",
);
const historyMigration = read(
  "supabase/migrations/20261201040000_admissions_lead_deletion_history_notify.sql",
);
const hardeningMigration = read(
  "supabase/migrations/20261201044500_admissions_lead_deletion_p0_hardening.sql",
);
const reasonMigration = read(
  "supabase/migrations/20261016120000_admissions_lead_archive_reason_and_ops_filters.sql",
);
const restoreOwnerMigration = read(
  "supabase/migrations/20261016130000_admissions_lead_restore_owner_validation.sql",
);
const archiveGuardMigration = read(
  "supabase/migrations/20261016140000_admissions_lead_archive_field_guard.sql",
);
const service = read("src/server/services/admissions/leads.ts");
const followups = read("src/server/services/admissions/lead-followups.ts");
const tasks = read("src/server/services/admissions/crm-tasks.ts");
const calls = read("src/server/services/admissions/lead-calls.ts");
const workQueue = read("src/server/services/admissions/work-queue.ts");
const reporting = read("src/server/services/admissions/reporting/index.ts");
const actions = read("src/server/actions/admissions-leads.ts");
const workspace = read("src/components/admissions/leads-workspace.tsx");
const moreMenu = read("src/components/admissions/lead-row-more-menu.tsx");
const deleteDialog = read("src/components/admissions/lead-delete-dialog.tsx");
const notifyOps = read("src/server/services/notifications/lead-operational-notifications.ts");
const gsaPage = read("src/app/(protected)/super-admin/deleted-leads/page.tsx");
const trashPage = read("src/app/(protected)/super-admin/data-protection/trash/page.tsx");
const trashWorkspace = read("src/components/super-admin/data-protection-trash-workspace.tsx");
const centralizedTrash = read(
  "src/server/services/data-protection/centralized-trash.ts",
);
const gsaNav = read("src/lib/navigation/global-super-admin-links.ts");
const validation = read("src/lib/validation/admissions.ts");
const updateLeadSchemaSlice = validation.slice(
  validation.indexOf("admissionLeadUpdateSchema"),
  validation.indexOf("admissionLeadUpdateSchema") + 800,
);

describe("admissions lead delete archive", () => {
  it("adds soft-delete columns and Super Admin retention table", () => {
    expect(migration).toContain("deleted_at");
    expect(migration).toContain("admission_deleted_leads");
    expect(migration).toContain("is_global_super_admin");
    expect(migration).toContain("is_admissions_leads_writer");
  });

  it("adds optional deletion_reason without inventing archived_at", () => {
    expect(reasonMigration).toContain("deletion_reason");
    expect(reasonMigration).not.toMatch(/\badd column if not exists archived_at\b/);
    expect(validation).toContain("ADMISSION_LEAD_ARCHIVE_REASONS");
    expect(validation).toContain("admissionLeadBulkDeleteSchema");
  });

  it("archives through canonical RPC with RPC-atomic audit and notifications", () => {
    expect(service).toContain("export async function deleteLeads");
    expect(service).toContain('rpc("archive_admission_lead"');
    expect(service).toContain('rpc("archive_admission_leads_bulk"');
    expect(service).toContain("p_reason_code");
    expect(service).toContain("p_reason_notes");
    expect(service).toContain("p_bulk_operation_id");
    expect(service).not.toContain("p_deletion_reason");
    expect(service).toContain("processLeadDeletionNotifyIntents");
    expect(service).not.toContain('audit(ctx.session, "LEAD_DELETED"');
    expect(service).toContain("bulkOperationId");
    expect(service).toContain("ADMISSION_LEAD_DELETE_RPC_CHUNK");
    expect(service).toContain('.is("deleted_at", null)');
    expect(service).toContain("listDeletedLeadsForSuperAdmin");
    expect(service).toContain("requireGlobalSuperAdmin");
    expect(historyMigration).toContain("admission_lead_deletion_events");
    const bulkPerfMigration = read(
      "supabase/migrations/20261201060000_admissions_lead_bulk_archive_perf.sql",
    );
    const bulkSetbasedMigration = read(
      "supabase/migrations/20261201061500_admissions_lead_bulk_archive_setbased.sql",
    );
    expect(bulkPerfMigration).toContain("archive_admission_leads_bulk");
    expect(bulkPerfMigration).toContain("admission_lead_deletion_jobs");
    expect(bulkSetbasedMigration).toContain("tmp_bulk_archive_leads");
    expect(bulkSetbasedMigration).toContain("Set-based bounded bulk soft-delete");
    expect(deleteDialog).toContain("ADMISSION_LEAD_DELETE_RPC_CHUNK");
    expect(deleteDialog).toContain("Download failure report");
    expect(historyMigration).toContain("LEAD_DELETED");
    expect(hardeningMigration).toContain("admission_lead_deletion_notify_intents");
    expect(hardeningMigration).toContain("admission_lead_deletion_events_select_admin");
    expect(hardeningMigration).toContain(
      "grant execute on function public.archive_admission_lead(uuid, text, text, uuid) to authenticated",
    );
    expect(hardeningMigration).toContain("drop function if exists public.archive_admission_lead(uuid, text)");
    expect(notifyOps).toContain("processLeadDeletionNotifyIntents");
    expect(notifyOps).toMatch(/deletedCount >= 1/);
  });

  it("guards archive fields from direct authenticated mutation", () => {
    expect(archiveGuardMigration).toContain("admission_leads_guard_archive_fields");
    expect(archiveGuardMigration).toContain("admissions_is_client_write");
    expect(archiveGuardMigration).toContain("deleted_at");
    expect(archiveGuardMigration).toContain("deleted_by");
    expect(archiveGuardMigration).toContain("deletion_reason");
    expect(archiveGuardMigration).toContain("create or replace function public.archive_admission_lead");
    expect(archiveGuardMigration).toContain("is_admissions_lead_ops_manager");
    expect(archiveGuardMigration).toContain("You can only archive leads assigned to you.");
    expect(archiveGuardMigration).toContain("cannot be archived from the Lead List.");
    expect(archiveGuardMigration).toContain("security definer");
    expect(archiveGuardMigration).toContain("status = 'CANCELLED'");
    expect(archiveGuardMigration).not.toMatch(/\bdelete from\b/i);
    expect(archiveGuardMigration).not.toMatch(/\btruncate\b/i);
    expect(archiveGuardMigration).toContain(
      "grant execute on function public.archive_admission_lead(uuid, text) to authenticated",
    );
    expect(archiveGuardMigration).not.toMatch(
      /grant execute on function public\.archive_admission_lead[\s\S]*to anon/i,
    );
  });

  it("keeps ordinary lead update schema free of archive fields", () => {
    expect(updateLeadSchemaSlice).not.toContain("deleted_at");
    expect(updateLeadSchemaSlice).not.toContain("deleted_by");
    expect(updateLeadSchemaSlice).not.toContain("deletion_reason");
  });

  it("restores invalid owners as unassigned and does not reactivate cancelled CRM work", () => {
    expect(restoreOwnerMigration).toContain("data_protection_lead_owner_eligible");
    expect(restoreOwnerMigration).toContain("restored unassigned");
    expect(restoreOwnerMigration).toContain("assigned_to_user_id = v_restore_owner");
    expect(restoreOwnerMigration).toContain("next_follow_up_at = null");
    expect(restoreOwnerMigration).toContain("deletion_reason = null");
    expect(restoreOwnerMigration).toContain("Do not reactivate cancelled follow-ups/tasks");
    expect(restoreOwnerMigration).not.toMatch(/update public\.admission_lead_followups[\s\S]*status = 'OPEN'/i);
    expect(restoreOwnerMigration).not.toMatch(/update public\.admission_crm_tasks[\s\S]*status = 'OPEN'/i);
    expect(restoreOwnerMigration).not.toMatch(/\bdelete from\b/i);
    expect(restoreOwnerMigration).not.toMatch(/\btruncate\b/i);
  });

  it("excludes archived leads from operational work queues and KPIs", () => {
    expect(followups).toContain('.is("admission_leads.deleted_at", null)');
    // CRM task work-queue must keep lead-less tasks and drop archived leads without
    // the invalid PostgREST mix `lead_id.is.null,admission_leads.deleted_at.is.null`.
    expect(tasks).not.toMatch(/\.or\(\s*["']lead_id\.is\.null,admission_leads\.deleted_at\.is\.null["']\s*\)/);
    expect(tasks).toContain("isWorkQueueTaskLeadVisible");
    expect(tasks).toContain('.is("admission_leads.deleted_at", null)');
    expect(tasks).toContain('.is("lead_id", null)');
    expect(calls).toContain('.is("admission_leads.deleted_at", null)');
    expect(workQueue).toContain('.is("deleted_at", null)');
    expect(reporting).toContain('.is("deleted_at", null)');
    expect(actions).toContain('revalidatePath("/admissions/work")');
  });

  it("requires deletion reason and exposes delete actions", () => {
    expect(actions).toContain("deleteLeadAction");
    expect(actions).toContain("bulkDeleteLeadsAction");
    expect(actions).toContain("/admissions/deleted-leads");
    expect(actions).toContain("/super-admin/deleted-leads");
    expect(actions).toContain("Lead deleted");
    expect(validation).toContain("admissionLeadBulkDeleteSchema");
    expect(validation).toContain("Duplicate lead");
    expect(validation).toContain("ADMISSION_LEAD_DELETE_MAX_SELECTION");
    expect(validation).toContain("admissionLeadDeleteSelectionLimitMessage");
    expect(validation).toMatch(/reason:\s*z\.enum\(ADMISSION_LEAD_ARCHIVE_REASONS\)/);
    expect(validation).not.toMatch(/reason:\s*z\.enum\(ADMISSION_LEAD_ARCHIVE_REASONS\)\.optional/);
  });

  it("wires Command Desk Delete UI and Super Admin trash page", () => {
    expect(workspace).toContain("LeadDeleteDialog");
    expect(workspace).toContain("handleBulkDeleteOpen");
    expect(workspace).toContain("Delete selected leads");
    expect(moreMenu).toContain("LeadDeleteDialog");
    expect(moreMenu).toContain("Delete");
    expect(deleteDialog).toContain("recoverable deletion");
    expect(deleteDialog).toContain("Reason (required)");
    expect(gsaNav).toContain("/super-admin/data-protection/trash");
    expect(gsaPage).toContain("/super-admin/data-protection/trash");
    expect(trashPage).toContain("listCentralizedTrash");
    expect(trashPage).toContain("guardCanonicalGlobalSuperAdminRoute");
    expect(trashPage).toContain("Trash & Recovery");
    expect(trashWorkspace).toContain("Archived");
    expect(trashWorkspace).toContain("deletionReason");
    expect(centralizedTrash).toContain("requireCanonicalGlobalSuperAdmin");
    expect(centralizedTrash).toContain("listDeletedLeadsForDataProtection");
    expect(centralizedTrash).toContain("isRecoverableTrashEntityType");
    expect(centralizedTrash).toContain("rejectUnsupportedEntity");
  });
});
