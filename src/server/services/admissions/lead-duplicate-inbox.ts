/**
 * College Duplicate Inbox — vendor/import/integration submissions that matched
 * an existing canonical lead. Never returns CRM internals to vendors.
 */
import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { writeAuditLog } from "@/server/audit/write-audit";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  createServiceRoleClient,
  isServiceRoleConfigured,
} from "@/server/db/service-role-client";
import {
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { admissionLeadDisplayName, admissionLeadSourceLabel } from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) throw new AppError("INTERNAL_ERROR");
}

/** Any admissions lead worker can open Duplicate Inbox (scoped list below). */
function assertCanViewDuplicateInbox(ctx: AdmissionsAccessContext) {
  if (!ctx.canManageLeads) {
    throw new AppError("FORBIDDEN", "Duplicate Inbox is available to Admissions staff.");
  }
}

/** Resolve / mark reviewed — ops managers and Admissions Admin / GSA only. */
function assertCanResolveDuplicateInbox(ctx: AdmissionsAccessContext) {
  if (!ctx.canManageLeadOps && !ctx.canManageLeadSources) {
    throw new AppError(
      "FORBIDDEN",
      "Only Admissions managers and admins can resolve duplicate submissions.",
    );
  }
}

/** GSA / MODULE_ADMIN / ADMISSIONS_ADMIN see every institution row. */
function canViewAllDuplicateInbox(ctx: AdmissionsAccessContext) {
  return ctx.canManageLeadSources;
}

/** Live may lag behind the recorded_by migration; never crash the inbox on schema lag. */
function isMissingRecordedByColumnError(
  error: { message?: string; code?: string } | null | undefined,
) {
  const message = String(error?.message ?? "").toLowerCase();
  const code = String(error?.code ?? "");
  if (!(code === "42703" || code === "PGRST204" || message.includes("recorded_by"))) {
    return false;
  }
  return (
    message.includes("does not exist") ||
    message.includes("could not find") ||
    message.includes("schema cache") ||
    code === "42703" ||
    code === "PGRST204"
  );
}

const DUPLICATE_INBOX_LIST_COLUMNS =
  "id, status, duplicate_type, match_reason, incoming_first_name, incoming_last_name, incoming_mobile, incoming_email, source_code, vendor_label, import_batch_id, intake_event_id, existing_lead_id, received_at";

type DuplicateInboxActorScopeMode = "recorded_by" | "vendor_label";

type DuplicateInboxActorFilterQuery<T> = {
  eq: (column: "recorded_by" | "vendor_label", value: string) => T;
};

/** Prefer recorded_by; fall back to historical STAFF:<uuid> vendor labels when the column is absent. */
function applyDuplicateInboxActorScope<T extends DuplicateInboxActorFilterQuery<T>>(
  query: T,
  actorUserId: string,
  mode: DuplicateInboxActorScopeMode,
): T {
  if (mode === "recorded_by") {
    return query.eq("recorded_by", actorUserId);
  }
  return query.eq("vendor_label", `STAFF:${actorUserId}`);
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
  /** Authenticated staff actor when known (never trust client-supplied alone). */
  actorUserId?: string | null;
  /** INTERNAL | EXTERNAL | IMPORT — drives recipient-facing copy. */
  origin?: "INTERNAL" | "EXTERNAL" | "IMPORT" | null;
  /** Bulk import rows are summarised at batch finalize. */
  suppressNotification?: boolean;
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
    // Drives user-scoped Duplicate Inbox visibility for non-admin staff.
    recorded_by: input.actorUserId ?? null,
  };

  let insertResult = await supabase
    .from("admission_lead_duplicate_submissions")
    .insert(payload)
    .select("id")
    .maybeSingle();

  // Schema lag: column not on live yet — persist the row without recorded_by.
  if (insertResult.error && isMissingRecordedByColumnError(insertResult.error)) {
    const { recorded_by: _recordedBy, ...legacyPayload } = payload;
    insertResult = await supabase
      .from("admission_lead_duplicate_submissions")
      .insert(legacyPayload)
      .select("id")
      .maybeSingle();
  }

  const { data, error } = insertResult;
  if (error) {
    // Unique violation = already recorded (import_row_id / intake_event_id).
    if (error.code === "23505") return { id: null as string | null, created: false };
    throw new AppError("INTERNAL_ERROR");
  }
  const createdId = (data?.id as string | undefined) ?? null;
  const created = Boolean(createdId);

  // Notify after durable inbox insert so a rejected duplicate insert cannot
  // roll back the operational alert. Never blocks the caller on notify failure.
  if (created && input.existingLeadId) {
    try {
      const { notifyDuplicateLeadDetected } = await import(
        "@/server/services/notifications/lead-operational-notifications"
      );
      await notifyDuplicateLeadDetected({
        institutionId: input.institutionId,
        existingLeadId: input.existingLeadId,
        duplicateSubmissionId: createdId,
        matchReason: input.matchReason,
        sourceCode: input.sourceCode,
        vendorLabel: input.vendorLabel,
        duplicateType: input.duplicateType,
        origin:
          input.origin ??
          (input.duplicateType === "IMPORT"
            ? "IMPORT"
            : input.actorUserId
              ? "INTERNAL"
              : "EXTERNAL"),
        actorUserId: input.actorUserId ?? null,
        intakeEventId: input.intakeEventId,
        importBatchId: input.importBatchId,
        suppressNotification:
          input.suppressNotification === true ||
          input.duplicateType === "IMPORT" ||
          Boolean(input.importBatchId),
      });
    } catch {
      // Operational notify must not fail intake / staff create.
    }
  }

  return { id: createdId, created };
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

