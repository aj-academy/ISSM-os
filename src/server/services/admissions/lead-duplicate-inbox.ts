/**
 * College Duplicate Inbox — vendor/import/integration submissions that matched
 * an existing canonical lead. Never returns CRM internals to vendors.
 */
import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { writeAuditLog } from "@/server/audit/write-audit";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { admissionLeadDisplayName, admissionLeadSourceLabel } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) throw new AppError("INTERNAL_ERROR");
}

function assertCanViewDuplicateInbox(ctx: AdmissionsAccessContext) {
  if (!ctx.canManageLeadOps && !ctx.canManageLeadSources) {
    throw new AppError("FORBIDDEN", "Duplicate Inbox is available to Admissions ops managers.");
  }
}

export type DuplicateInboxStatus = "AUTO_MATCHED" | "NEEDS_REVIEW" | "RESOLVED" | "NOT_DUPLICATE";
export type DuplicateInboxType = "IMPORT" | "INTEGRATION" | "VENDOR" | "WITHIN_FILE" | "OTHER";

export type RecordDuplicateSubmissionInput = {
  institutionId: string;
  status?: DuplicateInboxStatus;
  duplicateType: DuplicateInboxType;
  matchReason?: string | null;
  incomingFirstName?: string | null;
  incomingLastName?: string | null;
  incomingMobile?: string | null;
  incomingEmail?: string | null;
  sourceCode?: string | null;
  sourceId?: string | null;
  vendorLabel?: string | null;
  importBatchId?: string | null;
  importRowId?: string | null;
  intakeEventId?: string | null;
  existingLeadId?: string | null;
  attributionId?: string | null;
  receivedAt?: string | null;
};