export function maskDuplicateMobile(mobile: string | null | undefined): string | null {
  const digits = String(mobile ?? "").replace(/\D+/g, "");
  if (!digits) return null;
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 3)}****${digits.slice(-2)}`;
}

export function maskDuplicateEmail(email: string | null | undefined): string | null {
  const trimmed = String(email ?? "").trim();
  const at = trimmed.indexOf("@");
  if (at <= 0) return trimmed || null;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at);
  const visible = local.slice(0, 1);
  return `${visible}***${domain}`;
}

export function isDuplicateIdentityMismatch(input: {
  incomingFirstName?: string | null;
  incomingLastName?: string | null;
  existingFirstName?: string | null;
  existingLastName?: string | null;
  existingDisplayName?: string | null;
  incomingMobile?: string | null;
  existingMobile?: string | null;
  incomingEmail?: string | null;
  existingEmail?: string | null;
  matchReason?: string | null;
}): boolean {
  if (input.matchReason === "AMBIGUOUS_MOBILE_EMAIL_CONFLICT") {
    return true;
  }
  // Check email-only match with different mobile number (e.g. enquiry 661 scenario)
  if (input.incomingEmail && input.existingEmail) {
    const incMail = String(input.incomingEmail).trim().toLowerCase();
    const exMail = String(input.existingEmail).trim().toLowerCase();
    if (incMail && exMail && incMail === exMail) {
      if (input.incomingMobile && input.existingMobile) {
        const canon = (m: string) => m.replace(/\D+/g, "").slice(-10);
        const incMob = canon(String(input.incomingMobile));
        const exMob = canon(String(input.existingMobile));
        if (incMob && exMob && incMob !== exMob) {
          return true;
        }
      }
    }
  }

  const norm = (value: string | null | undefined) =>
    String(value ?? "")
      .trim()
      .toLowerCase()
      .replace(/^-\s*|\s*-$/g, "")
      .replace(/\s+/g, " ")
      .trim();

  const incFirst = norm(input.incomingFirstName);
  const incLast = norm(input.incomingLastName === "-" ? "" : input.incomingLastName);
  const incFull = norm([incFirst, incLast].filter(Boolean).join(" "));
  if (!incFull) return false;

  const exFirst = norm(input.existingFirstName);
  const exLast = norm(input.existingLastName === "-" ? "" : input.existingLastName);
  const exFull =
    norm([exFirst, exLast].filter(Boolean).join(" ")) ||
    norm(input.existingDisplayName);
  if (!exFull) return false;

  if (incFull === exFull) return false;
  if (incFirst && exFirst && incFirst === exFirst && (!incLast || !exLast)) {
    return false;
  }
  return true;
}

export type DuplicateInboxListItem = {
  id: string;
  status: DuplicateInboxStatus;
  duplicate_type: DuplicateInboxType;
  match_reason: string | null;
  incoming_first_name: string | null;
  incoming_last_name: string | null;
  incoming_mobile: string | null;
  incoming_email: string | null;
  incoming_mobile_masked?: string | null;
  incoming_email_masked?: string | null;
  source_code: string | null;
  vendor_label: string | null;
  import_batch_id: string | null;
  intake_event_id: string | null;
  external_submission_id?: string | null;
  receipt_code?: string | null;
  existing_lead_id: string | null;
  received_at: string;
  existing_lead_number: string | null;
  existing_lead_name: string | null;
  existing_mobile_masked?: string | null;
  existing_email_masked?: string | null;
  existing_primary_source: string | null;
  existing_owner_name: string | null;
  existing_status: string | null;
  identity_mismatch?: boolean;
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
  const seeAll = canViewAllDuplicateInbox(ctx);
  const actorUserId = ctx.session.user.id;

  const buildQuery = (scopeMode: DuplicateInboxActorScopeMode | null) => {
    let query = supabase
      .from("admission_lead_duplicate_submissions")
      .select(
        DUPLICATE_INBOX_LIST_COLUMNS,
        // Estimated: exact total is not worth multi-second desk latency on this inbox.
        { count: "estimated" },
      )
      .eq("institution_id", ctx.session.user.institution_id)
      .order("received_at", { ascending: false })
      .range(from, to);

    // Defense in depth with RLS: non-admins only see duplicates they recorded.
    if (scopeMode) {
      query = applyDuplicateInboxActorScope(query, actorUserId, scopeMode);
    }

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
    return query;
  };

  let listResult = await buildQuery(seeAll ? null : "recorded_by");
  if (listResult.error && !seeAll && isMissingRecordedByColumnError(listResult.error)) {
    listResult = await buildQuery("vendor_label");
  }
  const { data, error, count } = listResult;
  if (error) throw new AppError("INTERNAL_ERROR");

  const leadIds = [...new Set((data ?? []).map((row) => row.existing_lead_id).filter(Boolean))] as string[];
  const intakeEventIds = [
    ...new Set((data ?? []).map((row) => row.intake_event_id).filter(Boolean)),
  ] as string[];

  const leadMap = new Map<
    string,
    {
      lead_number: string;
      first_name: string;
      middle_name: string | null;
      last_name: string;
      mobile: string | null;
      email: string | null;
      source: string;
      status: string;
      assigned_to_name: string | null;
    }
  >();
  const eventMap = new Map<
    string,
    { external_lead_id: string | null; receipt_code: string | null }
  >();

  // Fan out lead + intake event enrichment together (was sequential).
  const [leadsResult, eventsResult] = await Promise.all([
    leadIds.length > 0
      ? supabase
          .from("admission_leads")
          .select(
            "id, lead_number, first_name, middle_name, last_name, mobile, email, source, status, users!admission_leads_assigned_to_user_id_fkey ( full_name )",
          )
          .eq("institution_id", ctx.session.user.institution_id)
          .is("deleted_at", null)
          .in("id", leadIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>>, error: null }),
    intakeEventIds.length > 0
      ? createServiceRoleClient()
          .from("admission_integration_intake_events")
          .select("id, external_lead_id, receipt_code")
          .eq("institution_id", ctx.session.user.institution_id)
          .in("id", intakeEventIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>>, error: null }),
  ]);

  if (leadsResult.error) throw new AppError("INTERNAL_ERROR");
  for (const lead of leadsResult.data ?? []) {
    const user = Array.isArray(lead.users) ? lead.users[0] : lead.users;
    leadMap.set(lead.id as string, {
      lead_number: lead.lead_number as string,
      first_name: lead.first_name as string,
      middle_name: (lead.middle_name as string | null) ?? null,
      last_name: lead.last_name as string,
      mobile: (lead.mobile as string | null) ?? null,
      email: (lead.email as string | null) ?? null,
      source: lead.source as string,
      status: lead.status as string,
      assigned_to_name: (user as { full_name?: string } | null)?.full_name ?? null,
    });
  }

  const missingLeadIds = leadIds.filter((id) => !leadMap.has(id));
  if (missingLeadIds.length > 0) {
    const service = createServiceRoleClient();
    const { data: fallbackLeads } = await service
      .from("admission_leads")
      .select(
        "id, lead_number, first_name, middle_name, last_name, mobile, email, source, status, users!admission_leads_assigned_to_user_id_fkey ( full_name )",
      )
      .eq("institution_id", ctx.session.user.institution_id)
      .is("deleted_at", null)
      .in("id", missingLeadIds);
    for (const lead of fallbackLeads ?? []) {
      const user = Array.isArray(lead.users) ? lead.users[0] : lead.users;
      leadMap.set(lead.id as string, {
        lead_number: lead.lead_number as string,
        first_name: lead.first_name as string,
        middle_name: (lead.middle_name as string | null) ?? null,
        last_name: lead.last_name as string,
        mobile: (lead.mobile as string | null) ?? null,
        email: (lead.email as string | null) ?? null,
        source: lead.source as string,
        status: lead.status as string,
        assigned_to_name: (user as { full_name?: string } | null)?.full_name ?? null,
      });
    }
  }

  for (const ev of eventsResult.data ?? []) {
    eventMap.set(ev.id as string, {
      external_lead_id: (ev.external_lead_id as string | null) ?? null,
      receipt_code: (ev.receipt_code as string | null) ?? null,
    });
  }

  const rows: DuplicateInboxListItem[] = (data ?? []).map((row) => {
    const lead = row.existing_lead_id ? leadMap.get(row.existing_lead_id as string) : null;
    const ev = row.intake_event_id ? eventMap.get(row.intake_event_id as string) : null;
    const existingDisplayName = lead
      ? admissionLeadDisplayName({
          first_name: lead.first_name,
          middle_name: lead.middle_name,
          last_name: lead.last_name,
        })
      : null;
    const incomingMobile = (row.incoming_mobile as string | null) ?? null;
    const incomingEmail = (row.incoming_email as string | null) ?? null;
    const identityMismatch = isDuplicateIdentityMismatch({
      incomingFirstName: (row.incoming_first_name as string | null) ?? null,
      incomingLastName: (row.incoming_last_name as string | null) ?? null,
      existingFirstName: lead?.first_name ?? null,
      existingLastName: lead?.last_name ?? null,
      existingDisplayName,
      incomingMobile,
      existingMobile: lead?.mobile ?? null,
      incomingEmail,
      existingEmail: lead?.email ?? null,
      matchReason: (row.match_reason as string | null) ?? null,
    });

    return {
      id: row.id as string,
      status: row.status as DuplicateInboxStatus,
      duplicate_type: row.duplicate_type as DuplicateInboxType,
      match_reason: (row.match_reason as string | null) ?? null,
      incoming_first_name: (row.incoming_first_name as string | null) ?? null,
      incoming_last_name: (row.incoming_last_name as string | null) ?? null,
      incoming_mobile: incomingMobile,
      incoming_email: incomingEmail,
      incoming_mobile_masked: maskDuplicateMobile(incomingMobile),
      incoming_email_masked: maskDuplicateEmail(incomingEmail),
      source_code: (row.source_code as string | null) ?? null,
      vendor_label: (row.vendor_label as string | null) ?? null,
      import_batch_id: (row.import_batch_id as string | null) ?? null,
      intake_event_id: (row.intake_event_id as string | null) ?? null,
      external_submission_id: ev?.external_lead_id ?? null,
      receipt_code: ev?.receipt_code ?? null,
      existing_lead_id: (row.existing_lead_id as string | null) ?? null,
      received_at: row.received_at as string,
      existing_lead_number: lead?.lead_number ?? null,
      existing_lead_name: existingDisplayName,
      existing_mobile_masked: maskDuplicateMobile(lead?.mobile),
      existing_email_masked: maskDuplicateEmail(lead?.email),
      existing_primary_source: lead ? admissionLeadSourceLabel(lead.source) : null,
      existing_owner_name: lead?.assigned_to_name ?? null,
      existing_status: lead?.status ?? null,
      identity_mismatch: identityMismatch,
    };
  });

  return { rows, total: count ?? 0, page, pageSize };
}

export async function countDuplicateInboxQueues() {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanViewDuplicateInbox(ctx);
  // Authz first, then scoped service-role heads when available — avoids nested RLS
  // helper cost on admission_lead_duplicate_submissions SELECT under load.
  const supabase = isServiceRoleConfigured()
    ? createServiceRoleClient()
    : await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const startToday = new Date();
  startToday.setUTCHours(0, 0, 0, 0);

  const seeAll = canViewAllDuplicateInbox(ctx);
  const actorUserId = ctx.session.user.id;

  let scopeMode: DuplicateInboxActorScopeMode | null = seeAll ? null : "recorded_by";
  if (scopeMode === "recorded_by") {
    // One probe so schema-lag fallback does not multiply 6 failed round-trips.
    const probeBase = supabase
      .from("admission_lead_duplicate_submissions")
      .select("id", { count: "estimated", head: true })
      .eq("institution_id", institutionId);
    const probe = applyDuplicateInboxActorScope(probeBase, actorUserId, "recorded_by");
    const probed = await probe;
    if (probed.error && isMissingRecordedByColumnError(probed.error)) {
      scopeMode = "vendor_label";
    } else if (probed.error) {
      throw new AppError("INTERNAL_ERROR");
    }
  }

  const base = () => {
    let q = supabase
      .from("admission_lead_duplicate_submissions")
      .select("id", { count: "estimated", head: true })
      .eq("institution_id", institutionId);
    if (scopeMode) q = applyDuplicateInboxActorScope(q, actorUserId, scopeMode);
    return q;
  };

  // KPI cards are directional; estimated counts avoid 6× exact COUNT under load.
  // Serialize to keep pool pressure low when Lead Desk COUNT storms are concurrent.
  const all = await base();
  if (all.error) throw new AppError("INTERNAL_ERROR");
  const today = await base().gte("received_at", startToday.toISOString());
  const vendor = await base().eq("duplicate_type", "VENDOR");
  const importDup = await base().eq("duplicate_type", "IMPORT");
  const integration = await base().eq("duplicate_type", "INTEGRATION");
  const needsReview = await base().eq("status", "NEEDS_REVIEW");
  const failed = [today, vendor, importDup, integration, needsReview].find((row) => row.error);
  if (failed?.error) throw new AppError("INTERNAL_ERROR");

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
  assertCanResolveDuplicateInbox(ctx);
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