/** Idempotent insert for inbox rows (unique on import_row_id / intake_event_id). */
export async function recordDuplicateSubmission(input: RecordDuplicateSubmissionInput) {
  requireConfigured();
  // Service role: intake/import engines write inbox rows without a browser session.
  const supabase = createServiceRoleClient();
  const payload = {
    institution_id: input.institutionId,
    status: input.status ?? (input.existingLeadId ? "AUTO_MATCHED" : "NEEDS_REVIEW"),
    duplicate_type: input.duplicateType,
    match_reason: input.matchReason ?? null,
    incoming_first_name: input.incomingFirstName ?? null,
    incoming_last_name: input.incomingLastName ?? null,
    incoming_mobile: input.incomingMobile ?? null,
    incoming_email: input.incomingEmail ?? null,
    source_code: input.sourceCode ?? null,
    source_id: input.sourceId ?? null,
    vendor_label: input.vendorLabel ?? null,
    import_batch_id: input.importBatchId ?? null,
    import_row_id: input.importRowId ?? null,
    intake_event_id: input.intakeEventId ?? null,
    existing_lead_id: input.existingLeadId ?? null,
    attribution_id: input.attributionId ?? null,
    received_at: input.receivedAt ?? new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("admission_lead_duplicate_submissions")
    .insert(payload)
    .select("id")
    .maybeSingle();
  if (error) {
    // Unique violation = already recorded (import_row_id / intake_event_id).
    if (error.code === "23505") return { id: null as string | null, created: false };
    throw new AppError("INTERNAL_ERROR");
  }
  return { id: (data?.id as string | undefined) ?? null, created: Boolean(data?.id) };
}

export type DuplicateInboxListQuery = {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: string;
  duplicateType?: string;
  sourceCode?: string;
  from?: string;
  to?: string;
  importBatchId?: string;
};

export type DuplicateInboxListItem = {
  id: string;
  status: DuplicateInboxStatus;
  duplicate_type: DuplicateInboxType;
  match_reason: string | null;
  incoming_first_name: string | null;
  incoming_last_name: string | null;
  incoming_mobile: string | null;
  incoming_email: string | null;
  source_code: string | null;
  vendor_label: string | null;
  import_batch_id: string | null;
  intake_event_id: string | null;
  existing_lead_id: string | null;
  received_at: string;
  existing_lead_number: string | null;
  existing_lead_name: string | null;
  existing_primary_source: string | null;
  existing_owner_name: string | null;
  existing_status: string | null;
};

export async function listDuplicateInbox(input: DuplicateInboxListQuery = {}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanViewDuplicateInbox(ctx);
  const supabase = await createAuthenticatedServerClient();
  const page = Math.max(1, input.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, input.pageSize ?? 25));
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  let query = supabase
    .from("admission_lead_duplicate_submissions")
    .select(
      "id, status, duplicate_type, match_reason, incoming_first_name, incoming_last_name, incoming_mobile, incoming_email, source_code, vendor_label, import_batch_id, intake_event_id, existing_lead_id, received_at",
      { count: "exact" },
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .order("received_at", { ascending: false })
    .range(from, to);

  if (input.status && input.status !== "ALL") query = query.eq("status", input.status);
  if (input.duplicateType && input.duplicateType !== "ALL") {
    query = query.eq("duplicate_type", input.duplicateType);
  }
  if (input.sourceCode && input.sourceCode !== "ALL") {
    query = query.eq("source_code", input.sourceCode);
  }
  if (input.importBatchId) query = query.eq("import_batch_id", input.importBatchId);
  if (input.from) query = query.gte("received_at", input.from);
  if (input.to) query = query.lte("received_at", input.to);
  if (input.search?.trim()) {
    const q = `%${input.search.trim()}%`;
    query = query.or(
      `incoming_mobile.ilike.${q},incoming_email.ilike.${q},incoming_first_name.ilike.${q},incoming_last_name.ilike.${q}`,
    );
  }

  const { data, error, count } = await query;
  if (error) throw new AppError("INTERNAL_ERROR");

  const leadIds = [...new Set((data ?? []).map((row) => row.existing_lead_id).filter(Boolean))] as string[];
  const leadMap = new Map<
    string,
    {
      lead_number: string;
      first_name: string;
      middle_name: string | null;
      last_name: string;
      source: string;
      status: string;
      assigned_to_name: string | null;
    }
  >();

  if (leadIds.length > 0) {
    const { data: leads, error: leadError } = await supabase
      .from("admission_leads")
      .select(
        "id, lead_number, first_name, middle_name, last_name, source, status, users!admission_leads_assigned_to_user_id_fkey ( full_name )",
      )
      .eq("institution_id", ctx.session.user.institution_id)
      .is("deleted_at", null)
      .in("id", leadIds);    if (leadError) throw new AppError("INTERNAL_ERROR");
    for (const lead of leads ?? []) {
      const user = Array.isArray(lead.users) ? lead.users[0] : lead.users;
      leadMap.set(lead.id as string, {
        lead_number: lead.lead_number as string,
        first_name: lead.first_name as string,
        middle_name: (lead.middle_name as string | null) ?? null,
        last_name: lead.last_name as string,
        source: lead.source as string,
        status: lead.status as string,
        assigned_to_name: (user as { full_name?: string } | null)?.full_name ?? null,
      });
    }
  }

  const rows: DuplicateInboxListItem[] = (data ?? []).map((row) => {
    const lead = row.existing_lead_id ? leadMap.get(row.existing_lead_id as string) : null;
    return {
      id: row.id as string,
      status: row.status as DuplicateInboxStatus,
      duplicate_type: row.duplicate_type as DuplicateInboxType,
      match_reason: (row.match_reason as string | null) ?? null,
      incoming_first_name: (row.incoming_first_name as string | null) ?? null,
      incoming_last_name: (row.incoming_last_name as string | null) ?? null,
      incoming_mobile: (row.incoming_mobile as string | null) ?? null,
      incoming_email: (row.incoming_email as string | null) ?? null,
      source_code: (row.source_code as string | null) ?? null,
      vendor_label: (row.vendor_label as string | null) ?? null,
      import_batch_id: (row.import_batch_id as string | null) ?? null,
      intake_event_id: (row.intake_event_id as string | null) ?? null,
      existing_lead_id: (row.existing_lead_id as string | null) ?? null,
      received_at: row.received_at as string,
      existing_lead_number: lead?.lead_number ?? null,
      existing_lead_name: lead
        ? admissionLeadDisplayName({
            first_name: lead.first_name,
            middle_name: lead.middle_name,
            last_name: lead.last_name,
          })
        : null,
      existing_primary_source: lead ? admissionLeadSourceLabel(lead.source) : null,
      existing_owner_name: lead?.assigned_to_name ?? null,
      existing_status: lead?.status ?? null,
    };
  });

  return { rows, total: count ?? 0, page, pageSize };
}

export async function countDuplicateInboxQueues() {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanViewDuplicateInbox(ctx);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const startToday = new Date();
  startToday.setUTCHours(0, 0, 0, 0);

  const base = () =>
    supabase
      .from("admission_lead_duplicate_submissions")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId);

  const [all, today, vendor, importDup, integration, needsReview] = await Promise.all([
    base(),
    base().gte("received_at", startToday.toISOString()),
    base().eq("duplicate_type", "VENDOR"),
    base().eq("duplicate_type", "IMPORT"),
    base().eq("duplicate_type", "INTEGRATION"),
    base().eq("status", "NEEDS_REVIEW"),
  ]);

  return {
    TOTAL: all.count ?? 0,
    NEW_TODAY: today.count ?? 0,
    VENDOR: vendor.count ?? 0,
    IMPORT: importDup.count ?? 0,
    INTEGRATION: integration.count ?? 0,
    NEEDS_REVIEW: needsReview.count ?? 0,
  };
}

export async function resolveDuplicateSubmission(input: {
  id: string;
  status: "RESOLVED" | "NOT_DUPLICATE";
  note?: string;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanViewDuplicateInbox(ctx);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_lead_duplicate_submissions")
    .select("id, status, existing_lead_id, duplicate_type, import_batch_id")
    .eq("id", input.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Duplicate submission was not found.");

  const { error } = await supabase
    .from("admission_lead_duplicate_submissions")
    .update({
      status: input.status,
      resolved_at: new Date().toISOString(),
      resolved_by: ctx.session.user.id,
      resolution_note: input.note?.trim() || null,
    })
    .eq("id", input.id)
    .eq("institution_id", ctx.session.user.institution_id);
  if (error) throw new AppError("INTERNAL_ERROR");

  await writeAuditLog({
    institutionId: ctx.session.user.institution_id,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "LEAD_DUPLICATE_RESOLVED",
    entityType: "ADMISSION_LEAD_DUPLICATE_SUBMISSION",
    entityId: input.id,
    before: {
      status: before.status,
      existing_lead_id: before.existing_lead_id,
      duplicate_type: before.duplicate_type,
    },
    after: {
      status: input.status,
      existing_lead_id: before.existing_lead_id,
      duplicate_type: before.duplicate_type,
    },
    reason: input.note?.trim() || null,
    metadata: {
      module: "ADMISSIONS",
      existing_lead_id: before.existing_lead_id,
      import_batch_id: before.import_batch_id,
    },
  });
  return { id: input.id, status: input.status };
}
