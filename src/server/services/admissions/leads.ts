import "server-only";

import { cache } from "react";
import { buildLeadContributionAttribution } from "@/lib/admissions/lead-contribution-attribution";
import {
  deriveLeadCallSummary,
  deriveLeadWhatsAppSummary,
  normalizeWhatsAppEventStatus,
  type LeadCallSummary,
  type LeadWhatsAppSummary,
} from "@/lib/admissions/lead-communication-status";
import { LEAD_DESK_SORT_COLUMN } from "@/lib/admissions/lead-desk-table";
import { normalizePhoneForOutboundLink } from "@/lib/admissions/phone-links";
import {
  buildLeadSourceOrFilter,
  partitionLeadSourceFilterValues,
  type LeadSourceListFilterPlan,
} from "@/lib/admissions/lead-source-list-filter";
import {
  buildLeadDeskSourceFilterOptions,
  formatLeadImportBatchOptions,
  type LeadDeskImportBatchOption,
} from "@/lib/admissions/lead-filter-options";
import type { AdmissionLeadSourceOption } from "@/lib/admissions/lead-source-catalogue";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  ADMISSION_LEAD_DELETE_RPC_CHUNK,
  ADMISSION_LEAD_DELETE_SYNC_MAX,
} from "@/lib/admissions/lead-deletion-limits";
import {
  admissionLeadAssignSchema,
  admissionLeadBulkDeleteSchema,
  admissionLeadConvertSchema,
  admissionLeadDuplicateSearchSchema,
  admissionLeadFollowupInputSchema,
  admissionLeadInputSchema,
  admissionLeadNoteSchema,
  admissionLeadStatusSchema,
  admissionLeadUpdateSchema,
  admissionsLeadsListQuerySchema,
  admissionsListOffset,
  zodFieldErrors,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsAssignLeads,
  requireAdmissionsLeadsWriter,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  createServiceRoleClient,
  isServiceRoleConfigured,
} from "@/server/db/service-role-client";
import {
  resolveActorWriteScopeId,
} from "@/server/identity/service-scope";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import {
  isMissingCrmRpcError,
  recordCrmEvent,
  recordRequiredCrmEvent,
  throwMappedAdmissionsRpcError,
  type AdmissionLeadCrmEvent,
} from "@/server/services/admissions/crm-events";
import { assertAssigneeEligible } from "@/server/services/admissions/lead-assignment";
import {
  assertCanAccessAssignedLead,
  canAccessAssignedLead,
  isCounsellorLeadScoped,
  resolveCounsellorListOwnerFilter,
} from "@/server/services/admissions/lead-access";
import {
  applyLeadReadAccess,
  loadServiceLeadReadAccess,
} from "@/server/services/admissions/lead-read-access";
import { countActiveAssignedLeadsByUsers } from "@/server/services/admissions/workload-counts";
import { buildLeadQueueCountCacheKeyParts } from "@/lib/admissions/lead-queue-count-parity";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import {
  ADMISSION_LEAD_TRANSITIONS,
  admissionLeadAuditSnapshot,
  admissionLeadSourceLabel,
  isAdmissionLeadConvertibleStatus,
  type AdmissionApplicant,
  type AdmissionDeletedLead,
  type AdmissionLead,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadListItem,
  type AdmissionLeadStatus,
  type CreateAdmissionLeadResult,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

export type LeadChannelOpenKind = "PHONE" | "EMAIL" | "WHATSAPP";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function parseOrThrow<T>(
  schema: {
    safeParse: (
      input: unknown,
    ) => { success: true; data: T } | { success: false; error: import("zod").ZodError };
  },
  input: unknown,
) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  return parsed.data;
}

function mapRpcError(error: { message?: string; code?: string } | null) {
  const message = error?.message ?? "";
  if (message.includes("ADMISSIONS_FORBIDDEN") || error?.code === "42501") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (message.includes("ADMISSIONS_NOT_FOUND")) {
    throw new AppError("NOT_FOUND", "Lead was not found.");
  }
  if (message.includes("ADMISSIONS_CONFLICT") || error?.code === "23505") {
    throw new AppError(
      "CONFLICT",
      message.includes("application")
        ? "An active application already exists for this programme offering."
        : "This action conflicts with an existing record.",
    );
  }
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^.*ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions lead mutation failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

function mapWriteError(error: { message?: string; code?: string } | null, conflictMessage: string) {
  const message = error?.message ?? "";
  if (error?.code === "23505") throw new AppError("CONFLICT", conflictMessage);
  if (message.includes("ADMISSIONS_VALIDATION")) {
    throw new AppError(
      "VALIDATION_ERROR",
      message.replace(/^ADMISSIONS_VALIDATION:\s*/i, "") || "Please check the submitted information.",
    );
  }
  logger.error("Admissions lead write failed", { code: error?.code ?? "UNKNOWN" });
  throw new AppError("INTERNAL_ERROR");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  before?: Record<string, unknown> | null,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_LEAD",
    entityId,
    before,
    after,
  });
}

function assertLeadTransition(current: AdmissionLeadStatus, next: AdmissionLeadStatus) {
  if (current === next) {
    throw new AppError("VALIDATION_ERROR", `Lead is already ${next}.`);
  }
  if (current === "CONVERTED") {
    throw new AppError("VALIDATION_ERROR", "Converted leads cannot change status.");
  }
  if (!ADMISSION_LEAD_TRANSITIONS[current]?.includes(next)) {
    throw new AppError("VALIDATION_ERROR", `Lead cannot move from ${current} to ${next}.`);
  }
  if (next === "CONVERTED") {
    throw new AppError(
      "VALIDATION_ERROR",
      "Use Convert to Application to mark a lead as converted.",
    );
  }
}

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

function mapLeadRow(row: Record<string, unknown>): AdmissionLeadListItem {
  const programme = one(
    row.programmes as
      | { code: string; name: string }
      | { code: string; name: string }[]
      | null,
  );
  const assignee = one(
    row.users as
      | { full_name: string; email: string }
      | { full_name: string; email: string }[]
      | null,
  );
  const createdByUser = one(
    (row.created_by_user ?? null) as
      | { full_name: string }
      | { full_name: string }[]
      | null,
  );
  const primarySource = one(
    (row.admission_lead_sources ?? null) as
      | { code: string; name: string; category: string }
      | { code: string; name: string; category: string }[]
      | null,
  );
  const offering = one(
    (row.admission_program_offerings ?? null) as
      | { id: string; programmes: { code: string; name: string } | { code: string; name: string }[] | null }
      | {
          id: string;
          programmes: { code: string; name: string } | { code: string; name: string }[] | null;
        }[]
      | null,
  );
  const offeringProgramme = one(offering?.programmes ?? null);
  const {
    programmes: _p,
    users: _u,
    created_by_user: _c,
    admission_lead_sources: _s,
    admission_lead_source_attributions: _a,
    admission_program_offerings: _o,
    ...rest
  } = row;
  const base = {
    ...(rest as AdmissionLead),
    programme_code: programme?.code ?? offeringProgramme?.code ?? null,
    programme_name: programme?.name ?? offeringProgramme?.name ?? null,
    offering_label: offeringProgramme
      ? `${offeringProgramme.code} · ${offeringProgramme.name}`
      : programme
        ? `${programme.code} · ${programme.name}`
        : null,
    assigned_to_name: assignee?.full_name ?? null,
    assigned_to_email: assignee?.email ?? null,
    created_by_name: createdByUser?.full_name ?? null,
    primary_source_name: primarySource?.name ?? null,
    primary_source_category: primarySource?.category ?? null,
  };
  return applyContributionLabels(base);
}

/**
 * Maps creation-method filter codes onto existing indexed columns.
 * Uses PostgREST `.or()` for multi-select without client-side filtering.
 */
function applyCreationMethodFilter(
  applyBoth: (fn: (q: unknown) => unknown) => void,
  methods: string[],
) {
  const clauses: string[] = [];
  for (const raw of methods) {
    const code = raw.trim().toUpperCase();
    switch (code) {
      case "MANUAL_ENTRY":
        clauses.push("external_form_or_campaign.eq.STAFF_MANUAL");
        break;
      case "EXCEL_IMPORT":
        clauses.push(
          "and(external_provider.eq.MANUAL_IMPORT,external_form_or_campaign.ilike.%.xlsx)",
          "and(external_provider.eq.MANUAL_IMPORT,external_form_or_campaign.ilike.%.xls)",
        );
        break;
      case "CSV_IMPORT":
        clauses.push(
          "and(external_provider.eq.MANUAL_IMPORT,external_form_or_campaign.ilike.%.csv)",
        );
        break;
      case "BULK_IMPORT":
        clauses.push("external_provider.eq.MANUAL_IMPORT");
        break;
      case "WEBSITE":
        clauses.push("external_provider.eq.WEBSITE_API", "external_provider.eq.WEBSITE");
        break;
      case "COLLEGEDUNIA":
        clauses.push("external_provider.eq.COLLEGEDUNIA", "source.eq.COLLEGEDUNIA");
        break;
      case "SHIKSHA":
        clauses.push("external_provider.eq.SHIKSHA", "source.eq.SHIKSHA");
        break;
      case "META_ADS":
        clauses.push("external_provider.ilike.*META*", "source.ilike.*META*");
        break;
      case "GOOGLE_ADS":
        clauses.push("external_provider.ilike.*GOOGLE*", "source.ilike.*GOOGLE*");
        break;
      case "VENDOR_PORTAL":
      case "REGISTERED_VENDOR":
        clauses.push("external_provider.eq.VENDOR_PORTAL", "external_provider.ilike.VENDOR*");
        break;
      case "SYSTEM":
        clauses.push("external_provider.eq.SYSTEM", "external_provider.eq.INTERNAL");
        break;
      case "INTEGRATION":
        clauses.push(
          "and(external_provider.not.is.null,external_provider.neq.MANUAL_IMPORT,external_form_or_campaign.neq.STAFF_MANUAL)",
        );
        break;
      case "UNKNOWN":
        clauses.push(
          "and(created_by.is.null,external_provider.is.null,external_form_or_campaign.is.null)",
        );
        break;
      default:
        break;
    }
  }
  if (clauses.length === 0) return;
  const orFilter = clauses.join(",");
  applyBoth((q) => (q as { or: (filter: string) => unknown }).or(orFilter));
}

function applyContributionLabels(
  lead: AdmissionLeadListItem,
  uploadedByName?: string | null,
  importBatchId?: string | null,
): AdmissionLeadListItem {
  const view = buildLeadContributionAttribution({
    createdBy: lead.created_by,
    createdByName: lead.created_by_name,
    uploadedByName: uploadedByName ?? lead.uploaded_by_name,
    externalProvider: lead.external_provider,
    externalFormOrCampaign: lead.external_form_or_campaign,
    primarySourceName: lead.primary_source_name,
    primarySourceCategory: lead.primary_source_category,
    primarySourceCode: null,
    source: lead.source,
    sourceLabel: admissionLeadSourceLabel(lead.source),
  });
  return {
    ...lead,
    uploaded_by_name: uploadedByName ?? lead.uploaded_by_name ?? null,
    import_batch_id: importBatchId ?? lead.import_batch_id ?? null,
    added_by_label: view.addedByLabel,
    source_vendor_label: view.sourceVendorLabel,
    creation_method_label: view.creationMethodLabel,
    creation_method_code: view.creationMethodCode,
  };
}

type LeadLabelHydrateClient = {
  from: Awaited<ReturnType<typeof createAuthenticatedServerClient>>["from"];
};

/**
 * For page rows missing created_by, resolve import-batch uploader names in one batched query.
 * Never invents names; never N+1 per lead.
 */
async function enrichLeadContributionAttribution(
  supabase: LeadLabelHydrateClient,
  institutionId: string,
  rows: AdmissionLeadListItem[],
): Promise<AdmissionLeadListItem[]> {
  if (rows.length === 0) return rows;
  // Only MANUAL_IMPORT rows need batch-uploader lookup. Demo/API/manual staff rows
  // already label correctly without an extra attributions round-trip.
  const needsEnrichment = rows.filter(
    (row) =>
      !row.created_by_name &&
      !row.created_by &&
      row.external_provider === "MANUAL_IMPORT",
  );
  if (needsEnrichment.length === 0) {
    return rows.map((row) => applyContributionLabels(row));
  }

  const leadIds = needsEnrichment.map((row) => row.id);
  const { data: attrs, error: attrError } = await supabase
    .from("admission_lead_source_attributions")
    .select("lead_id, import_batch_id, is_primary")
    .eq("institution_id", institutionId)
    .in("lead_id", leadIds)
    .not("import_batch_id", "is", null);
  if (attrError) {
    logger.warn("Lead attribution batch enrich skipped", { code: attrError.code });
    return rows.map((row) => applyContributionLabels(row));
  }

  const batchIdByLead = new Map<string, string>();
  for (const row of attrs ?? []) {
    const leadId = row.lead_id as string;
    const batchId = row.import_batch_id as string | null;
    if (!batchId) continue;
    // Prefer primary attribution batch when multiple exist.
    if (!batchIdByLead.has(leadId) || row.is_primary) {
      batchIdByLead.set(leadId, batchId);
    }
  }
  const batchIds = [...new Set(batchIdByLead.values())];
  if (batchIds.length === 0) {
    return rows.map((row) =>
      applyContributionLabels(row, null, batchIdByLead.get(row.id) ?? null),
    );
  }

  const { data: batches, error: batchError } = await supabase
    .from("admission_lead_import_batches")
    .select(
      "id, uploaded_by, users!admission_lead_import_batches_uploaded_by_fkey ( full_name )",
    )
    .eq("institution_id", institutionId)
    .in("id", batchIds);
  if (batchError) {
    logger.warn("Lead import uploader enrich skipped", { code: batchError.code });
    return rows.map((row) =>
      applyContributionLabels(row, null, batchIdByLead.get(row.id) ?? null),
    );
  }

  const uploaderByBatch = new Map<string, string>();
  for (const batch of batches ?? []) {
    const user = one(
      batch.users as { full_name: string } | { full_name: string }[] | null,
    );
    if (user?.full_name) uploaderByBatch.set(batch.id as string, user.full_name);
  }

  return rows.map((row) => {
    const batchId = batchIdByLead.get(row.id) ?? null;
    const uploadedByName = batchId ? uploaderByBatch.get(batchId) ?? null : null;
    return applyContributionLabels(row, uploadedByName, batchId);
  });
}

/**
 * Legacy embed select — retained only for attribution lookups that still hydrate via embeds
 * when service-role flat reads are unavailable. Prefer LEAD_DESK_PAGE_SELECT + hydrate.
 */
const LEAD_LIST_SELECT = `
  id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
  alternate_mobile, programme_id, admission_program_offering_id, college_name, college_degree,
  source, primary_source_id, status,
  assigned_to_user_id, enquiry_summary, next_follow_up_at, converted_applicant_id,
  converted_application_id, converted_at, external_provider, external_lead_id,
  external_form_or_campaign, intake_received_at, created_at, updated_at, created_by, updated_by,
  programmes ( code, name ),
  users!admission_leads_assigned_to_user_id_fkey ( full_name, email ),
  created_by_user:users!admission_leads_created_by_fkey ( full_name ),
  admission_lead_sources!admission_leads_primary_source_fkey ( code, name, category )
`;

/**
 * Desk page + Lead Detail — no PostgREST embeds.
 * Nested resource embeds under RLS were multi-second (and timed out under COUNT storms);
 * labels hydrate in small `.in(id, …)` lookups after the PK fetch.
 */
const LEAD_DESK_PAGE_SELECT = `
  id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
  alternate_mobile, programme_id, admission_program_offering_id, college_name, college_degree,
  source, primary_source_id, status,
  assigned_to_user_id, enquiry_summary, next_follow_up_at, converted_applicant_id,
  converted_application_id, converted_at, external_provider, external_lead_id,
  external_form_or_campaign, intake_received_at, created_at, updated_at, created_by, updated_by
`;

async function hydrateLeadDeskPageRows(
  supabase: LeadLabelHydrateClient,
  institutionId: string,
  rawRows: Record<string, unknown>[],
  commClient?: LeadLabelHydrateClient,
): Promise<AdmissionLeadListItem[]> {
  if (rawRows.length === 0) return [];

  const programmeIds = [
    ...new Set(
      rawRows
        .map((row) => row.programme_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const userIds = [
    ...new Set(
      rawRows
        .flatMap((row) => [row.assigned_to_user_id, row.created_by])
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const sourceIds = [
    ...new Set(
      rawRows
        .map((row) => row.primary_source_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
  const sourceCodes = [
    ...new Set(
      rawRows
        .filter((row) => typeof row.primary_source_id !== "string" || !row.primary_source_id)
        .map((row) =>
          typeof row.source === "string" ? row.source.trim().toUpperCase() : "",
        )
        .filter(
          (code) =>
            code.length > 0 &&
            code !== "MANUAL_IMPORT" &&
            code !== "OTHER",
        ),
    ),
  ];

  const leadIds = [
    ...new Set(
      rawRows
        .map((row) => row.id)
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];

  const labels = leadLabelBucket(institutionId);
  const missingProgrammeIds = programmeIds.filter((id) => !labels.programmes.has(id));
  const missingUserIds = userIds.filter((id) => !labels.users.has(id));
  const missingSourceIds = sourceIds.filter((id) => !labels.sources.has(id));
  const missingSourceCodes = sourceCodes.filter((code) => !labels.sourcesByCode.has(code));

  const commSummaryClient = commClient ?? supabase;
  const callBatchLimit = Math.min(Math.max(leadIds.length * 10, 100), 1000);
  const eventBatchLimit = Math.min(Math.max(leadIds.length * 10, 100), 1000);
  const jobBatchLimit = Math.min(Math.max(leadIds.length * 4, 50), 400);

  const [
    programmeResult,
    userResult,
    sourceResult,
    sourceByCodeResult,
    callsResult,
    commEventsResult,
    commJobsResult,
  ] = await Promise.all([
    missingProgrammeIds.length > 0
      ? supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", institutionId)
          .in("id", missingProgrammeIds)
      : Promise.resolve({ data: [] as Array<{ id: string; code: string; name: string }>, error: null }),
    missingUserIds.length > 0
      ? supabase.from("users").select("id, full_name, email").in("id", missingUserIds)
      : Promise.resolve({
          data: [] as Array<{ id: string; full_name: string; email: string }>,
          error: null,
        }),
    missingSourceIds.length > 0
      ? supabase
          .from("admission_lead_sources")
          .select("id, code, name, category")
          .eq("institution_id", institutionId)
          .in("id", missingSourceIds)
      : Promise.resolve({
          data: [] as Array<{ id: string; code: string; name: string; category: string }>,
          error: null,
        }),
    missingSourceCodes.length > 0
      ? supabase
          .from("admission_lead_sources")
          .select("id, code, name, category")
          .eq("institution_id", institutionId)
          .in("code", missingSourceCodes)
      : Promise.resolve({
          data: [] as Array<{ id: string; code: string; name: string; category: string }>,
          error: null,
        }),
    leadIds.length > 0
      ? commSummaryClient
          .from("admission_lead_calls")
          .select("lead_id, outcome, called_at, staff_user_id")
          .eq("institution_id", institutionId)
          .in("lead_id", leadIds)
          // lead_id before called_at matches (institution_id, lead_id, called_at).
          // Ordering only by called_at sometimes walks the whole institution call index.
          .order("lead_id", { ascending: true })
          .order("called_at", { ascending: false })
          .limit(callBatchLimit)
      : Promise.resolve({ data: [], error: null }),
    leadIds.length > 0
      ? commSummaryClient
          .from("admission_lead_crm_events")
          .select("lead_id, event_type, from_value, to_value, remarks, performed_by, performed_at")
          .eq("institution_id", institutionId)
          .in("lead_id", leadIds)
          .in("event_type", ["PHONE_ACTION_OPENED", "WHATSAPP_OPENED"])
          .order("lead_id", { ascending: true })
          .order("performed_at", { ascending: false })
          .limit(eventBatchLimit)
      : Promise.resolve({ data: [], error: null }),
    leadIds.length > 0
      ? commSummaryClient
          .from("admission_communication_jobs")
          .select("lead_id, status, sent_at, delivered_at, created_at")
          .eq("institution_id", institutionId)
          .eq("channel", "WHATSAPP")
          .in("lead_id", leadIds)
          .in("status", ["SENT", "DELIVERED", "FAILED"])
          .order("lead_id", { ascending: true })
          .order("created_at", { ascending: false })
          .limit(jobBatchLimit)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (programmeResult.error) {
    logger.warn("Lead desk programme hydrate skipped", { code: programmeResult.error.code });
  }
  if (userResult.error) {
    logger.warn("Lead desk user hydrate skipped", { code: userResult.error.code });
  }
  if (sourceResult.error) {
    logger.warn("Lead desk source hydrate skipped", { code: sourceResult.error.code });
  }
  if (sourceByCodeResult.error) {
    logger.warn("Lead desk source-by-code hydrate skipped", {
      code: sourceByCodeResult.error.code,
    });
  }
  if (callsResult.error) {
    logger.warn("Lead desk call summary hydrate skipped", { code: callsResult.error.code });
  }
  if (commEventsResult.error) {
    logger.warn("Lead desk communication event summary hydrate skipped", {
      code: commEventsResult.error.code,
    });
  }
  if (commJobsResult.error) {
    logger.warn("Lead desk provider WhatsApp summary hydrate skipped", {
      code: commJobsResult.error.code,
    });
  }

  for (const row of programmeResult.data ?? []) {
    labels.programmes.set(row.id, { code: row.code, name: row.name });
  }
  for (const row of userResult.data ?? []) {
    labels.users.set(row.id, { full_name: row.full_name, email: row.email });
  }
  for (const row of [...(sourceResult.data ?? []), ...(sourceByCodeResult.data ?? [])]) {
    const label = { code: row.code, name: row.name, category: row.category };
    labels.sources.set(row.id, label);
    const codeKey = String(row.code ?? "")
      .trim()
      .toUpperCase();
    if (codeKey) labels.sourcesByCode.set(codeKey, label);
  }

  type LatestCallRow = {
    lead_id: string;
    outcome: import("@/types/admissions").AdmissionLeadCallOutcome;
    called_at: string;
    staff_user_id: string | null;
  };
  type LatestEventRow = {
    lead_id: string;
    event_type: string;
    from_value: string | null;
    to_value: string | null;
    remarks: string | null;
    performed_by: string | null;
    performed_at: string;
  };
  type LatestJobRow = {
    lead_id: string;
    status: string;
    sent_at: string | null;
    delivered_at: string | null;
    created_at: string;
  };

  const latestCallByLead = new Map<string, LatestCallRow>();
  for (const row of (callsResult.data ?? []) as LatestCallRow[]) {
    if (row.lead_id && !latestCallByLead.has(row.lead_id)) {
      latestCallByLead.set(row.lead_id, row);
    }
  }
  const latestPhoneOpenByLead = new Map<string, LatestEventRow>();
  const latestWhatsAppEventByLead = new Map<string, LatestEventRow>();
  for (const row of (commEventsResult.data ?? []) as LatestEventRow[]) {
    if (!row.lead_id) continue;
    if (row.event_type === "PHONE_ACTION_OPENED" && !latestPhoneOpenByLead.has(row.lead_id)) {
      latestPhoneOpenByLead.set(row.lead_id, row);
    } else if (row.event_type === "WHATSAPP_OPENED" && !latestWhatsAppEventByLead.has(row.lead_id)) {
      latestWhatsAppEventByLead.set(row.lead_id, row);
    }
  }
  const latestWhatsAppJobByLead = new Map<string, LatestJobRow>();
  for (const row of (commJobsResult.data ?? []) as LatestJobRow[]) {
    if (row.lead_id && !latestWhatsAppJobByLead.has(row.lead_id)) {
      latestWhatsAppJobByLead.set(row.lead_id, row);
    }
  }

  // Batch-resolve any staff actor names referenced by latest call/WhatsApp summaries.
  const commActorIds = [
    ...new Set(
      [
        ...Array.from(latestCallByLead.values()).map((r) => r.staff_user_id),
        ...Array.from(latestPhoneOpenByLead.values()).map((r) => r.performed_by),
        ...Array.from(latestWhatsAppEventByLead.values()).map((r) => r.performed_by),
      ].filter((id): id is string => typeof id === "string" && id.length > 0 && !labels.users.has(id)),
    ),
  ];
  if (commActorIds.length > 0) {
    const { data: commUsers, error: commUsersError } = await supabase
      .from("users")
      .select("id, full_name, email")
      .in("id", commActorIds);
    if (commUsersError) {
      logger.warn("Lead desk communication actor hydrate skipped", {
        code: commUsersError.code,
      });
    } else {
      for (const row of (commUsers ?? []) as Array<{ id: string; full_name: string; email: string }>) {
        labels.users.set(row.id, { full_name: row.full_name, email: row.email });
      }
    }
  }

  const programmesById = labels.programmes;
  const usersById = labels.users;
  const sourcesById = labels.sources;
  const sourcesByCode = labels.sourcesByCode;

  return rawRows.map((row) => {
    const leadId = typeof row.id === "string" ? row.id : "";
    const programmeId = typeof row.programme_id === "string" ? row.programme_id : null;
    const assigneeId =
      typeof row.assigned_to_user_id === "string" ? row.assigned_to_user_id : null;
    const createdById = typeof row.created_by === "string" ? row.created_by : null;
    const sourceId = typeof row.primary_source_id === "string" ? row.primary_source_id : null;
    const sourceCode =
      typeof row.source === "string" ? row.source.trim().toUpperCase() : "";
    const createdBy = createdById ? usersById.get(createdById) : null;
    const sourceLabel =
      (sourceId ? sourcesById.get(sourceId) : null) ??
      (sourceCode ? sourcesByCode.get(sourceCode) : null) ??
      null;

    const latestCall = leadId ? latestCallByLead.get(leadId) ?? null : null;
    const latestPhoneOpen = leadId ? latestPhoneOpenByLead.get(leadId) ?? null : null;
    const latestWhatsAppEv = leadId ? latestWhatsAppEventByLead.get(leadId) ?? null : null;
    const latestWhatsAppJob = leadId ? latestWhatsAppJobByLead.get(leadId) ?? null : null;

    const callSummary: LeadCallSummary = deriveLeadCallSummary({
      latestCall: latestCall
        ? {
            outcome: latestCall.outcome,
            called_at: latestCall.called_at,
            staff_name: latestCall.staff_user_id
              ? usersById.get(latestCall.staff_user_id)?.full_name ?? null
              : null,
          }
        : null,
      latestPhoneOpen: latestPhoneOpen
        ? {
            performed_at: latestPhoneOpen.performed_at,
            performed_by_name: latestPhoneOpen.performed_by
              ? usersById.get(latestPhoneOpen.performed_by)?.full_name ?? null
              : null,
          }
        : null,
    });

    const whatsappSummary: LeadWhatsAppSummary = deriveLeadWhatsAppSummary({
      latestEvent: latestWhatsAppEv
        ? {
            from_value: latestWhatsAppEv.from_value,
            to_value: latestWhatsAppEv.to_value,
            remarks: latestWhatsAppEv.remarks,
            performed_at: latestWhatsAppEv.performed_at,
            performed_by_name: latestWhatsAppEv.performed_by
              ? usersById.get(latestWhatsAppEv.performed_by)?.full_name ?? null
              : null,
          }
        : null,
      latestProviderJob: latestWhatsAppJob,
    });

    const mapped = mapLeadRow({
      ...row,
      programmes: programmeId ? programmesById.get(programmeId) ?? null : null,
      users: assigneeId ? usersById.get(assigneeId) ?? null : null,
      created_by_user: createdBy ? { full_name: createdBy.full_name } : null,
      admission_lead_sources: sourceLabel,
    });

    return {
      ...mapped,
      last_call_outcome: latestCall?.outcome ?? mapped.last_call_outcome ?? null,
      call_summary: callSummary,
      whatsapp_summary: whatsappSummary,
    };
  });
}

const HYDRATE_LABEL_TTL_MS = 45_000;
type ProgrammeLabel = { code: string; name: string };
type UserLabel = { full_name: string; email: string };
type SourceLabel = { code: string; name: string; category: string };
const leadLabelCache = new Map<
  string,
  {
    at: number;
    programmes: Map<string, ProgrammeLabel>;
    users: Map<string, UserLabel>;
    sources: Map<string, SourceLabel>;
    sourcesByCode: Map<string, SourceLabel>;
  }
>();

function leadLabelBucket(institutionId: string) {
  const current = leadLabelCache.get(institutionId);
  if (current && Date.now() - current.at < HYDRATE_LABEL_TTL_MS) return current;
  const fresh = {
    at: Date.now(),
    programmes: new Map<string, ProgrammeLabel>(),
    users: new Map<string, UserLabel>(),
    sources: new Map<string, SourceLabel>(),
    sourcesByCode: new Map<string, SourceLabel>(),
  };
  leadLabelCache.set(institutionId, fresh);
  return fresh;
}

const LEAD_CLOSING_SELECT =
  "closing_source_id, closing_source_set_by, closing_source_set_at, closing_source_note";

export const listAssignableLeadStaff = cache(async (options?: {
  /** When false, skip scanning admission_leads for workload badges (list filters). Default true. */
  includeWorkloadCounts?: boolean;
}) => {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const includeWorkloadCounts = options?.includeWorkloadCounts !== false;
  const { data, error } = await supabase
    .from("admissions_staff_memberships")
    .select(
      "user_id, role_code, status, users!admissions_staff_memberships_user_id_fkey!inner ( id, full_name, email, status )",
    )
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .in("role_code", ["ADMISSIONS_ADMIN", "ADMISSIONS_MANAGER", "COUNSELLOR"]);
  if (error) throw new AppError("INTERNAL_ERROR");
  const staff = (data ?? [])
    .map((row) => {
      const user = one(
        row.users as
          | { id: string; full_name: string; email: string; status: string }
          | { id: string; full_name: string; email: string; status: string }[]
          | null,
      );
      if (!user || user.status !== "ACTIVE") return null;
      return {
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role_code: row.role_code as string,
        assigned_lead_count: 0,
      };
    })
    .filter(Boolean) as Array<{
    id: string;
    full_name: string;
    email: string;
    role_code: string;
    assigned_lead_count: number;
  }>;

  // Deduplicate by user id (defensive — unique membership constraint should already enforce this).
  const byId = new Map<string, (typeof staff)[number]>();
  for (const row of staff) {
    const existing = byId.get(row.id);
    if (!existing) {
      byId.set(row.id, row);
      continue;
    }
    // Prefer COUNSELLOR label when a user somehow has dual rows.
    if (row.role_code === "COUNSELLOR") byId.set(row.id, row);
  }
  const unique = [...byId.values()];
  const ids = unique.map((row) => row.id);
  // Indexed head-only workload counts (zero row payload transferred, 30s actor-scoped cache).
  if (includeWorkloadCounts && ids.length > 0) {
    const counts = await countActiveAssignedLeadsByUsers({
      institutionId,
      actorUserId: ctx.session.user.id,
      userIds: ids,
      fallbackClient: supabase,
    });
    for (const row of unique) {
      row.assigned_lead_count = counts.get(row.id) ?? 0;
    }
  }

  const roleRank = (code: string) =>
    code === "COUNSELLOR" ? 0 : code === "ADMISSIONS_MANAGER" ? 1 : 2;
  unique.sort((a, b) => {
    const rankDiff = roleRank(a.role_code) - roleRank(b.role_code);
    if (rankDiff !== 0) return rankDiff;
    const nameDiff = a.full_name.localeCompare(b.full_name);
    if (nameDiff !== 0) return nameDiff;
    return a.id.localeCompare(b.id);
  });
  return unique;
});

function assertNotVendorCrmReader(role: string | null | undefined) {
  // Vendors must not browse the Lead CRM / probe existing lead details.
  if (role === "VENDOR_USER") {
    throw new AppError("FORBIDDEN", "Vendor users cannot access the Lead CRM.");
  }
}

export async function listLeads(
  input: unknown,
  drillDown?: {
    leadIds: string[];
    suppressSource?: boolean;
    suppressStatus?: boolean;
    suppressProgramme?: boolean;
    suppressCreated?: boolean;
  } | null,
  options?: {
    /** Count-only mode for `desk-bootstrap` skipList: avoids fetching/hydrating rows. */
    countOnly?: boolean;
  },
): Promise<{
  rows: AdmissionLeadListItem[];
  total: number;
  page: number;
  pageSize: number;
  /** True when `total` is an exact filtered COUNT (not has-more heuristic). */
  totalExact?: boolean;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertNotVendorCrmReader(ctx.admissionsRole);
  const query = parseOrThrow(admissionsLeadsListQuerySchema, input);
  const actorUserId = ctx.session.user.id;
  if (!actorUserId) throw new AppError("UNAUTHENTICATED");
  if (
    (isCounsellorLeadScoped(ctx) || !ctx.canViewUnassignedLeads) &&
    query.queue === "UNASSIGNED"
  ) {
    return { rows: [], total: 0, page: query.page, pageSize: query.pageSize, totalExact: true };
  }
  const from = admissionsListOffset(query);
  const institutionId = ctx.session.user.institution_id;

  // Strict null-safety and control-flow narrowing for drill-down filters
  const hasDrillDown = drillDown !== undefined && drillDown !== null;
  const drillDownLeadIds: string[] | null = (() => {
    if (!hasDrillDown) return null;
    if (!Array.isArray(drillDown.leadIds)) return [];
    return Array.from(
      new Set(
        drillDown.leadIds.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0,
        ),
      ),
    );
  })();

  // Never use an empty or failed drill-down result to return unrestricted leads.
  if (hasDrillDown && (drillDownLeadIds === null || drillDownLeadIds.length === 0)) {
    return { rows: [], total: 0, page: query.page, pageSize: query.pageSize, totalExact: true };
  }

  const needsInstitutionTz =
    Boolean(query.createdPreset && query.createdPreset !== "ALL") ||
    Boolean(query.createdFrom || query.createdTo) ||
    Boolean(query.importPreset && query.importPreset !== "ALL") ||
    Boolean(query.importFrom || query.importTo) ||
    Boolean(query.activityPreset && query.activityPreset !== "ALL") ||
    Boolean(query.activityFrom || query.activityTo) ||
    Boolean(query.followUpPreset && query.followUpPreset !== "ALL") ||
    Boolean(query.followUpFrom || query.followUpTo) ||
    query.queue === "OVERDUE" ||
    query.queue === "NEEDS_FOLLOW_UP" ||
    query.followUpDue === "OVERDUE" ||
    query.followUpDue === "TODAY" ||
    query.followUpDue === "UPCOMING";

  const sortKey = query.sort?.key as keyof typeof LEAD_DESK_SORT_COLUMN | undefined;
  const orderColumn =
    sortKey && LEAD_DESK_SORT_COLUMN[sortKey]
      ? LEAD_DESK_SORT_COLUMN[sortKey]
      : "created_at";
  const orderAscending = query.sort?.direction === "asc";

  const [timeZone, access] = await Promise.all([
    needsInstitutionTz ? getInstitutionTimezone(institutionId) : Promise.resolve(null),
    isServiceRoleConfigured() ? loadServiceLeadReadAccess(institutionId, actorUserId) : null,
  ]);
  if (access?.empty) {
    return { rows: [], total: 0, page: query.page, pageSize: query.pageSize, totalExact: true };
  }
  const supabase = access?.supabase ?? await createAuthenticatedServerClient();

  const importBatchFilter = query.importBatchId
    ? await resolveImportBatchLeadFilter(supabase, institutionId, query.importBatchId)
    : null;
  if (importBatchFilter?.mode === "empty") {
    return { rows: [], total: 0, page: query.page, pageSize: query.pageSize, totalExact: true };
  }

  const countOnly = options?.countOnly === true;
  // Exact matching total with the page window (service-role only). RLS COUNT is too
  // expensive at 5k–20k; PreferHead+indexes keeps this cheap for footer "of N" / page count.
  // skipCount: page-size / Next flips reuse a known exact total (faster dropdown changes).
  const wantExactCount = Boolean(access) && (!query.skipCount || countOnly);
  // Never combine keyset cursor filter with exact COUNT: PostgREST counts only rows
  // after the cursor, which would report a shrinking/incorrect totalExact.
  const useKeyset =
    Boolean(query.afterCreatedAt && query.afterId) &&
    orderColumn === "created_at" &&
    !orderAscending &&
    !wantExactCount &&
    !countOnly;
  const baseSelect = countOnly ? "id" : LEAD_DESK_PAGE_SELECT;
  const selectWithBatchJoin =
    importBatchFilter?.mode === "inner_join"
      ? `${baseSelect}, admission_lead_source_attributions!admission_lead_source_attributions_lead_fkey!inner(import_batch_id)`
      : baseSelect;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  let request: any = supabase
    .from("admission_leads")
    .select(
      selectWithBatchJoin,
      countOnly
        ? { count: "exact", head: true }
        : wantExactCount
          ? { count: "exact" }
          : undefined,
    )
    .eq("institution_id", institutionId)
    .is("deleted_at", null);

  if (importBatchFilter?.mode === "inner_join") {
    request = request.eq(
      "admission_lead_source_attributions.import_batch_id",
      query.importBatchId,
    );
  }

  if (!countOnly) {
    request = request
      .order(orderColumn, { ascending: orderAscending, nullsFirst: orderAscending })
      // Stable secondary key — required for keyset + deterministic pages at 20k+.
      .order("id", { ascending: orderAscending });

    if (useKeyset) {
      const afterCreatedAt = query.afterCreatedAt as string;
      const afterId = query.afterId as string;
      // (created_at, id) < (cursor) in DESC order ≡ created_at < cursor OR (eq AND id < cursor)
      // Quote timestamptz literals so PostgREST accepts ISO values with `:`.
      request = request
        .or(
          `created_at.lt."${afterCreatedAt}",and(created_at.eq."${afterCreatedAt}",id.lt.${afterId})`,
        )
        .range(0, query.pageSize - 1);
    } else {
      request = request.range(from, from + query.pageSize - 1);
    }
  }

  const applyBoth = (fn: (q: typeof request) => typeof request) => {
    request = fn(request);
  };

  if (access) applyBoth((q) => applyLeadReadAccess(q, access));

  const focusLeadIds =
    Array.isArray(query.focusLeadIds) && query.focusLeadIds.length > 0
      ? Array.from(
          new Set(
            query.focusLeadIds.filter(
              (id): id is string => typeof id === "string" && id.trim().length > 0,
            ),
          ),
        )
      : null;
  let pinnedLeadIds =
    drillDownLeadIds !== null && drillDownLeadIds.length > 0
      ? drillDownLeadIds
      : focusLeadIds;
  if (importBatchFilter?.mode === "ids") {
    if (pinnedLeadIds !== null && pinnedLeadIds.length > 0) {
      const batchSet = new Set(importBatchFilter.leadIds);
      pinnedLeadIds = pinnedLeadIds.filter((id) => batchSet.has(id));
      if (pinnedLeadIds.length === 0) {
        return { rows: [], total: 0, page: query.page, pageSize: query.pageSize, totalExact: true };
      }
    } else {
      pinnedLeadIds = importBatchFilter.leadIds;
    }
  }
  if (pinnedLeadIds !== null && pinnedLeadIds.length > 0) {
    applyBoth((q) => q.in("id", pinnedLeadIds));
  }

  const ownerScope = resolveCounsellorListOwnerFilter(
    ctx,
    query.assignedToUserId?.split(",")[0] ?? null,
  );
  if (isCounsellorLeadScoped(ctx)) {
    // Counsellors may only list leads currently assigned to them.
    applyBoth((q) => q.eq("assigned_to_user_id", ctx.session.user.id));
  } else if (query.queue === "MY" || query.mine) {
    applyBoth((q) => q.eq("assigned_to_user_id", ctx.session.user.id));
  } else if (query.queue === "UNASSIGNED") {
    applyBoth((q) => q.is("assigned_to_user_id", null));
  } else if (query.queue === "ASSIGNED") {
    applyBoth((q) => q.not("assigned_to_user_id", "is", null));
  } else if (query.assignedToUserIds?.length > 1) {
    applyBoth((q) => q.in("assigned_to_user_id", query.assignedToUserIds));
  } else if (ownerScope.forcedOwnerId) {
    applyBoth((q) => q.eq("assigned_to_user_id", ownerScope.forcedOwnerId));
  } else if (query.assignedToUserId) {
    applyBoth((q) => q.eq("assigned_to_user_id", query.assignedToUserId.split(",")[0]));
  } else if (ownerScope.rejectUnassignedQueue) {
    // Non–unassigned viewers (counsellors/officers) never see unassigned rows in ALL.
    applyBoth((q) => q.not("assigned_to_user_id", "is", null));
  }

  const openStatusesForQueue = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
  if (query.queue === "QUALIFIED") {
    applyBoth((q) => q.eq("status", "QUALIFIED"));
  } else if (query.queue === "CONVERTED") {
    applyBoth((q) => q.eq("status", "CONVERTED"));
  } else if (query.queue === "UNASSIGNED") {
    applyBoth((q) => q.in("status", openStatusesForQueue));
  } else if (!drillDown?.suppressStatus) {
    const statusValues =
      query.statusValues?.length > 0
        ? query.statusValues
        : query.status !== "ALL"
          ? query.status.split(",").map((value) => value.trim()).filter(Boolean)
          : [];
    if (statusValues.length === 1) {
      applyBoth((q) => q.eq("status", statusValues[0]));
    } else if (statusValues.length > 1) {
      applyBoth((q) => q.in("status", statusValues));
    }
  }

  if (!drillDown?.suppressSource) {
    const sourceValues =
      query.sourceValues?.length > 0
        ? query.sourceValues
        : query.source !== "ALL"
          ? query.source.split(",").map((value) => value.trim()).filter(Boolean)
          : [];
    if (sourceValues.length > 0) {
      const sourcePlan = await resolveLeadSourceListFilterPlan(
        supabase,
        institutionId,
        sourceValues,
      );
      const sourceOr = buildLeadSourceOrFilter(sourcePlan);
      if (sourceOr) {
        applyBoth((q) => q.or(sourceOr));
      }
    }
  }
  if (query.closingSource && query.closingSource !== "ALL") {
    const { data: closingSourceRow } = await supabase
      .from("admission_lead_sources")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("code", query.closingSource)
      .maybeSingle();
    if (closingSourceRow?.id) {
      applyBoth((q) => q.eq("closing_source_id", closingSourceRow.id));
    }
  }
  if (!drillDown?.suppressProgramme) {
    const programmeIds =
      query.programmeIds?.length > 0
        ? query.programmeIds
        : query.programmeId
          ? query.programmeId.split(",").map((value) => value.trim()).filter(Boolean)
          : [];
    if (programmeIds.length === 1) {
      applyBoth((q) => q.eq("programme_id", programmeIds[0]));
    } else if (programmeIds.length > 1) {
      applyBoth((q) => q.in("programme_id", programmeIds));
    }
  }
  if (query.journey === "NOT_APPLIED") {
    applyBoth((q) => q.is("converted_application_id", null));
  } else if (query.journey === "HAS_APPLICATION") {
    applyBoth((q) => q.not("converted_application_id", "is", null));
  }
  if (query.campaign) {
    const campaignTerm = sanitizeSearchTerm(query.campaign);
    applyBoth((q) => q.ilike("external_form_or_campaign", `%${campaignTerm}%`));
  }

  // Added / Uploaded By — server-side on created_by (staff manual + backfilled import uploaders).
  const createdByIds =
    query.createdByUserIds?.length > 0
      ? query.createdByUserIds
      : query.createdByUserId
        ? query.createdByUserId.split(",").map((value: string) => value.trim()).filter(Boolean)
        : [];
  if (createdByIds.length === 1) {
    applyBoth((q) => q.eq("created_by", createdByIds[0]));
  } else if (createdByIds.length > 1) {
    applyBoth((q) => q.in("created_by", createdByIds));
  }

  // Vendor filter — prefer primary_source_id when catalogue ids provided; else source codes.
  const vendorSourceIds = query.vendorSourceIds ?? [];
  if (vendorSourceIds.length === 1) {
    applyBoth((q) => q.eq("primary_source_id", vendorSourceIds[0]));
  } else if (vendorSourceIds.length > 1) {
    applyBoth((q) => q.in("primary_source_id", vendorSourceIds));
  } else {
    const vendorCodes =
      query.vendorValues?.length > 0
        ? query.vendorValues
        : query.vendor && query.vendor !== "ALL"
          ? query.vendor.split(",").map((value: string) => value.trim()).filter(Boolean)
          : [];
    if (vendorCodes.length === 1) {
      applyBoth((q) => q.eq("source", vendorCodes[0]));
    } else if (vendorCodes.length > 1) {
      applyBoth((q) => q.in("source", vendorCodes));
    }
  }

  // Creation method — mapped to indexed/external columns (no full-table scan helpers).
  const creationMethods =
    query.creationMethodValues?.length > 0
      ? query.creationMethodValues
      : query.creationMethod && query.creationMethod !== "ALL"
        ? query.creationMethod.split(",").map((value: string) => value.trim()).filter(Boolean)
        : [];
  if (creationMethods.length > 0) {
    applyCreationMethodFilter(applyBoth, creationMethods);
  }

  const { resolveDateRangePreset } = await import("@/lib/admissions/date-range-presets");
  // Pinned ids (notification Open / command-center) must not be clipped by created_at presets.
  const createdRange =
    drillDown?.suppressCreated || (pinnedLeadIds !== null && pinnedLeadIds.length > 0)
      ? { from: null, to: null }
      : resolveDateRangePreset(
          query.createdPreset,
          query.createdFrom,
          query.createdTo,
          new Date(),
          timeZone,
        );
  if (createdRange.from) applyBoth((q) => q.gte("created_at", createdRange.from));
  if (createdRange.to) applyBoth((q) => q.lte("created_at", createdRange.to));

  // Import date range — constrains MANUAL_IMPORT leads by created_at (intake timestamp).
  const importRange = resolveDateRangePreset(
    query.importPreset,
    query.importFrom,
    query.importTo,
    new Date(),
    timeZone,
  );
  if (importRange.from || importRange.to) {
    applyBoth((q) => q.eq("external_provider", "MANUAL_IMPORT"));
    if (importRange.from) applyBoth((q) => q.gte("created_at", importRange.from));
    if (importRange.to) applyBoth((q) => q.lte("created_at", importRange.to));
  }

  const activityRange = resolveDateRangePreset(
    query.activityPreset,
    query.activityFrom,
    query.activityTo,
    new Date(),
    timeZone,
  );
  if (activityRange.from) applyBoth((q) => q.gte("updated_at", activityRange.from));
  if (activityRange.to) applyBoth((q) => q.lte("updated_at", activityRange.to));

  const followUpRange = resolveDateRangePreset(
    query.followUpPreset,
    query.followUpFrom,
    query.followUpTo,
    new Date(),
    timeZone,
  );
  if (followUpRange.from || followUpRange.to) {
    applyBoth((q) => q.not("next_follow_up_at", "is", null));
    if (followUpRange.from) applyBoth((q) => q.gte("next_follow_up_at", followUpRange.from));
    if (followUpRange.to) applyBoth((q) => q.lte("next_follow_up_at", followUpRange.to));
  }

  const openStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
  const now = new Date();
  const { resolveInstitutionDateRange } = await import(
    "@/lib/admissions/institution-date-range"
  );
  const todayRange = resolveInstitutionDateRange({ preset: "TODAY", timeZone, now });
  const todayStart = todayRange.fromIso!;
  const todayEnd = todayRange.toIso!;

  if (query.queue === "OVERDUE" || query.followUpDue === "OVERDUE") {
    applyBoth((q) =>
      q.in("status", openStatuses).not("next_follow_up_at", "is", null).lt("next_follow_up_at", todayStart),
    );
  } else if (query.queue === "NEEDS_FOLLOW_UP" || query.followUpDue === "TODAY") {
    applyBoth((q) =>
      q
        .in("status", openStatuses)
        .not("next_follow_up_at", "is", null)
        .gte("next_follow_up_at", todayStart)
        .lte("next_follow_up_at", todayEnd),
    );
  } else if (query.followUpDue === "UPCOMING") {
    applyBoth((q) =>
      q.in("status", openStatuses).not("next_follow_up_at", "is", null).gt("next_follow_up_at", todayEnd),
    );
  }

  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const trimmed = term.trim();
    // Maintain 100% search parity across all 6 GIN-trigram indexed columns.
    // If the input matches a valid phone digit pattern (7-15 digits), also include
    // the stored generated canonical mobile column to leverage its B-tree index
    // (admission_leads_open_mobile_canonical_idx) for instant sub-millisecond seeks.
    const searchColumns = ["lead_number", "first_name", "middle_name", "last_name", "email", "mobile"];
    const ilikeFilters = postgrestIlikeOr(searchColumns, term);
    
    // Check for E.164 / numeric phone match to augment with B-tree canonical seek
    const phoneDigits = trimmed.replace(/\D/g, "");
    if (phoneDigits.length >= 7 && phoneDigits.length <= 15 && ilikeFilters) {
      // Clean canonical representation (last 10 digits for India or full digits)
      const canonical = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : phoneDigits;
      applyBoth((q) => q.or(`mobile_canonical.eq."${canonical}",${ilikeFilters}`));
    } else if (ilikeFilters) {
      applyBoth((q) => q.or(ilikeFilters));
    }
  }

  // Service-role select includes exact count; RLS path keeps has-more heuristic only.
  const pageStartedAt = Date.now();
  const pageResult = await Promise.resolve(request).then((res) => ({
    ...res,
    ms: Date.now() - pageStartedAt,
  }));
  let { data, count, ms: pageMs } = pageResult;
  const { error } = pageResult;

  // PostgREST returns PGRST103 ("Requested range not satisfiable") when an out-of-range
  // offset exceeds the filtered result set. Recover gracefully by clamping to the final
  // valid page instead of throwing "Leads could not be loaded."
  const isRangeOverflow = error?.code === "PGRST103" && !useKeyset && !countOnly && from > 0;
  if (error && !isRangeOverflow) {
    throwLeadListReadError(error, "page", pageMs);
  }

  if (countOnly) {
    const exactTotal =
      typeof count === "number" && Number.isFinite(count) && count >= 0 ? count : 0;
    return {
      rows: [],
      total: exactTotal,
      page: query.page,
      pageSize: query.pageSize,
      totalExact: typeof count === "number" && Number.isFinite(count) && count >= 0,
    };
  }

  let resolvedPage = query.page;
  let resolvedFrom = from;
  let exactTotal =
    wantExactCount && typeof count === "number" && Number.isFinite(count) && count >= 0
      ? count
      : null;

  if (isRangeOverflow) {
    const countProbe = await Promise.resolve(request.range(0, 0));
    pageMs += Date.now() - pageStartedAt;
    if (countProbe.error && countProbe.error.code !== "PGRST103") {
      throwLeadListReadError(countProbe.error, "count", pageMs);
    }
    const probedTotal =
      typeof countProbe.count === "number" &&
      Number.isFinite(countProbe.count) &&
      countProbe.count >= 0
        ? countProbe.count
        : 0;
    exactTotal = probedTotal;
    count = probedTotal;
    if (probedTotal === 0) {
      data = [];
      resolvedPage = 1;
      resolvedFrom = 0;
    } else {
      resolvedPage = Math.max(1, Math.ceil(probedTotal / query.pageSize));
      resolvedFrom = (resolvedPage - 1) * query.pageSize;
      const clampedResult = await Promise.resolve(
        request.range(resolvedFrom, resolvedFrom + query.pageSize - 1),
      );
      if (clampedResult.error) {
        throwLeadListReadError(clampedResult.error, "page", pageMs);
      }
      data = clampedResult.data;
    }
  }

  // Clamp out-of-range page requests (e.g. ?page=12 when 423 records have 9 pages)
  // back to the final valid page so the user never lands on an empty page past the end.
  if (!isRangeOverflow && exactTotal != null && !useKeyset) {
    const maxPages = Math.max(1, Math.ceil(exactTotal / query.pageSize));
    if (resolvedPage > maxPages) {
      resolvedPage = maxPages;
      resolvedFrom = (resolvedPage - 1) * query.pageSize;
      if (exactTotal > 0) {
        const clampStartedAt = Date.now();
        const clampedResult = await Promise.resolve(
          request.range(resolvedFrom, resolvedFrom + query.pageSize - 1),
        );
        pageMs += Date.now() - clampStartedAt;
        if (clampedResult.error) {
          throwLeadListReadError(clampedResult.error, "page", pageMs);
        }
        data = clampedResult.data;
        if (
          typeof clampedResult.count === "number" &&
          Number.isFinite(clampedResult.count) &&
          clampedResult.count >= 0
        ) {
          count = clampedResult.count;
          exactTotal = clampedResult.count;
        }
      }
    }
  }

  const hydrateStartedAt = Date.now();
  // Related labels and attribution still follow their own table policies.
  const hydrationClient = access?.authenticated ?? supabase;
  const mapped = await hydrateLeadDeskPageRows(
    hydrationClient,
    institutionId,
    (data ?? []) as Record<string, unknown>[],
    access?.supabase ?? hydrationClient,
  );
  const rows = query.skipAttribution
    ? mapped.map((row) => ({ ...row }))
    : await enrichLeadContributionAttribution(hydrationClient, institutionId, mapped);
  const hydrateMs = Date.now() - hydrateStartedAt;

  const mightHaveMore = rows.length >= query.pageSize;
  // Keyset windows report has-more relative to the requested page number (UI still page-based).
  const totalBase = useKeyset ? Math.max(0, (resolvedPage - 1) * query.pageSize) : resolvedFrom;

  // Resilient count resolution: when not using keyset and fewer than pageSize rows
  // are returned (on page 1 or any non-empty final page), total is deterministically
  // resolvedFrom + rows.length.
  if (exactTotal == null && !useKeyset && rows.length < query.pageSize) {
    if (resolvedFrom === 0 || rows.length > 0) {
      exactTotal = resolvedFrom + rows.length;
    }
  }

  const total =
    exactTotal != null
      ? exactTotal
      : mightHaveMore
        ? totalBase + query.pageSize + 1
        : totalBase + rows.length;
  const countMs = exactTotal != null ? pageMs : 0;

  // Successful empty reads must surface as empty-state UI, never as load failures.
  if (rows.length === 0 && total === 0) {
    logger.info("Admissions lead list empty", {
      pageMs,
      hydrateMs,
      countMs,
      queue: query.queue,
      page: resolvedPage,
    });
  } else if (pageMs + hydrateMs >= 2_000 || countMs >= 2_000) {
    logger.warn("Admissions lead list slow", {
      pageMs,
      hydrateMs,
      countMs,
      rows: rows.length,
      total,
      pageSize: query.pageSize,
    });
  }

  return {
    rows,
    total,
    page: resolvedPage,
    pageSize: query.pageSize,
    totalExact: exactTotal != null,
  };
}

function isPostgresStatementTimeout(error: { code?: string; message?: string } | null | undefined) {
  const code = error?.code ?? "";
  const detail = error?.message ?? "";
  // Only SQLSTATE 57014 / explicit statement cancellation — never generic fetch "timeout".
  return code === "57014" || /canceling statement due to statement timeout/i.test(detail);
}

function isTransientUpstreamTimeout(error: { code?: string; message?: string } | null | undefined) {
  if (isPostgresStatementTimeout(error)) return false;
  const detail = error?.message ?? "";
  return /timed?\s*out|timeout|ETIMEDOUT|ECONNRESET|network/i.test(detail);
}

function throwLeadListReadError(
  error: { code?: string; message?: string },
  phase: "page" | "count",
  durationMs: number,
): never {
  const code = error.code ?? "UNKNOWN";
  logger.error("Admissions lead list failed", { code, phase, durationMs });
  if (isPostgresStatementTimeout(error)) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Leads are taking too long to load under current load. Please retry.",
    );
  }
  if (isTransientUpstreamTimeout(error)) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Leads could not be loaded because the connection timed out. Please retry.",
    );
  }
  throw new AppError("INTERNAL_ERROR");
}

type ImportBatchLeadFilter =
  | { mode: "empty" }
  | { mode: "ids"; leadIds: string[] }
  | { mode: "inner_join" };

const IMPORT_BATCH_ID_IN_THRESHOLD = 200;

/**
 * Resolves leads belonging to a specific bulk import batch by unique batch ID.
 * - Uses SQL INNER JOIN on admission_lead_source_attributions for large batches (>200 rows)
 *   so filtering scales to lakhs of leads without hitting URL query length limits.
 * - For smaller/historical batches (<=200 rows), unions attributions, LEAD_IMPORTED
 *   assignment events, and ACCEPTED import rows so attribution is preserved across
 *   historical imports and counsellor reassignments.
 */
async function resolveImportBatchLeadFilter(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST client
  supabase: any,
  institutionId: string,
  importBatchId: string,
): Promise<ImportBatchLeadFilter> {
  const { data: attrRows, error: attrErr } = await supabase
    .from("admission_lead_source_attributions")
    .select("lead_id")
    .eq("institution_id", institutionId)
    .eq("import_batch_id", importBatchId)
    .limit(IMPORT_BATCH_ID_IN_THRESHOLD + 1);

  if (!attrErr && Array.isArray(attrRows) && attrRows.length > IMPORT_BATCH_ID_IN_THRESHOLD) {
    return { mode: "inner_join" };
  }

  const [eventRes, importRowRes] = await Promise.all([
    supabase
      .from("admission_lead_assignment_events")
      .select("lead_id")
      .eq("institution_id", institutionId)
      .eq("import_batch_id", importBatchId)
      .limit(IMPORT_BATCH_ID_IN_THRESHOLD + 1),
    supabase
      .from("admission_lead_import_rows")
      .select("created_lead_id")
      .eq("institution_id", institutionId)
      .eq("batch_id", importBatchId)
      .eq("status", "ACCEPTED")
      .not("created_lead_id", "is", null)
      .limit(IMPORT_BATCH_ID_IN_THRESHOLD + 1),
  ]);

  const ids = new Set<string>();
  for (const row of (attrRows ?? []) as Array<{ lead_id?: string | null }>) {
    if (row.lead_id) ids.add(row.lead_id);
  }
  for (const row of (eventRes.data ?? []) as Array<{ lead_id?: string | null }>) {
    if (row.lead_id) ids.add(row.lead_id);
  }
  for (const row of (importRowRes.data ?? []) as Array<{ created_lead_id?: string | null }>) {
    if (row.created_lead_id) ids.add(row.created_lead_id);
  }

  if (ids.size === 0) return { mode: "empty" };
  if (ids.size > IMPORT_BATCH_ID_IN_THRESHOLD && (attrRows?.length ?? 0) > 0) {
    return { mode: "inner_join" };
  }
  return { mode: "ids", leadIds: Array.from(ids) };
}

/**
 * Loads authorized Bulk Import Name filter options for the Lead Desk.
 * - Keyed by unique batch ID; preserves original source_filename without fabricating missing names.
 * - Scoped by institution, REAL/TEST isolation, and counsellor assignment permissions.
 */
export async function listLeadDeskImportBatchOptions(options?: {
  ctx?: AdmissionsAccessContext;
  timeZone?: string | null;
}): Promise<LeadDeskImportBatchOption[]> {
  requireConfigured();
  const ctx = options?.ctx ?? (await requireAdmissionsUser());
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  if (!actorUserId) return [];

  const access = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(institutionId, actorUserId)
    : null;
  if (access?.empty) return [];

  const db = access?.supabase ?? (await createAuthenticatedServerClient());
  const { data: batchRows, error: batchError } = await db
    .from("admission_lead_import_batches")
    .select("id, source_filename, uploaded_at, uploaded_by, accepted_rows, status")
    .eq("institution_id", institutionId)
    .in("status", ["IMPORTED", "PARTIAL", "COMPLETED"])
    .gt("accepted_rows", 0)
    .order("uploaded_at", { ascending: false })
    .limit(200);

  if (batchError || !batchRows || batchRows.length === 0) return [];

  type BatchRow = {
    id: string;
    source_filename: string | null;
    uploaded_at: string;
    uploaded_by: string | null;
  };
  let visibleBatches = (batchRows as BatchRow[]).filter(
    (row) => typeof row.source_filename === "string" && row.source_filename.trim().length > 0,
  );
  if (visibleBatches.length === 0) return [];

  const counsellorScoped = isCounsellorLeadScoped(ctx) || Boolean(access?.assignedToUserId);
  if (counsellorScoped) {
    // Counsellors only see import batches that contain at least one lead currently assigned to them
    // within their authorized REAL/TEST scope.
    let leadQuery = db
      .from("admission_leads")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("assigned_to_user_id", actorUserId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(1000);
    if (access) leadQuery = applyLeadReadAccess(leadQuery, access);
    const { data: myLeadRows } = await leadQuery;
    const myLeadIds = ((myLeadRows ?? []) as Array<{ id: string }>).map((r) => r.id);
    if (myLeadIds.length === 0) return [];

    const allowedBatchIds = new Set<string>();
    const CHUNK = 200;
    for (let i = 0; i < myLeadIds.length; i += CHUNK) {
      const slice = myLeadIds.slice(i, i + CHUNK);
      const [attrRes, evRes] = await Promise.all([
        db
          .from("admission_lead_source_attributions")
          .select("import_batch_id")
          .eq("institution_id", institutionId)
          .in("lead_id", slice)
          .not("import_batch_id", "is", null),
        db
          .from("admission_lead_assignment_events")
          .select("import_batch_id")
          .eq("institution_id", institutionId)
          .in("lead_id", slice)
          .not("import_batch_id", "is", null),
      ]);
      for (const row of (attrRes.data ?? []) as Array<{ import_batch_id?: string | null }>) {
        if (row.import_batch_id) allowedBatchIds.add(row.import_batch_id);
      }
      for (const row of (evRes.data ?? []) as Array<{ import_batch_id?: string | null }>) {
        if (row.import_batch_id) allowedBatchIds.add(row.import_batch_id);
      }
    }
    visibleBatches = visibleBatches.filter((batch) => allowedBatchIds.has(batch.id));
  } else if (access) {
    // Enforce REAL/TEST isolation on batch metadata via uploader data_class (tiny PK lookup).
    const uploaderIds = Array.from(
      new Set(
        visibleBatches
          .map((batch) => batch.uploaded_by)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    if (uploaderIds.length > 0) {
      const { data: uploaderRows } = await db
        .from("users")
        .select("id, data_class")
        .in("id", uploaderIds);
      const uploaderClass = new Map<string, string>();
      for (const row of (uploaderRows ?? []) as Array<{ id: string; data_class?: string | null }>) {
        uploaderClass.set(row.id, (row.data_class ?? "REAL").toUpperCase());
      }
      const actorIsTestOnly = !access.includeUnscoped && access.scopeIds.length > 0;
      const { data: actorUser } = await db
        .from("users")
        .select("data_class")
        .eq("id", actorUserId)
        .maybeSingle();
      const actorClass = ((actorUser as { data_class?: string | null } | null)?.data_class ?? "REAL").toUpperCase();
      if (actorClass === "TEST" || actorIsTestOnly) {
        visibleBatches = visibleBatches.filter(
          (batch) => !batch.uploaded_by || uploaderClass.get(batch.uploaded_by) === "TEST",
        );
      } else {
        visibleBatches = visibleBatches.filter(
          (batch) => !batch.uploaded_by || uploaderClass.get(batch.uploaded_by) !== "TEST",
        );
      }
    }
  }

  return formatLeadImportBatchOptions(visibleBatches, options?.timeZone ?? null);
}

/**
 * Loads the automatic, deduplicated Lead Source filter option list.
 * Combines all institution catalogue sources (active + historical inactive) with
 * any observed unmapped lead source codes within the caller's authorized scope.
 */
export async function listLeadDeskSourceFilterOptions(options?: {
  ctx?: AdmissionsAccessContext;
}): Promise<AdmissionLeadSourceOption[]> {
  requireConfigured();
  const ctx = options?.ctx ?? (await requireAdmissionsUser());
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  if (!actorUserId) return [];

  const access = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(institutionId, actorUserId)
    : null;
  if (access?.empty) return [];

  const db = access?.supabase ?? (await createAuthenticatedServerClient());
  const counsellorScoped = isCounsellorLeadScoped(ctx) || Boolean(access?.assignedToUserId);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  let unmappedLeadQuery: any = db
    .from("admission_leads")
    .select("source")
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .is("primary_source_id", null)
    .not("source", "is", null)
    .limit(500);
  if (counsellorScoped) {
    unmappedLeadQuery = unmappedLeadQuery.eq("assigned_to_user_id", actorUserId);
  }
  if (access) {
    unmappedLeadQuery = applyLeadReadAccess(unmappedLeadQuery, access);
  }

  const [catalogueRes, unmappedRes] = await Promise.all([
    db
      .from("admission_lead_sources")
      .select("id, code, name, category, is_active")
      .eq("institution_id", institutionId)
      .order("name", { ascending: true }),
    unmappedLeadQuery,
  ]);

  const catalogueSources = (catalogueRes.data ?? []) as AdmissionLeadSourceOption[];
  const observedLeadSources = ((unmappedRes.data ?? []) as Array<{ source?: string | null }>).map(
    (row) => row.source,
  );

  return buildLeadDeskSourceFilterOptions({
    catalogueSources,
    observedLeadSources,
  });
}

type LeadDeskQueueFilterQuery = ReturnType<typeof admissionsLeadsListQuerySchema.parse>;

/** Stable badge-cache fragment. Ignores page, queue chip, and sort — those do not change badge totals. */
function queueFilterFingerprint(filters: LeadDeskQueueFilterQuery): string {
  return JSON.stringify({
    status: filters.status,
    statusValues: filters.statusValues,
    source: filters.source,
    sourceValues: filters.sourceValues,
    closingSource: filters.closingSource,
    programmeId: filters.programmeId,
    programmeIds: filters.programmeIds,
    assignedToUserId: filters.assignedToUserId,
    assignedToUserIds: filters.assignedToUserIds,
    journey: filters.journey,
    campaign: filters.campaign,
    createdByUserId: filters.createdByUserId,
    createdByUserIds: filters.createdByUserIds,
    vendor: filters.vendor,
    vendorValues: filters.vendorValues,
    vendorSourceIds: filters.vendorSourceIds,
    creationMethod: filters.creationMethod,
    creationMethodValues: filters.creationMethodValues,
    createdPreset: filters.createdPreset,
    createdFrom: filters.createdFrom,
    createdTo: filters.createdTo,
    importPreset: filters.importPreset,
    importFrom: filters.importFrom,
    importTo: filters.importTo,
    activityPreset: filters.activityPreset,
    activityFrom: filters.activityFrom,
    activityTo: filters.activityTo,
    followUpPreset: filters.followUpPreset,
    followUpFrom: filters.followUpFrom,
    followUpTo: filters.followUpTo,
    followUpDue: filters.followUpDue,
    search: filters.search,
  });
}

type LeadDeskQueueBadgeFilterPlan = {
  filters: LeadDeskQueueFilterQuery;
  closingSourceId: string | null;
  sourceFilter: LeadSourceListFilterPlan | null;
  importBatchFilter: ImportBatchLeadFilter | null;
  createdFrom: string | null;
  createdTo: string | null;
  importFrom: string | null;
  importTo: string | null;
  activityFrom: string | null;
  activityTo: string | null;
  followUpFrom: string | null;
  followUpTo: string | null;
  todayStart: string;
  todayEnd: string;
};

async function resolveLeadSourceListFilterPlan(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST client
  supabase: any,
  institutionId: string,
  sourceValues: string[],
): Promise<LeadSourceListFilterPlan> {
  const { codes, includeUnassigned } = partitionLeadSourceFilterValues(sourceValues);
  let sourceIds: string[] = [];
  const normalizedCodes = new Set<string>(codes);
  if (codes.length > 0) {
    const upperSet = new Set(codes.map((c) => c.trim().toUpperCase()));
    const { data } = await supabase
      .from("admission_lead_sources")
      .select("id, code")
      .eq("institution_id", institutionId);
    const matched = ((data ?? []) as Array<{ id: string; code: string }>).filter((row) =>
      upperSet.has((row.code ?? "").trim().toUpperCase()),
    );
    sourceIds = matched.map((row) => row.id);
    for (const row of matched) {
      if (row.code) normalizedCodes.add(row.code);
    }
  }
  return { codes: Array.from(normalizedCodes), sourceIds, includeUnassigned };
}

async function buildLeadDeskQueueBadgeFilterPlan(input: {
  institutionId: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST client
  supabase: any;
  timeZone: string | null;
  todayStart: string;
  todayEnd: string;
  filters: LeadDeskQueueFilterQuery;
}): Promise<LeadDeskQueueBadgeFilterPlan> {
  const { resolveDateRangePreset } = await import("@/lib/admissions/date-range-presets");
  const filters = input.filters;
  let closingSourceId: string | null = null;
  if (filters.closingSource && filters.closingSource !== "ALL") {
    const { data: closingSourceRow } = await input.supabase
      .from("admission_lead_sources")
      .select("id")
      .eq("institution_id", input.institutionId)
      .ilike("code", filters.closingSource)
      .maybeSingle();
    closingSourceId = closingSourceRow?.id ?? null;
  }
  const sourceValues =
    filters.sourceValues?.length > 0
      ? filters.sourceValues
      : filters.source !== "ALL"
        ? filters.source.split(",").map((value) => value.trim()).filter(Boolean)
        : [];
  const sourceFilter =
    sourceValues.length > 0
      ? await resolveLeadSourceListFilterPlan(
          input.supabase,
          input.institutionId,
          sourceValues,
        )
      : null;
  const importBatchFilter = filters.importBatchId
    ? await resolveImportBatchLeadFilter(
        input.supabase,
        input.institutionId,
        filters.importBatchId,
      )
    : null;
  const createdRange = resolveDateRangePreset(
    filters.createdPreset,
    filters.createdFrom,
    filters.createdTo,
    new Date(),
    input.timeZone,
  );
  const importRange = resolveDateRangePreset(
    filters.importPreset,
    filters.importFrom,
    filters.importTo,
    new Date(),
    input.timeZone,
  );
  const activityRange = resolveDateRangePreset(
    filters.activityPreset,
    filters.activityFrom,
    filters.activityTo,
    new Date(),
    input.timeZone,
  );
  const followUpRange = resolveDateRangePreset(
    filters.followUpPreset,
    filters.followUpFrom,
    filters.followUpTo,
    new Date(),
    input.timeZone,
  );
  return {
    filters,
    closingSourceId,
    sourceFilter,
    importBatchFilter,
    createdFrom: createdRange.from,
    createdTo: createdRange.to,
    importFrom: importRange.from,
    importTo: importRange.to,
    activityFrom: activityRange.from,
    activityTo: activityRange.to,
    followUpFrom: followUpRange.from,
    followUpTo: followUpRange.to,
    todayStart: input.todayStart,
    todayEnd: input.todayEnd,
  };
}

/**
 * Shared Lead Desk filters for queue badge KPIs.
 * Intentionally ignores `queue` / `mine` so badges stay a breakdown inside the filter set.
 */
function applyLeadDeskQueueBadgeFilterPlan(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  q: any,
  plan: LeadDeskQueueBadgeFilterPlan | null,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
): any {
  if (!plan) return q;
  const filters = plan.filters;
  let next = q;

  const statusValues =
    filters.statusValues?.length > 0
      ? filters.statusValues
      : filters.status !== "ALL"
        ? filters.status.split(",").map((value) => value.trim()).filter(Boolean)
        : [];
  if (statusValues.length === 1) next = next.eq("status", statusValues[0]);
  else if (statusValues.length > 1) next = next.in("status", statusValues);

  if (plan.sourceFilter) {
    const sourceOr = buildLeadSourceOrFilter(plan.sourceFilter);
    if (sourceOr) next = next.or(sourceOr);
  }

  if (plan.closingSourceId) next = next.eq("closing_source_id", plan.closingSourceId);

  const programmeIds =
    filters.programmeIds?.length > 0
      ? filters.programmeIds
      : filters.programmeId
        ? filters.programmeId.split(",").map((value) => value.trim()).filter(Boolean)
        : [];
  if (programmeIds.length === 1) next = next.eq("programme_id", programmeIds[0]);
  else if (programmeIds.length > 1) next = next.in("programme_id", programmeIds);

  if (filters.assignedToUserIds?.length > 1) {
    next = next.in("assigned_to_user_id", filters.assignedToUserIds);
  } else if (filters.assignedToUserId) {
    next = next.eq("assigned_to_user_id", filters.assignedToUserId.split(",")[0]);
  }

  if (filters.journey === "NOT_APPLIED") next = next.is("converted_application_id", null);
  else if (filters.journey === "HAS_APPLICATION") {
    next = next.not("converted_application_id", "is", null);
  }

  if (filters.campaign) {
    const campaignTerm = sanitizeSearchTerm(filters.campaign);
    next = next.ilike("external_form_or_campaign", `%${campaignTerm}%`);
  }

  const createdByIds =
    filters.createdByUserIds?.length > 0
      ? filters.createdByUserIds
      : filters.createdByUserId
        ? filters.createdByUserId.split(",").map((value: string) => value.trim()).filter(Boolean)
        : [];
  if (createdByIds.length === 1) next = next.eq("created_by", createdByIds[0]);
  else if (createdByIds.length > 1) next = next.in("created_by", createdByIds);

  const vendorSourceIds = filters.vendorSourceIds ?? [];
  if (vendorSourceIds.length === 1) next = next.eq("primary_source_id", vendorSourceIds[0]);
  else if (vendorSourceIds.length > 1) next = next.in("primary_source_id", vendorSourceIds);
  else {
    const vendorCodes =
      filters.vendorValues?.length > 0
        ? filters.vendorValues
        : filters.vendor && filters.vendor !== "ALL"
          ? filters.vendor.split(",").map((value: string) => value.trim()).filter(Boolean)
          : [];
    if (vendorCodes.length === 1) next = next.eq("source", vendorCodes[0]);
    else if (vendorCodes.length > 1) next = next.in("source", vendorCodes);
  }

  const creationMethods =
    filters.creationMethodValues?.length > 0
      ? filters.creationMethodValues
      : filters.creationMethod && filters.creationMethod !== "ALL"
        ? filters.creationMethod.split(",").map((value: string) => value.trim()).filter(Boolean)
        : [];
  if (creationMethods.length > 0) {
    const applyBoth = (fn: (builder: typeof next) => typeof next) => {
      next = fn(next);
    };
    applyCreationMethodFilter(applyBoth, creationMethods);
  }

  if (plan.createdFrom) next = next.gte("created_at", plan.createdFrom);
  if (plan.createdTo) next = next.lte("created_at", plan.createdTo);

  if (plan.importFrom || plan.importTo) {
    next = next.eq("external_provider", "MANUAL_IMPORT");
    if (plan.importFrom) next = next.gte("created_at", plan.importFrom);
    if (plan.importTo) next = next.lte("created_at", plan.importTo);
  }

  if (plan.activityFrom) next = next.gte("updated_at", plan.activityFrom);
  if (plan.activityTo) next = next.lte("updated_at", plan.activityTo);

  if (plan.followUpFrom || plan.followUpTo) {
    next = next.not("next_follow_up_at", "is", null);
    if (plan.followUpFrom) next = next.gte("next_follow_up_at", plan.followUpFrom);
    if (plan.followUpTo) next = next.lte("next_follow_up_at", plan.followUpTo);
  }

  const openStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
  if (filters.followUpDue === "OVERDUE") {
    next = next
      .in("status", openStatuses)
      .not("next_follow_up_at", "is", null)
      .lt("next_follow_up_at", plan.todayStart);
  } else if (filters.followUpDue === "TODAY") {
    next = next
      .in("status", openStatuses)
      .not("next_follow_up_at", "is", null)
      .gte("next_follow_up_at", plan.todayStart)
      .lte("next_follow_up_at", plan.todayEnd);
  } else if (filters.followUpDue === "UPCOMING") {
    next = next
      .in("status", openStatuses)
      .not("next_follow_up_at", "is", null)
      .gt("next_follow_up_at", plan.todayEnd);
  }

  if (filters.search) {
    const term = sanitizeSearchTerm(filters.search);
    const trimmed = term.trim();
    const searchColumns = [
      "lead_number",
      "first_name",
      "middle_name",
      "last_name",
      "email",
      "mobile",
    ];
    const ilikeFilters = postgrestIlikeOr(searchColumns, term);
    const phoneDigits = trimmed.replace(/\D/g, "");
    if (phoneDigits.length >= 7 && phoneDigits.length <= 15 && ilikeFilters) {
      const canonical = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : phoneDigits;
      next = next.or(`mobile_canonical.eq."${canonical}",${ilikeFilters}`);
    } else if (ilikeFilters) {
      next = next.or(ilikeFilters);
    }
  }

  return next;
}

/**
 * Exact queue KPIs via indexed head counts (service role).
 * Do NOT select all lean rows — PostgREST max_rows (~1000) under-counts 5k desks
 * and made Total Leads / footer show ~1201 instead of ~5001.
 */
async function countLeadQueuesByIndexedHeadCounts(input: {
  ctx: AdmissionsAccessContext;
  institutionId: string;
  counsellorScoped: boolean;
  todayStart: string;
  todayEnd: string;
  leadIds: string[] | null;
  /** Dashboard only needs ALL / UNASSIGNED / NEEDS_FOLLOW_UP / OVERDUE. */
  profile?: "full" | "dashboard";
  /** Lead Desk list filters (queue ignored) so badge totals match the filtered table. */
  filters?: LeadDeskQueueFilterQuery | null;
  timeZone?: string | null;
}) {
  const openStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
  const userId = input.ctx.session.user.id;
  const profile = input.profile ?? "full";
  const empty = {
    ALL: 0,
    MY: 0,
    UNASSIGNED: 0,
    ASSIGNED: 0,
    NEEDS_FOLLOW_UP: 0,
    OVERDUE: 0,
    QUALIFIED: 0,
    CONVERTED: 0,
  };

  // Never use an empty or failed drill-down result to return unrestricted leads.
  if (input.leadIds !== null && input.leadIds.length === 0) {
    return empty;
  }

  const access = await loadServiceLeadReadAccess(input.institutionId, userId);
  if (access.empty) return empty;
  // Validated server context only — never trust client-supplied authz flags.
  const counsellorScopedInput = Boolean(input.counsellorScoped);
  const counsellorScoped = counsellorScopedInput || access.assignedToUserId !== null;
  const canViewUnassigned = Boolean(input.ctx.canViewUnassignedLeads);
  const excludeUnassigned = !canViewUnassigned;
  const hasDeskFilters = Boolean(input.filters);
  const queueCacheKey =
    input.leadIds !== null && input.leadIds.length > 0
      ? null
      : [
          ...buildLeadQueueCountCacheKeyParts({
            institutionId: input.institutionId,
            actorUserId: userId,
            profile,
            assignedToUserId: access.assignedToUserId,
            counsellorScoped: counsellorScopedInput,
            excludeUnassigned,
            includeUnscoped: access.includeUnscoped,
            scopeIds: access.scopeIds,
            todayStart: input.todayStart,
            todayEnd: input.todayEnd,
          }),
          input.filters ? queueFilterFingerprint(input.filters) : "",
        ].join("|");
  if (queueCacheKey) {
    const cached = readQueueCountCache(queueCacheKey);
    if (cached) return cached;
  }

  const filterPlan = input.filters
    ? await buildLeadDeskQueueBadgeFilterPlan({
        institutionId: input.institutionId,
        supabase: access.supabase,
        timeZone: input.timeZone ?? null,
        todayStart: input.todayStart,
        todayEnd: input.todayEnd,
        filters: input.filters,
      })
    : null;

  const startedAt = Date.now();

  // Single-pass SECURITY DEFINER aggregation (service_role only) — avoids 4–8 exact
  // COUNT heads that timed out at ~12–14s for 20k-lead counsellor portfolios.
  // Desk list filters still use indexed heads below (filter predicates are dynamic).
  if (!hasDeskFilters && typeof access.supabase.rpc === "function") {
    const { data: rpcCounts, error: rpcError } = await access.supabase.rpc(
      "count_admission_lead_queues_scoped",
      {
        p_institution_id: input.institutionId,
        p_actor_user_id: userId,
        p_assigned_to_user_id: access.assignedToUserId,
        p_scope_ids: access.scopeIds,
        p_include_unscoped: access.includeUnscoped,
        p_today_start: input.todayStart,
        p_today_end: input.todayEnd,
        p_lead_ids: input.leadIds,
        // Pass discrete flags — do not OR excludeUnassigned into counsellorScoped.
        p_counsellor_scoped: counsellorScopedInput,
        p_exclude_unassigned: excludeUnassigned,
        p_profile: profile,
      },
    );
    if (!rpcError && rpcCounts && typeof rpcCounts === "object") {
      const row = rpcCounts as Record<string, unknown>;
      const counts = {
        ALL: Number(row.ALL ?? 0),
        MY: Number(row.MY ?? 0),
        UNASSIGNED: Number(row.UNASSIGNED ?? 0),
        ASSIGNED: Number(row.ASSIGNED ?? 0),
        NEEDS_FOLLOW_UP: Number(row.NEEDS_FOLLOW_UP ?? 0),
        OVERDUE: Number(row.OVERDUE ?? 0),
        QUALIFIED: Number(row.QUALIFIED ?? 0),
        CONVERTED: Number(row.CONVERTED ?? 0),
      };
      const ms = Date.now() - startedAt;
      if (ms >= 1_000) {
        logger.warn("Admissions lead queue scoped RPC slow", { ms, profile });
      }
      return queueCacheKey ? writeQueueCountCache(queueCacheKey, counts) : counts;
    }
    if (rpcError && rpcError.code !== "PGRST202" && rpcError.code !== "42883") {
      // Missing function → fall through to indexed heads. Other errors: log and fall through.
      logger.warn("Admissions lead queue scoped RPC unavailable", {
        code: rpcError.code ?? "UNKNOWN",
      });
    }
  }

  if (filterPlan?.importBatchFilter?.mode === "empty") {
    return empty;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  const base = (): any => {
    const useBatchInnerJoin = filterPlan?.importBatchFilter?.mode === "inner_join";
    const selectExpr = useBatchInnerJoin
      ? "id, admission_lead_source_attributions!admission_lead_source_attributions_lead_fkey!inner(import_batch_id)"
      : "id";
    let q = access.supabase
      .from("admission_leads")
      .select(selectExpr, { count: "exact", head: true })
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null);
    if (useBatchInnerJoin && filterPlan?.filters.importBatchId) {
      q = q.eq(
        "admission_lead_source_attributions.import_batch_id",
        filterPlan.filters.importBatchId,
      );
    }
    if (filterPlan?.importBatchFilter?.mode === "ids") {
      q = q.in("id", filterPlan.importBatchFilter.leadIds);
    }
    if (input.leadIds !== null && input.leadIds.length > 0) {
      q = q.in("id", input.leadIds);
    }
    if (input.counsellorScoped && !access.assignedToUserId) {
      q = q.eq("assigned_to_user_id", userId);
    } else if (!canViewUnassigned) {
      q = q.not("assigned_to_user_id", "is", null);
    }
    q = applyLeadReadAccess(q, access);
    return applyLeadDeskQueueBadgeFilterPlan(q, filterPlan);
  };

  const zeroResult = { count: 0, error: null as { code?: string; message?: string } | null };
  const hideUnassigned = counsellorScopedInput || excludeUnassigned;
  type HeadResult = {
    count?: number | null;
    error?: { code?: string; message?: string } | null;
  };

  // Serialize head counts (not Promise.all) so a hot 20k-portfolio desk does not
  // open 4–8 concurrent exact COUNT statements against the same assignee slice.
  // A statement timeout stops the loop — the remaining counts must not start.
  const failHead = (error: { code?: string; message?: string }): never => {
    const code = error.code ?? "UNKNOWN";
    logger.error("Admissions lead queue indexed head count failed", {
      code,
      ms: Date.now() - startedAt,
    });
    if (isPostgresStatementTimeout(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts are taking too long to load. Please retry.",
      );
    }
    if (isTransientUpstreamTimeout(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts could not be loaded because the connection timed out. Please retry.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Lead summary counts could not be loaded.");
  };
  const nextHead = async (query: PromiseLike<HeadResult>): Promise<HeadResult> => {
    const result = (await query) as HeadResult;
    if (result.error) failHead(result.error);
    return result;
  };
  const results: HeadResult[] = [];
  if (profile === "dashboard") {
    results.push(await nextHead(base()));
    results.push(zeroResult);
    results.push(
      hideUnassigned
        ? zeroResult
        : await nextHead(base().is("assigned_to_user_id", null).in("status", openStatuses)),
    );
    results.push(zeroResult);
    results.push(zeroResult);
    results.push(
      await nextHead(
        base()
          .in("status", openStatuses)
          .not("next_follow_up_at", "is", null)
          .gte("next_follow_up_at", input.todayStart)
          .lte("next_follow_up_at", input.todayEnd),
      ),
    );
    results.push(
      await nextHead(
        base()
          .in("status", openStatuses)
          .not("next_follow_up_at", "is", null)
          .lt("next_follow_up_at", input.todayStart),
      ),
    );
    results.push(zeroResult);
  } else {
    results.push(await nextHead(base()));
    results.push(await nextHead(base().eq("assigned_to_user_id", userId)));
    results.push(
      hideUnassigned
        ? zeroResult
        : await nextHead(base().is("assigned_to_user_id", null).in("status", openStatuses)),
    );
    results.push(
      counsellorScoped
        ? zeroResult
        : await nextHead(base().not("assigned_to_user_id", "is", null)),
    );
    results.push(await nextHead(base().eq("status", "QUALIFIED")));
    results.push(
      await nextHead(
        base()
          .in("status", openStatuses)
          .not("next_follow_up_at", "is", null)
          .gte("next_follow_up_at", input.todayStart)
          .lte("next_follow_up_at", input.todayEnd),
      ),
    );
    results.push(
      await nextHead(
        base()
          .in("status", openStatuses)
          .not("next_follow_up_at", "is", null)
          .lt("next_follow_up_at", input.todayStart),
      ),
    );
    results.push(await nextHead(base().eq("status", "CONVERTED")));
  }

  const ms = Date.now() - startedAt;
  if (ms >= 1_000) {
    logger.warn("Admissions lead queue indexed head count slow", { ms, profile });
  }

  const [all, mine, unassigned, assigned, qualified, needsFollowUp, overdue, converted] =
    results.map((result) => result.count ?? 0);

  const counts = {
    ALL: all,
    MY: mine,
    UNASSIGNED: unassigned,
    ASSIGNED: assigned,
    NEEDS_FOLLOW_UP: needsFollowUp,
    OVERDUE: overdue,
    QUALIFIED: qualified,
    CONVERTED: converted,
  };
  return queueCacheKey ? writeQueueCountCache(queueCacheKey, counts) : counts;
}

export type CountLeadQueuesOptions = {
  /** Reuse an already-authorized admissions context (skips a second auth round-trip). */
  ctx?: AdmissionsAccessContext;
  todayStart?: string;
  todayEnd?: string;
  /** Command Center only needs ALL / UNASSIGNED / follow-up buckets. */
  profile?: "full" | "dashboard";
  /**
   * Lead Desk list filters for badge KPIs (queue/mine ignored).
   * When set, totals match the filtered table instead of all-time heads.
   */
  filters?: Record<string, unknown> | null;
};

type LeadQueueCountTotals = {
  ALL: number;
  MY: number;
  UNASSIGNED: number;
  ASSIGNED: number;
  NEEDS_FOLLOW_UP: number;
  OVERDUE: number;
  QUALIFIED: number;
  CONVERTED: number;
};

const QUEUE_COUNT_CACHE_MS = 45_000;
const queueCountCache = new Map<string, { at: number; counts: LeadQueueCountTotals }>();

function readQueueCountCache(key: string): LeadQueueCountTotals | null {
  const hit = queueCountCache.get(key);
  if (!hit || Date.now() - hit.at > QUEUE_COUNT_CACHE_MS) return null;
  return hit.counts;
}

function writeQueueCountCache(key: string, counts: LeadQueueCountTotals): LeadQueueCountTotals {
  queueCountCache.set(key, { at: Date.now(), counts });
  return counts;
}

/** Compact queue totals for Lead Desk summary cards. */
export async function countLeadQueues(
  drillDown?: {
    leadIds: string[];
    suppressSource?: boolean;
    suppressStatus?: boolean;
    suppressProgramme?: boolean;
    suppressCreated?: boolean;
  } | null,
  options?: CountLeadQueuesOptions,
): Promise<LeadQueueCountTotals> {
  // Head-only id counts (no joined list select). Avoids 7× listLeads under load (57014).
  requireConfigured();
  const ctx = options?.ctx ?? (await requireAdmissionsUser());
  assertNotVendorCrmReader(ctx.admissionsRole);
  if (!ctx.session.user.id) throw new AppError("UNAUTHENTICATED");
  const institutionId = ctx.session.user.institution_id;
  let todayStart = options?.todayStart;
  let todayEnd = options?.todayEnd;
  let timeZone: string | null = null;
  const deskFilters =
    options?.filters && typeof options.filters === "object"
      ? parseOrThrow(admissionsLeadsListQuerySchema, {
          ...options.filters,
          // Badge universe ignores the active queue chip.
          queue: "ALL",
          mine: false,
          page: 1,
          pageSize: 10,
          skipCount: true,
          skipAttribution: true,
        })
      : null;
  const needsFilterTz = Boolean(
    deskFilters &&
      ((deskFilters.createdPreset && deskFilters.createdPreset !== "ALL") ||
        deskFilters.createdFrom ||
        deskFilters.createdTo ||
        (deskFilters.importPreset && deskFilters.importPreset !== "ALL") ||
        deskFilters.importFrom ||
        deskFilters.importTo ||
        (deskFilters.activityPreset && deskFilters.activityPreset !== "ALL") ||
        deskFilters.activityFrom ||
        deskFilters.activityTo ||
        (deskFilters.followUpPreset && deskFilters.followUpPreset !== "ALL") ||
        deskFilters.followUpFrom ||
        deskFilters.followUpTo ||
        (deskFilters.followUpDue && deskFilters.followUpDue !== "ALL")),
  );
  if (!todayStart || !todayEnd || needsFilterTz) {
    const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
    const { resolveInstitutionDateRange } = await import("@/lib/admissions/institution-date-range");
    timeZone = await getInstitutionTimezone(institutionId);
    if (!todayStart || !todayEnd) {
      const todayRange = resolveInstitutionDateRange({ preset: "TODAY", timeZone });
      todayStart = todayRange.fromIso!;
      todayEnd = todayRange.toIso!;
    }
  }
  const profile = options?.profile ?? "full";

  // Strict null-safety and control-flow narrowing for drill-down filters
  const hasDrillDown = drillDown !== undefined && drillDown !== null;
  const drillDownLeadIds: string[] | null = (() => {
    if (!hasDrillDown) return null;
    if (!Array.isArray(drillDown.leadIds)) return [];
    return Array.from(
      new Set(
        drillDown.leadIds.filter(
          (id): id is string => typeof id === "string" && id.trim().length > 0,
        ),
      ),
    );
  })();

  // Never use an empty or failed drill-down result to return unrestricted leads.
  if (hasDrillDown && (drillDownLeadIds === null || drillDownLeadIds.length === 0)) {
    return {
      ALL: 0,
      MY: 0,
      UNASSIGNED: 0,
      ASSIGNED: 0,
      NEEDS_FOLLOW_UP: 0,
      OVERDUE: 0,
      QUALIFIED: 0,
      CONVERTED: 0,
    };
  }

  const counsellorScoped = isCounsellorLeadScoped(ctx);

  // Service-role indexed heads beat the SECURITY INVOKER queue RPC under load
  // (RPC re-evaluates RLS per row and has hit 57014 on busy QA desks).
  if (isServiceRoleConfigured()) {
    const counts = await countLeadQueuesByIndexedHeadCounts({
      ctx,
      institutionId,
      counsellorScoped,
      todayStart,
      todayEnd,
      leadIds: drillDownLeadIds,
      profile,
      filters: deskFilters,
      timeZone,
    });
    return counts;
  }

  const supabase = await createAuthenticatedServerClient();

  // Filtered single-pass SECURITY INVOKER aggregation RPC when active Lead Desk filters are present
  // and no service-role client is configured (avoids 8 sequential RLS head counts).
  if (deskFilters && typeof supabase.rpc === "function") {
    const hasExtendedFilters = Boolean(
      deskFilters.importBatchId ||
        deskFilters.createdByUserId ||
        (deskFilters.createdByUserIds && deskFilters.createdByUserIds.length > 0) ||
        (deskFilters.vendor && deskFilters.vendor !== "ALL") ||
        (deskFilters.vendorValues && deskFilters.vendorValues.length > 0) ||
        (deskFilters.vendorSourceIds && deskFilters.vendorSourceIds.length > 0) ||
        (deskFilters.creationMethod && deskFilters.creationMethod !== "ALL") ||
        (deskFilters.creationMethodValues && deskFilters.creationMethodValues.length > 0) ||
        (deskFilters.importPreset && deskFilters.importPreset !== "ALL") ||
        deskFilters.importFrom ||
        deskFilters.importTo,
    );
    if (!hasExtendedFilters) {
      const filterPlan = await buildLeadDeskQueueBadgeFilterPlan({
        institutionId,
        supabase,
        timeZone,
        todayStart,
        todayEnd,
        filters: deskFilters,
      });
      const assignedFilterIds = counsellorScoped
        ? [ctx.session.user.id]
        : deskFilters.assignedToUserIds?.length > 1
          ? deskFilters.assignedToUserIds
          : deskFilters.assignedToUserId
            ? [deskFilters.assignedToUserId.split(",")[0]]
            : null;
      const statusFilterValues =
        deskFilters.statusValues?.length > 0
          ? deskFilters.statusValues
          : deskFilters.status !== "ALL"
            ? deskFilters.status.split(",").map((v) => v.trim()).filter(Boolean)
            : null;
      const sourceFilterValues =
        deskFilters.sourceValues?.length > 0
          ? deskFilters.sourceValues
          : deskFilters.source !== "ALL"
            ? deskFilters.source.split(",").map((v) => v.trim()).filter(Boolean)
            : null;
      const programmeFilterIds =
        deskFilters.programmeIds?.length > 0
          ? deskFilters.programmeIds
          : deskFilters.programmeId
            ? deskFilters.programmeId.split(",").map((v) => v.trim()).filter(Boolean)
            : null;

      const filteredRpc = await supabase.rpc("admissions_count_lead_queues_filtered", {
        p_today_start: todayStart,
        p_today_end: todayEnd,
        p_lead_ids: drillDownLeadIds,
        p_assigned_to_user_ids: assignedFilterIds?.length ? assignedFilterIds : null,
        p_statuses: statusFilterValues?.length ? statusFilterValues : null,
        p_sources: sourceFilterValues?.length ? sourceFilterValues : null,
        p_closing_source_id: filterPlan.closingSourceId,
        p_programme_ids: programmeFilterIds?.length ? programmeFilterIds : null,
        p_journey: deskFilters.journey || "ALL",
        p_campaign: deskFilters.campaign ? sanitizeSearchTerm(deskFilters.campaign) : null,
        p_created_from: filterPlan.createdFrom,
        p_created_to: filterPlan.createdTo,
        p_activity_from: filterPlan.activityFrom,
        p_activity_to: filterPlan.activityTo,
        p_follow_up_from: filterPlan.followUpFrom,
        p_follow_up_to: filterPlan.followUpTo,
        p_follow_up_due: deskFilters.followUpDue || "ALL",
        p_search: deskFilters.search ? sanitizeSearchTerm(deskFilters.search) : null,
        p_mine: Boolean(deskFilters.mine),
      });
      if (!filteredRpc.error && filteredRpc.data && typeof filteredRpc.data === "object") {
        const counts = filteredRpc.data as Record<string, number | string | null>;
        return {
          ALL: Number(counts.ALL ?? 0),
          MY: Number(counts.MY ?? 0),
          UNASSIGNED:
            counsellorScoped || !ctx.canViewUnassignedLeads
              ? 0
              : Number(counts.UNASSIGNED ?? 0),
          ASSIGNED: counsellorScoped ? 0 : Number(counts.ASSIGNED ?? 0),
          NEEDS_FOLLOW_UP: Number(counts.NEEDS_FOLLOW_UP ?? 0),
          OVERDUE: Number(counts.OVERDUE ?? 0),
          QUALIFIED: Number(counts.QUALIFIED ?? 0),
          CONVERTED: Number(counts.CONVERTED ?? 0),
        };
      }
    }
  }

  // High-performance single-pass aggregation RPC (consolidates 8 queries into 1 under SECURITY INVOKER).
  if (typeof supabase.rpc === "function") {
    const { data: rpcCounts, error: rpcError } = await supabase.rpc(
      "get_admission_lead_queue_counts",
      {
        p_institution_id: institutionId,
        p_user_id: ctx.session.user.id,
        p_today_start: todayStart,
        p_today_end: todayEnd,
        p_lead_ids: drillDownLeadIds,
        p_counsellor_scoped: counsellorScoped,
      },
    );
    if (rpcError) {
      if (!isMissingDbRoutine(rpcError)) {
        const code = rpcError.code ?? "UNKNOWN";
        const detail = String(rpcError.message ?? "");
        logger.error("Admissions lead queue count RPC failed", { code });
        if (
          code === "42501" ||
          /forbidden|permission denied|cross-institution|caller user mismatch/i.test(detail)
        ) {
          throw new AppError("FORBIDDEN", "You do not have permission to view these lead queue counts.");
        }
        if (isPostgresStatementTimeout(rpcError)) {
          throw new AppError(
            "INTERNAL_ERROR",
            "Lead summary counts are taking too long to load. Please retry.",
          );
        }
        if (isTransientUpstreamTimeout(rpcError)) {
          throw new AppError(
            "INTERNAL_ERROR",
            "Lead summary counts could not be loaded because the connection timed out. Please retry.",
          );
        }
        throw new AppError("INTERNAL_ERROR", "Lead summary counts could not be loaded.");
      }
    } else if (rpcCounts && typeof rpcCounts === "object") {
      const counts = rpcCounts as Record<string, number>;
      const fromRpc = {
        ALL: Number(counts.ALL ?? 0),
        MY: Number(counts.MY ?? 0),
        UNASSIGNED:
          counsellorScoped || !ctx.canViewUnassignedLeads
            ? 0
            : Number(counts.UNASSIGNED ?? 0),
        ASSIGNED: counsellorScoped ? 0 : Number(counts.ASSIGNED ?? 0),
        NEEDS_FOLLOW_UP: Number(counts.NEEDS_FOLLOW_UP ?? 0),
        OVERDUE: Number(counts.OVERDUE ?? 0),
        QUALIFIED: Number(counts.QUALIFIED ?? 0),
        CONVERTED: Number(counts.CONVERTED ?? 0),
      };
      return fromRpc;
    }
  }

  // Fallback: exact head counts via authenticated client under RLS
  const openStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  const base = (): any => {
    let q = supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null);
    if (drillDownLeadIds !== null && drillDownLeadIds.length > 0) {
      q = q.in("id", drillDownLeadIds);
    }
    if (counsellorScoped) {
      q = q.eq("assigned_to_user_id", ctx.session.user.id);
    }
    return q;
  };

  // Two waves instead of seven concurrent exact counts — lowers peak PostgREST
  // pressure on admission_leads when several counsellors open Leads together.
  const wave1 = await Promise.all([
    base(),
    base().eq("assigned_to_user_id", ctx.session.user.id),
    counsellorScoped
      ? Promise.resolve({ count: 0 })
      : base().is("assigned_to_user_id", null).in("status", openStatuses),
    counsellorScoped
      ? Promise.resolve({ count: 0 })
      : base().not("assigned_to_user_id", "is", null),
  ]);
  const wave1Failed = wave1.find((result) => result.error);
  if (wave1Failed?.error) {
    const code = wave1Failed.error.code ?? "UNKNOWN";
    logger.error("Admissions lead queue count failed", { code });
    if (isPostgresStatementTimeout(wave1Failed.error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts are taking too long to load. Please retry.",
      );
    }
    if (isTransientUpstreamTimeout(wave1Failed.error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts could not be loaded because the connection timed out. Please retry.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Lead summary counts could not be loaded.");
  }
  const wave2 = await Promise.all([
    base().eq("status", "QUALIFIED"),
    base()
      .in("status", openStatuses)
      .not("next_follow_up_at", "is", null)
      .gte("next_follow_up_at", todayStart)
      .lte("next_follow_up_at", todayEnd),
    base()
      .in("status", openStatuses)
      .not("next_follow_up_at", "is", null)
      .lt("next_follow_up_at", todayStart),
    base().eq("status", "CONVERTED"),
  ]);
  const results = [...wave1, ...wave2];

  const failed = results.find((result) => result.error);
  if (failed?.error) {
    const code = failed.error.code ?? "UNKNOWN";
    logger.error("Admissions lead queue count failed", { code });
    if (isPostgresStatementTimeout(failed.error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts are taking too long to load. Please retry.",
      );
    }
    if (isTransientUpstreamTimeout(failed.error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts could not be loaded because the connection timed out. Please retry.",
      );
    }
    // Never coerce a failed count query into a genuine zero.
    throw new AppError("INTERNAL_ERROR", "Lead summary counts could not be loaded.");
  }

  const [all, mine, unassigned, assigned, qualified, needsFollowUp, overdue, converted] =
    results.map((result) => result.count ?? 0);

  const fromHeads = {
    // For counsellors, ALL == MY (assigned portfolio only) via counsellorScoped queries above.
    // Do not coerce with ?? 0 here — failed counts already throw above.
    ALL: all,
    MY: mine,
    UNASSIGNED: unassigned,
    ASSIGNED: assigned,
    NEEDS_FOLLOW_UP: needsFollowUp,
    OVERDUE: overdue,
    QUALIFIED: qualified,
    CONVERTED: converted,
  };
  return fromHeads;
}

export async function getLead(leadId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertNotVendorCrmReader(ctx.admissionsRole);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(leadId)
  ) {
    throw new AppError("VALIDATION_ERROR", "Select a valid lead.");
  }
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  const detailColumns = `${LEAD_DESK_PAGE_SELECT}, ${LEAD_CLOSING_SELECT}`;

  type LeadReadClient =
    | Awaited<ReturnType<typeof createAuthenticatedServerClient>>
    | ReturnType<typeof createServiceRoleClient>;

  let readClient: LeadReadClient;
  let rawRow: Record<string, unknown> | null = null;

  // Prefer scoped service-role PK read (PR #389 pattern) — avoids nested RLS embeds
  // that timed out under Production COUNT storms for large counsellor portfolios.
  if (isServiceRoleConfigured()) {
    const access = await loadServiceLeadReadAccess(institutionId, actorUserId);
    if (access.empty) throw new AppError("NOT_FOUND", "Lead was not found.");
    readClient = access.supabase;
    const readScoped = async (columns: string) => {
      let q = access.supabase
        .from("admission_leads")
        .select<string, Record<string, unknown>>(columns)
        .eq("id", leadId)
        .eq("institution_id", institutionId)
        .is("deleted_at", null);
      q = applyLeadReadAccess(q, access);
      return q.maybeSingle();
    };
    let result = await readScoped(detailColumns);
    if (result.error?.code === "42703" || result.error?.code === "PGRST204") {
      result = await readScoped(LEAD_DESK_PAGE_SELECT);
    }
    if (result.error) {
      logger.error("Lead detail read failed", { code: result.error.code });
      throw new AppError("INTERNAL_ERROR", "Lead details could not be loaded. Please retry.");
    }
    rawRow = result.data;
  } else {
    readClient = await createAuthenticatedServerClient();
    const readLead = (columns: string) =>
      readClient
        .from("admission_leads")
        .select<string, Record<string, unknown>>(columns)
        .eq("id", leadId)
        .eq("institution_id", institutionId)
        .is("deleted_at", null)
        .maybeSingle();
    let result = await readLead(detailColumns);
    if (result.error?.code === "42703" || result.error?.code === "PGRST204") {
      result = await readLead(LEAD_DESK_PAGE_SELECT);
    }
    if (result.error) {
      logger.error("Lead detail read failed", { code: result.error.code });
      throw new AppError("INTERNAL_ERROR", "Lead details could not be loaded. Please retry.");
    }
    rawRow = result.data;
  }

  if (!rawRow) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(
    ctx,
    (rawRow.assigned_to_user_id as string | null) ?? null,
  );

  const [hydrated] = await hydrateLeadDeskPageRows(readClient, institutionId, [rawRow]);
  const mapped = hydrated ?? mapLeadRow(rawRow);
  const [[enriched], linkedApp] = await Promise.all([
    enrichLeadContributionAttribution(readClient, institutionId, [mapped]),
    mapped.converted_application_id
      ? readClient
          .from("admission_applications")
          .select("status")
          .eq("id", mapped.converted_application_id)
          .eq("institution_id", institutionId)
          .maybeSingle()
      : null,
  ]);
  return {
    ...enriched,
    closing_source_id: (rawRow.closing_source_id as string | null) ?? null,
    closing_source_set_by: (rawRow.closing_source_set_by as string | null) ?? null,
    closing_source_set_at: (rawRow.closing_source_set_at as string | null) ?? null,
    closing_source_note: (rawRow.closing_source_note as string | null) ?? null,
    ...(mapped.converted_application_id && {
      linked_application_status:
        (linkedApp?.data?.status as AdmissionLeadListItem["linked_application_status"]) ?? null,
    }),
  };
}

/**
 * Read-only lookup: lead that was converted into this application.
 * Reuses existing lead list mapping and RLS; does not change attribution rules.
 */
export async function getLeadByConvertedApplicationId(applicationId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      applicationId,
    )
  ) {
    return null;
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_leads")
    .select(LEAD_LIST_SELECT)
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("converted_application_id", applicationId)
    .maybeSingle();
  if (error) {
    logger.warn("Lead attribution lookup by application failed", {
      code: error.code ?? "UNKNOWN",
    });
    return null;
  }
  if (!data) return null;
  if (
    !canAccessAssignedLead(
      ctx,
      (data as { assigned_to_user_id?: string | null }).assigned_to_user_id ?? null,
    )
  ) {
    return null;
  }
  return mapLeadRow(data as Record<string, unknown>);
}

export async function searchLeadDuplicates(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const query = parseOrThrow(admissionLeadDuplicateSearchSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const { canonicalIntakeMobile } = await import("@/lib/admissions/lead-intake-helpers");
  const mobileCanon = query.mobile ? canonicalIntakeMobile(query.mobile) : "";
  const email = query.email;

  const leadFilters: string[] = [];
  if (mobileCanon.length >= 10) leadFilters.push(`mobile_canonical.eq.${mobileCanon}`);
  if (email) leadFilters.push(`email.ilike.${email}`);

  const applicantFilters: string[] = [];
  if (mobileCanon.length >= 10) {
    // Applicants store display mobile; match common India forms against canonical digits.
    applicantFilters.push(`mobile.eq.${mobileCanon}`);
    if (mobileCanon.length === 10) {
      applicantFilters.push(`mobile.eq.91${mobileCanon}`);
      applicantFilters.push(`mobile.eq.0${mobileCanon}`);
    }
  }
  if (email) applicantFilters.push(`email.ilike.${email}`);

  /**
   * Institution-wide existence check (same rules as intake RPC) via service role,
   * then split into RLS-visible rows vs restricted matches. Restricted matches
   * never return name/mobile/email/open links — only a count for the warning UI.
   */
  let restrictedDuplicateCount = 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  let leadsQuery: any = null;

  if (leadFilters.length) {
    const service = createServiceRoleClient();
    const { data: institutionMatches, error: institutionError } = await service
      .from("admission_leads")
      .select("id, assigned_to_user_id")
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .not("status", "in", "(CLOSED,NOT_INTERESTED)")
      .or(leadFilters.join(","))
      .order("created_at", { ascending: false })
      .limit(10);
    if (institutionError) throw new AppError("INTERNAL_ERROR");

    const visibleIds = (institutionMatches ?? [])
      .filter((row) =>
        canAccessAssignedLead(
          ctx,
          (row as { assigned_to_user_id?: string | null }).assigned_to_user_id ?? null,
        ),
      )
      .map((row) => String((row as { id: string }).id));
    restrictedDuplicateCount = (institutionMatches ?? []).length - visibleIds.length;

    leadsQuery = visibleIds.length
      ? supabase
          .from("admission_leads")
          .select(
            "id, lead_number, first_name, middle_name, last_name, email, mobile, status, assigned_to_user_id",
          )
          .eq("institution_id", institutionId)
          .is("deleted_at", null)
          .in("id", visibleIds)
          .order("created_at", { ascending: false })
          .limit(10)
      : null;
  }

  const [leadsResult, applicantsResult] = await Promise.all([
    leadsQuery
      ? leadsQuery
      : Promise.resolve({ data: [], error: null }),
    applicantFilters.length
      ? supabase
          .from("admission_applicants")
          .select("id, first_name, middle_name, last_name, email, mobile, status")
          .eq("institution_id", institutionId)
          .eq("status", "ACTIVE")
          .or(applicantFilters.join(","))
          .limit(10)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (leadsResult.error || applicantsResult.error) throw new AppError("INTERNAL_ERROR");

  return {
    leads: (leadsResult.data ?? []) as Array<
      Pick<
        AdmissionLead,
        | "id"
        | "lead_number"
        | "first_name"
        | "middle_name"
        | "last_name"
        | "email"
        | "mobile"
        | "status"
      >
    >,
    applicants: (applicantsResult.data ?? []) as AdmissionApplicant[],
    restrictedDuplicateCount,
  };
}

/**
 * Owner changes require assign permission (GSA / Admissions Admin).
 * Managers retain lead-ops visibility but cannot change ownership.
 */
async function assertCanSetLeadOwner(
  ctx: AdmissionsAccessContext,
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  previousOwner: string | null,
  nextOwner: string | null,
) {
  if (previousOwner === nextOwner) return;
  if (!ctx.canAssignLeads) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Global Super Admin or Admissions Admin can assign or reassign a lead.",
    );
  }
  if (nextOwner) {
    await assertAssigneeEligible(supabase, ctx.session.user.institution_id, nextOwner);
  }
}

/** Best-effort Duplicate Inbox row for staff manual create that matched an active lead. */
async function recordStaffManualDuplicateAttempt(params: {
  institutionId: string;
  existingLeadId: string;
  actorUserId: string;
  actorEmail: string | null | undefined;
  sourceCode: string | null;
  sourceId?: string | null;
  reason: string | null;
  incomingFirstName?: string | null;
  incomingLastName?: string | null;
  incomingMobile?: string | null;
  incomingEmail?: string | null;
}) {
  try {
    const { recordDuplicateSubmission } = await import(
      "@/server/services/admissions/lead-duplicate-inbox"
    );
    const reason = params.reason ?? "DUPLICATE";
    await recordDuplicateSubmission({
      institutionId: params.institutionId,
      duplicateType: "OTHER",
      status: "AUTO_MATCHED",
      matchReason:
        reason === "DUPLICATE_RESTRICTED"
          ? "Staff re-entry matched an existing lead (restricted view)."
          : "Staff re-entry matched an existing lead.",
      sourceCode: params.sourceCode,
      sourceId: params.sourceId ?? null,
      vendorLabel: "Staff manual",
      existingLeadId: params.existingLeadId,
      actorUserId: params.actorUserId,
      origin: "INTERNAL",
      incomingFirstName: params.incomingFirstName ?? null,
      incomingLastName: params.incomingLastName ?? null,
      incomingMobile: params.incomingMobile ?? null,
      incomingEmail: params.incomingEmail ?? null,
    });
  } catch {
    // Audit must not block the duplicate response.
  }
}

async function loadLeadById(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  institutionId: string,
  leadId: string,
): Promise<AdmissionLead | null> {
  const { data, error } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", leadId)
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as AdmissionLead | null) ?? null;
}

type ServiceClient = ReturnType<typeof createServiceRoleClient>;
type AuthClient = Awaited<ReturnType<typeof createAuthenticatedServerClient>>;

function isMissingDbRoutine(error: { code?: string | null; message?: string | null } | null | undefined) {
  if (!error) return false;
  const message = String(error.message ?? "").toLowerCase();
  return (
    error.code === "42883" ||
    error.code === "PGRST202" ||
    message.includes("does not exist") ||
    message.includes("schema cache")
  );
}

/** Use the authenticated writer's default scope before entering service-role intake. */
async function resolveStaffManualLeadScope(
  supabase: AuthClient,
  service: ServiceClient,
  institutionId: string,
  actorUserId: string,
): Promise<string | null> {
  const { data, error } = await supabase.rpc("current_app_user_default_scope_id");
  if (error && !isMissingDbRoutine(error)) {
    throw new AppError("INTERNAL_ERROR", "Unable to resolve your operational data scope.");
  }
  if (typeof data === "string" && data) return data;
  return resolveActorWriteScopeId(actorUserId, institutionId, service);
}

/**
 * Manual lead create — uses the same canonical duplicate resolver as intake
 * (`admissions_intake_resolve_and_create_lead`) so staff cannot bypass duplicates.
 */
export async function createLead(
  input: unknown,
  clientInstitutionId: string,
): Promise<CreateAdmissionLeadResult> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  const institutionId = resolveInstitutionId(
    ctx.session.user.institution_id,
    clientInstitutionId,
  );
  const data = parseOrThrow(admissionLeadInputSchema, input);
  const supabase = await createAuthenticatedServerClient();
  await assertCanSetLeadOwner(ctx, supabase, null, data.assignedToUserId ?? null);

  let catalogueSourceId: string | null = null;
  try {
    const { resolveSourceByCodeOrId } = await import("@/server/services/admissions/lead-sources");
    const source = await resolveSourceByCodeOrId({
      institutionId,
      sourceCode: data.source,
      activeOnly: true,
    });
    if (!source) {
      throw new AppError("VALIDATION_ERROR", "Select an approved active lead source.", {
        fieldErrors: { source: "Select an approved active lead source." },
      });
    }
    catalogueSourceId = source.id;
    data.source = source.code;
  } catch (error) {
    if (error instanceof AppError && error.code === "VALIDATION_ERROR") throw error;
  }

  const service = createServiceRoleClient();
  const scopeId = await resolveStaffManualLeadScope(
    supabase,
    service,
    institutionId,
    ctx.session.user.id,
  );

  const { data: resolved, error } = await service.rpc("admissions_create_staff_manual_lead", {
    p_institution_id: institutionId,
    p_actor_user_id: ctx.session.user.id,
    p_scope_id: scopeId,
    p_expected_counsellor: ctx.admissionsRole === "COUNSELLOR",
    p_explicit_owner_id: data.assignedToUserId ?? null,
    p_first_name: data.firstName,
    p_middle_name: data.middleName,
    p_last_name: data.lastName,
    p_email: data.email,
    p_mobile: data.mobile,
    p_alternate_mobile: data.alternateMobile ?? null,
    p_programme_id: data.programmeId,
    p_admission_program_offering_id: data.admissionProgramOfferingId,
    p_source: data.source,
    p_enquiry_summary: data.enquirySummary,
    p_next_follow_up_at: data.nextFollowUpAt ? new Date(data.nextFollowUpAt).toISOString() : null,
  });
  if (error) mapRpcError(error);

  const payload = resolved as {
    outcome: string;
    reason: string | null;
    existing_lead_id: string | null;
    email_match_lead_id?: string | null;
    lead: AdmissionLead | null;
  };

  if (payload.outcome === "AMBIGUOUS_DUPLICATE") {
    return {
      outcome: "AMBIGUOUS_DUPLICATE",
      lead: null,
      existingLeadId: payload.existing_lead_id,
      emailMatchLeadId: payload.email_match_lead_id ?? null,
      reason: payload.reason ?? "AMBIGUOUS_MOBILE_EMAIL_CONFLICT",
    };
  }

  if (payload.outcome === "DUPLICATE" && payload.existing_lead_id) {
    const existing = await loadLeadById(supabase, institutionId, payload.existing_lead_id);
    if (!existing) {
      // Pre-migration / drift: resolver matched a soft-deleted or inaccessible row.
      // Never report success for an id that Lead Management cannot open.
      const { data: matched } = await service
        .from("admission_leads")
        .select("id, deleted_at, lead_number, assigned_to_user_id")
        .eq("id", payload.existing_lead_id)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (matched?.deleted_at) {
        throw new AppError(
          "VALIDATION_ERROR",
          "This mobile or email matches an archived lead that is hidden from Lead Management. Restore it from Deleted Leads, or use a different mobile.",
          { fieldErrors: { mobile: "Matches an archived lead." } },
        );
      }
      // Institution-wide duplicate matched, but RLS/assignment hides the row.
      // Do not create a second lead and do not leak personal details.
      await recordStaffManualDuplicateAttempt({
        institutionId,
        existingLeadId: payload.existing_lead_id,
        actorUserId: ctx.session.user.id,
        actorEmail: ctx.session.user.email,
        sourceCode: data.source,
        sourceId: catalogueSourceId,
        reason: payload.reason ?? "DUPLICATE_RESTRICTED",
        incomingFirstName: data.firstName,
        incomingLastName: data.lastName,
        incomingMobile: data.mobile,
        incomingEmail: data.email,
      });
      return {
        outcome: "EXISTING_LEAD",
        lead: null,
        existingLeadId: payload.existing_lead_id,
        emailMatchLeadId: null,
        reason: payload.reason ?? "DUPLICATE_RESTRICTED",
      };
    }
    if (!canAccessAssignedLead(ctx, existing.assigned_to_user_id ?? null)) {
      await recordStaffManualDuplicateAttempt({
        institutionId,
        existingLeadId: payload.existing_lead_id,
        actorUserId: ctx.session.user.id,
        actorEmail: ctx.session.user.email,
        sourceCode: data.source,
        sourceId: catalogueSourceId,
        reason: payload.reason ?? "DUPLICATE_RESTRICTED",
        incomingFirstName: data.firstName,
        incomingLastName: data.lastName,
        incomingMobile: data.mobile,
        incomingEmail: data.email,
      });
      return {
        outcome: "EXISTING_LEAD",
        lead: null,
        existingLeadId: payload.existing_lead_id,
        emailMatchLeadId: null,
        reason: payload.reason ?? "DUPLICATE_RESTRICTED",
      };
    }
    if (catalogueSourceId) {
      try {
        const { recordLeadSourceAttribution } = await import(
          "@/server/services/admissions/lead-sources"
        );
        await recordLeadSourceAttribution({
          institutionId,
          leadId: existing.id,
          sourceId: catalogueSourceId,
          origin: "MANUAL",
          capturedByUserId: ctx.session.user.id,
        });
      } catch {
        // best-effort touchpoint
      }
    }
    await recordStaffManualDuplicateAttempt({
      institutionId,
      existingLeadId: payload.existing_lead_id,
      actorUserId: ctx.session.user.id,
      actorEmail: ctx.session.user.email,
      sourceCode: data.source,
      sourceId: catalogueSourceId,
      reason: payload.reason ?? "DUPLICATE",
      incomingFirstName: data.firstName,
      incomingLastName: data.lastName,
      incomingMobile: data.mobile,
      incomingEmail: data.email,
    });
    return {
      outcome: "EXISTING_LEAD",
      lead: existing,
      existingLeadId: payload.existing_lead_id,
      emailMatchLeadId: null,
      reason: payload.reason ?? "DUPLICATE",
    };
  }

  if (payload.outcome !== "CREATED" || !payload.lead?.id) {
    throw new AppError("INTERNAL_ERROR", "Lead could not be created.");
  }

  const leadId = payload.lead.id;
  let createdLead = payload.lead;

  // College fields are optional and outside the intake RPC; stamp after create.
  if (data.collegeName || data.collegeDegree) {
    const { data: stamped, error: stampError } = await supabase
      .from("admission_leads")
      .update({
        college_name: data.collegeName,
        college_degree: data.collegeDegree,
        updated_by: ctx.session.user.id,
      })
      .eq("id", leadId)
      .eq("institution_id", institutionId)
      .select("*")
      .maybeSingle();
    if (!stampError && stamped) {
      createdLead = stamped as AdmissionLead;
    }
  }

  if (catalogueSourceId) {
    try {
      const { recordLeadSourceAttribution } = await import(
        "@/server/services/admissions/lead-sources"
      );
      await recordLeadSourceAttribution({
        institutionId,
        leadId,
        sourceId: catalogueSourceId,
        origin: "MANUAL",
        capturedByUserId: ctx.session.user.id,
      });
    } catch {
      // Attribution write is best-effort after lead create.
    }
  }

  await audit(ctx.session, "LEAD_CREATED", leadId, null, {
    source: data.source,
    via: "STAFF_MANUAL_RESOLVE",
  });

  const { flushNotificationsForAggregateBestEffort, scheduleDurableNotificationFlush } =
    await import("@/server/services/notifications/admissions-events");
  await scheduleDurableNotificationFlush(() =>
    flushNotificationsForAggregateBestEffort(institutionId, leadId),
  );
  return {
    outcome: "CREATED",
    lead: createdLead,
    existingLeadId: null,
    emailMatchLeadId: null,
    reason: null,
  };
}

export async function updateLead(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadUpdateSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (before.assigned_to_user_id as string | null) ?? null);
  if (before.status === "CONVERTED") {
    throw new AppError("VALIDATION_ERROR", "Converted leads cannot be edited.");
  }
  const previousOwner = (before.assigned_to_user_id as string | null) ?? null;
  const ownerProvided =
    typeof input === "object" && input !== null && "assignedToUserId" in input;
  const nextOwner = ownerProvided ? (data.assignedToUserId ?? null) : previousOwner;
  await assertCanSetLeadOwner(ctx, supabase, previousOwner, nextOwner);

  const { data: row, error } = await supabase
    .from("admission_leads")
    .update({
      first_name: data.firstName,
      middle_name: data.middleName,
      last_name: data.lastName,
      email: data.email,
      mobile: data.mobile,
      alternate_mobile: data.alternateMobile,
      programme_id: data.programmeId,
      admission_program_offering_id: data.admissionProgramOfferingId,
      college_name: data.collegeName,
      college_degree: data.collegeDegree,
      source: data.source,
      enquiry_summary: data.enquirySummary,
      assigned_to_user_id: nextOwner,
      next_follow_up_at: data.nextFollowUpAt
        ? new Date(data.nextFollowUpAt).toISOString()
        : null,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update lead.");
  await audit(
    ctx.session,
    "LEAD_UPDATED",
    row!.id,
    admissionLeadAuditSnapshot(before as AdmissionLead),
    admissionLeadAuditSnapshot(row as AdmissionLead),
  );
  return row as AdmissionLead;
}

export async function changeLeadStatus(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadStatusSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (before.assigned_to_user_id as string | null) ?? null);
  assertLeadTransition(before.status as AdmissionLeadStatus, data.status);

  const { data: row, error } = await supabase
    .from("admission_leads")
    .update({ status: data.status, updated_by: ctx.session.user.id })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to update lead status.");
  const statusEv = await recordRequiredCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: data.id,
    eventType: "STATUS_CHANGED",
    performedBy: ctx.session.user.id,
    fromValue: before.status as string,
    toValue: data.status,
  });
  await audit(
    ctx.session,
    "LEAD_STATUS_CHANGED",
    row!.id,
    admissionLeadAuditSnapshot(before as AdmissionLead),
    admissionLeadAuditSnapshot(row as AdmissionLead),
  );
  return { ...(row as AdmissionLead), crmEvents: [statusEv] };
}

export type DeleteLeadsResult = {
  deleted: number;
  skipped: Array<{ leadId: string; reason: string }>;
  bulkOperationId?: string;
  /** Present when work continues via durable job / worker. */
  jobId?: string;
  status?: "COMPLETED" | "RUNNING";
  requested?: number;
};

type ArchiveAdmissionLeadRpcResult = {
  code?: string;
  message?: string;
  leadId?: string;
  status?: string;
  deletedAt?: string;
  deletionReason?: string | null;
  leadNumber?: string;
  scopeId?: string | null;
  deletionEventId?: string;
  bulkOperationId?: string | null;
  deletedByRole?: string | null;
  notifyIntentId?: string | null;
};

type ArchiveAdmissionLeadsBulkRpcResult = {
  code?: string;
  message?: string;
  deleted?: number;
  requested?: number;
  bulkOperationId?: string;
  deletionEventIds?: string[];
  skipped?: Array<{ leadId?: string; code?: string; message?: string }>;
};

function chunkIds<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Soft-delete (archive) leads via canonical SECURITY DEFINER RPCs.
 * Single lead: archive_admission_lead.
 * Bulk: archive_admission_leads_bulk in bounded chunks (no per-lead SELECT + RPC fan-out).
 * LEAD_DELETED audit is written atomically inside the archive RPC(s).
 */
export async function deleteLeads(input: unknown, clientInstitutionId: string): Promise<DeleteLeadsResult> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadBulkDeleteSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const reasonNotes = data.reasonNotes?.trim() || null;
  const leadIds = data.leadIds;
  const finalizeNotify = data.finalizeNotify !== false;
  const isBulk = leadIds.length > 1 || Boolean(data.bulkOperationId);
  const bulkOperationId = isBulk
    ? (data.bulkOperationId ?? crypto.randomUUID())
    : undefined;

  if (leadIds.length > ADMISSION_LEAD_DELETE_SYNC_MAX) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Delete at most ${ADMISSION_LEAD_DELETE_SYNC_MAX} leads per request. Reduce the selection and try again.`,
    );
  }

  const result: DeleteLeadsResult = {
    deleted: 0,
    skipped: [],
    requested: leadIds.length,
    status: "COMPLETED",
  };
  const deletionEventIds: string[] = [];

  if (!isBulk) {
    const leadId = leadIds[0]!;
    const { data: rpcData, error: rpcError } = await supabase.rpc("archive_admission_lead", {
      p_lead_id: leadId,
      p_reason_code: data.reason,
      p_reason_notes: reasonNotes,
      p_bulk_operation_id: null,
    });
    if (rpcError) {
      logger.error("Lead archive RPC failed", {
        code: rpcError.code,
        message: rpcError.message,
      });
      result.skipped.push({ leadId, reason: "Unable to archive lead." });
      return result;
    }
    const payload = (rpcData ?? {}) as ArchiveAdmissionLeadRpcResult;
    const code = typeof payload.code === "string" ? payload.code : "ARCHIVE_FAILED";
    if (code !== "ARCHIVED") {
      result.skipped.push({
        leadId,
        reason:
          typeof payload.message === "string" && payload.message
            ? payload.message
            : "Unable to archive lead.",
      });
      return result;
    }
    if (typeof payload.deletionEventId === "string" && payload.deletionEventId) {
      deletionEventIds.push(payload.deletionEventId);
    }
    result.deleted = 1;
  } else {
    result.bulkOperationId = bulkOperationId;
    for (const chunk of chunkIds(leadIds, ADMISSION_LEAD_DELETE_RPC_CHUNK)) {
      const { data: rpcData, error: rpcError } = await supabase.rpc("archive_admission_leads_bulk", {
        p_lead_ids: chunk,
        p_reason_code: data.reason,
        p_reason_notes: reasonNotes,
        p_bulk_operation_id: bulkOperationId,
      });
      if (rpcError) {
        logger.error("Lead bulk archive RPC failed", {
          code: rpcError.code,
          message: rpcError.message,
          chunkSize: chunk.length,
        });
        for (const leadId of chunk) {
          result.skipped.push({ leadId, reason: "Unable to archive lead." });
        }
        continue;
      }
      const payload = (rpcData ?? {}) as ArchiveAdmissionLeadsBulkRpcResult;
      if (payload.code && payload.code !== "OK") {
        for (const leadId of chunk) {
          result.skipped.push({
            leadId,
            reason:
              typeof payload.message === "string" && payload.message
                ? payload.message
                : "Unable to archive lead.",
          });
        }
        continue;
      }
      result.deleted += Number(payload.deleted ?? 0);
      for (const row of payload.skipped ?? []) {
        if (!row?.leadId) continue;
        result.skipped.push({
          leadId: String(row.leadId),
          reason:
            typeof row.message === "string" && row.message
              ? row.message
              : "Unable to archive lead.",
        });
      }
      for (const eventId of payload.deletionEventIds ?? []) {
        if (typeof eventId === "string" && eventId) deletionEventIds.push(eventId);
      }
    }
  }

  // Fan out durable notify intents without blocking acknowledgement on push delivery.
  // Final bulk chunk may delete 0 locally but earlier chunks still created a BULK intent.
  if (
    finalizeNotify &&
    (result.deleted > 0 || (Boolean(bulkOperationId) && Boolean(data.bulkOperationId)))
  ) {
    const { scheduleDurableNotificationFlush } = await import(
      "@/server/services/notifications/admissions-events"
    );
    await scheduleDurableNotificationFlush(async () => {
      const { processLeadDeletionNotifyIntents } = await import(
        "@/server/services/notifications/lead-operational-notifications"
      );
      await processLeadDeletionNotifyIntents({
        institutionId,
        bulkOperationId: bulkOperationId ?? null,
        deletionEventIds:
          !isBulk && deletionEventIds.length > 0 ? deletionEventIds : undefined,
      });
    });
  }

  return result;
}

/** Super Admin retention list of CRM leads deleted from Command Desk. */
export async function listDeletedLeadsForSuperAdmin(limit = 200): Promise<AdmissionDeletedLead[]> {
  requireConfigured();
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_deleted_leads")
    .select("*")
    .order("deleted_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 500));
  if (error) {
    logger.error("Deleted leads list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data ?? []) as AdmissionDeletedLead[];
}

export async function assignLead(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const data = parseOrThrow(admissionLeadAssignSchema, input);
  const ctx = await requireAdmissionsAssignLeads(data.expectedActorUserId);
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  if (data.expectedActorUserId && data.expectedActorUserId !== ctx.session.user.id) {
    if (!ctx.canAssignLeads) {
      throw new AppError(
        "FORBIDDEN",
        "Your active session switched to another account without lead assignment permission. Refresh this page and sign in as a Super Admin or Admissions Admin.",
      );
    }
    throw new AppError(
      "CONFLICT",
      "Your active session switched to another account in another tab. Refresh this page before continuing.",
    );
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: before, error: beforeError } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (beforeError) throw new AppError("INTERNAL_ERROR");
  if (!before) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (before.assigned_to_user_id as string | null) ?? null);
  if (before.status === "CONVERTED") {
    throw new AppError("VALIDATION_ERROR", "Converted leads cannot be reassigned.");
  }
  const previousOwner = (before.assigned_to_user_id as string | null) ?? null;
  const nextOwner = data.assignedToUserId ?? null;
  if (previousOwner === nextOwner) return before as AdmissionLead;
  await assertCanSetLeadOwner(ctx, supabase, previousOwner, nextOwner);

  const isReassignment = previousOwner != null && nextOwner != null;
  const operatorReason = data.reason?.trim() || null;
  if (isReassignment && !operatorReason) {
    throw new AppError(
      "VALIDATION_ERROR",
      "A reason is required to reassign this lead.",
    );
  }

  const { data: row, error } = await supabase
    .from("admission_leads")
    .update({
      assigned_to_user_id: data.assignedToUserId,
      updated_by: ctx.session.user.id,
    })
    .eq("id", data.id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to assign lead.");

  const selfClaim = previousOwner === null && nextOwner === ctx.session.user.id;
  const eventType = isReassignment ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED";
  const reason = isReassignment
    ? operatorReason!
    : operatorReason
      ? operatorReason
      : selfClaim
        ? "System: self-claim."
        : previousOwner != null && nextOwner == null
          ? "System: owner cleared."
          : "System: manual first assignment.";

  const { error: assignmentEventError } = await supabase
    .from("admission_lead_assignment_events")
    .insert({
      institution_id: ctx.session.user.institution_id,
      lead_id: data.id,
      event_type: eventType,
      previous_owner_user_id: previousOwner,
      new_owner_user_id: nextOwner,
      assignment_mode: null,
      reason,
      admin_remarks: data.adminRemarks ?? null,
      performed_by: ctx.session.user.id,
    });
  if (assignmentEventError) {
    mapWriteError(assignmentEventError, "Unable to record lead assignment event.");
  }
  await recordRequiredCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: data.id,
    eventType,
    performedBy: ctx.session.user.id,
    fromValue: previousOwner,
    toValue: nextOwner,
    remarks: reason,
  });
  void recordCrmEvent;

  await audit(
    ctx.session,
    isReassignment ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED",
    row!.id,
    admissionLeadAuditSnapshot(before as AdmissionLead),
    {
      ...admissionLeadAuditSnapshot(row as AdmissionLead),
      reason,
      admin_remarks: data.adminRemarks ?? null,
    },
  );
  const { flushNotificationsForAggregateBestEffort, scheduleDurableNotificationFlush } =
    await import("@/server/services/notifications/admissions-events");
  await scheduleDurableNotificationFlush(() =>
    flushNotificationsForAggregateBestEffort(ctx.session.user.institution_id, row!.id),
  );
  return row as AdmissionLead;
}

export async function listLeadFollowups(leadId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const lead = await loadLeadById(supabase, ctx.session.user.institution_id, leadId);
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, lead.assigned_to_user_id);
  const { data, error } = await supabase
    .from("admission_lead_followups")
    .select("*, users!admission_lead_followups_created_by_fkey ( full_name )")
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("occurred_at", { ascending: false })
    .limit(200);
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const user = one(
      row.users as { full_name: string } | { full_name: string }[] | null,
    );
    const { users: _u, ...rest } = row as Record<string, unknown>;
    return {
      ...(rest as AdmissionLeadFollowupRecord),
      created_by_name: user?.full_name ?? null,
    };
  });
}

export async function addLeadFollowup(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadFollowupInputSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const occurredAt = data.occurredAt
    ? new Date(data.occurredAt).toISOString()
    : new Date().toISOString();
  const nextFollowUpAt = data.nextFollowUpAt
    ? new Date(data.nextFollowUpAt).toISOString()
    : null;

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_add_followup_interaction",
    {
      p_lead_id: data.leadId,
      p_follow_up_type: data.followUpType,
      p_summary: data.summary,
      p_outcome: data.outcome ?? null,
      p_occurred_at: occurredAt,
      p_next_follow_up_at: nextFollowUpAt,
      p_client_request_id: data.clientRequestId ?? null,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const followup = payload.followup as AdmissionLeadFollowupRecord;
    const staffName = (payload.staff_name as string | null | undefined) ?? null;
    const createdOpenFollowup =
      (payload.created_open_followup as AdmissionLeadFollowupRecord | null | undefined) ?? null;
    const crmEvents = Array.isArray(payload.crm_events)
      ? (payload.crm_events as AdmissionLeadCrmEvent[])
      : [];
    return {
      ...followup,
      created_by_name: staffName,
      createdOpenFollowup: createdOpenFollowup
        ? { ...createdOpenFollowup, created_by_name: staffName }
        : null,
      crmEvents,
      leadStatus: (payload.lead_status as AdmissionLeadStatus | undefined) ?? undefined,
      nextFollowUpAt: (payload.next_follow_up_at as string | null | undefined) ?? null,
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Lead was not found.",
      conflictMessage: "This follow-up activity has already been recorded.",
      logContext: "Admissions add follow-up RPC failed",
    });
  }

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (lead.assigned_to_user_id as string | null) ?? null);
  if (["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status)) {
    throw new AppError("VALIDATION_ERROR", "Follow-ups cannot be added to terminal leads.");
  }

  const { data: followup, error } = await supabase
    .from("admission_lead_followups")
    .insert({
      institution_id: ctx.session.user.institution_id,
      lead_id: data.leadId,
      follow_up_type: data.followUpType,
      summary: data.summary,
      outcome: data.outcome,
      occurred_at: occurredAt,
      next_follow_up_at: nextFollowUpAt,
      created_by: ctx.session.user.id,
      // addLeadFollowup logs a completed interaction (historical activity log),
      // distinct from createScheduledFollowup which creates OPEN scheduled work.
      status: "COMPLETED",
      due_at: occurredAt,
      completed_at: occurredAt,
      completed_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) mapWriteError(error, "Unable to add follow-up.");

  const isInternalNote =
    data.followUpType === "OTHER" && String(data.summary ?? "").startsWith("Note:");
  // Channel opens use logLeadChannelOpened — never treat INITIATED / notes as contact.
  const countsAsContact = data.outcome !== "INITIATED" && !isInternalNote;

  const leadPatch: Record<string, unknown> = {
    updated_by: ctx.session.user.id,
  };
  let nextStatus = lead.status as AdmissionLeadStatus;
  if (nextFollowUpAt) leadPatch.next_follow_up_at = nextFollowUpAt;
  if (countsAsContact) {
    if (lead.status === "NEW") nextStatus = "CONTACTED";
    else if (lead.status === "CONTACTED" || lead.status === "QUALIFIED") {
      nextStatus = "FOLLOW_UP";
    }
    if (nextStatus !== lead.status) leadPatch.status = nextStatus;
  }

  const { error: leadUpdateError } = await supabase
    .from("admission_leads")
    .update(leadPatch)
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id);
  if (leadUpdateError) mapWriteError(leadUpdateError, "Unable to update lead follow-up.");

  const crmEvents: AdmissionLeadCrmEvent[] = [];
  if (isInternalNote) {
    const noteEv = await recordRequiredCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.leadId,
      eventType: "NOTE_ADDED",
      performedBy: ctx.session.user.id,
      followupId: followup!.id,
      remarks: data.summary,
    });
    crmEvents.push(noteEv);
  } else if (nextStatus !== lead.status) {
    const statusEv = await recordRequiredCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.leadId,
      eventType: "STATUS_CHANGED",
      performedBy: ctx.session.user.id,
      fromValue: lead.status as string,
      toValue: nextStatus,
      remarks: "Auto-updated from follow-up interaction.",
    });
    crmEvents.push(statusEv);
  }

  await audit(ctx.session, "LEAD_FOLLOWUP_ADDED", data.leadId, null, {
    followup_id: followup!.id,
    follow_up_type: followup!.follow_up_type,
    occurred_at: followup!.occurred_at,
  });
  return {
    ...(followup as AdmissionLeadFollowupRecord),
    crmEvents,
    leadStatus: nextStatus,
    nextFollowUpAt: nextFollowUpAt ?? ((lead.next_follow_up_at as string | null | undefined) ?? null),
    idempotentReplay: false,
  };
}

/** Adds a note/comment cleanly on active or terminal leads without modifying lead status. */
export async function addLeadNote(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadNoteSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: rpcPayload, error: rpcError } = await supabase.rpc("admissions_crm_add_note", {
    p_lead_id: data.leadId,
    p_note: data.note,
    p_client_request_id: data.clientRequestId ?? null,
  });
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    const followup =
      (payload.followup as AdmissionLeadFollowupRecord | null | undefined) ?? null;
    const staffName = (payload.staff_name as string | null | undefined) ?? null;
    return {
      crmEvent,
      followup: followup ? { ...followup, created_by_name: staffName } : null,
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Lead was not found.",
      conflictMessage: "This note was already saved.",
      logContext: "Admissions add note RPC failed",
    });
  }

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id, status, assigned_to_user_id")
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (lead.assigned_to_user_id as string | null) ?? null);

  const summary = data.note.startsWith("Note:") ? data.note : `Note: ${data.note}`;
  const nowIso = new Date().toISOString();
  let followup: AdmissionLeadFollowupRecord | null = null;
  if (!["CONVERTED", "CLOSED", "NOT_INTERESTED"].includes(lead.status)) {
    const { data: fuRow, error: fuError } = await supabase
      .from("admission_lead_followups")
      .insert({
        institution_id: ctx.session.user.institution_id,
        lead_id: data.leadId,
        follow_up_type: "OTHER",
        summary,
        occurred_at: nowIso,
        created_by: ctx.session.user.id,
        status: "COMPLETED",
        due_at: nowIso,
        completed_at: nowIso,
        completed_by: ctx.session.user.id,
        updated_by: ctx.session.user.id,
      })
      .select("*")
      .single();
    if (fuError) mapWriteError(fuError, "Unable to save note.");
    followup = fuRow as AdmissionLeadFollowupRecord;
  }

  const crmEvent = await recordRequiredCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: data.leadId,
    eventType: "NOTE_ADDED",
    performedBy: ctx.session.user.id,
    followupId: followup?.id ?? null,
    remarks: summary,
  });
  // Keep Lead Desk "Updated" / activity-range filters aligned with journey activity.
  await supabase
    .from("admission_leads")
    .update({ updated_at: nowIso, updated_by: ctx.session.user.id })
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .is("deleted_at", null);
  await audit(ctx.session, "LEAD_NOTE_ADDED", data.leadId, null, {
    crm_event_id: crmEvent.id,
    followup_id: followup?.id ?? null,
  });
  return { crmEvent, followup, idempotentReplay: false };
}

/**
 * Records that staff opened tel: / mailto: / wa.me, or composed / manually confirmed a WhatsApp message.
 * Does not change lead status and does not create a follow-up work item.
 */
export async function logLeadChannelOpened(
  input: {
    leadId: string;
    channel: LeadChannelOpenKind;
    clientRequestId?: string | null;
    recipient?: string | null;
    messageBody?: string | null;
    whatsappStatus?: "WHATSAPP_COMPOSED" | "WHATSAPP_OPENED" | "WHATSAPP_SENT_MANUAL" | null;
  },
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const reqId = (input.clientRequestId ?? "").trim() || null;

  const hasWhatsAppDetails =
    input.channel === "WHATSAPP" &&
    (Boolean(input.recipient?.trim()) ||
      typeof input.messageBody === "string" ||
      Boolean(input.whatsappStatus));

  if (hasWhatsAppDetails) {
    const statusCode = normalizeWhatsAppEventStatus(input.whatsappStatus);
    const trimmedMessage = String(input.messageBody ?? "").trim();
    if (trimmedMessage.length > 2000) {
      throw new AppError("VALIDATION_ERROR", "WhatsApp message cannot exceed 2000 characters.");
    }
    if (statusCode === "WHATSAPP_COMPOSED" && !trimmedMessage) {
      throw new AppError("VALIDATION_ERROR", "Enter a message before saving a composed draft.");
    }

    const { data: lead, error: leadError } = await supabase
      .from("admission_leads")
      .select("id, assigned_to_user_id, mobile")
      .eq("id", input.leadId)
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .maybeSingle();
    if (leadError) throw new AppError("INTERNAL_ERROR");
    if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
    assertCanAccessAssignedLead(ctx, (lead.assigned_to_user_id as string | null) ?? null);

    const rawRecipient = (input.recipient ?? "").trim() || String(lead.mobile ?? "").trim();
    const normalizedRecipient = normalizePhoneForOutboundLink(rawRecipient);
    if (!normalizedRecipient) {
      throw new AppError("VALIDATION_ERROR", "Enter a valid WhatsApp recipient mobile number.");
    }

    const actorName =
      (ctx.session.user as { full_name?: string | null }).full_name ?? null;

    if (reqId) {
      const { data: existingEvent } = await supabase
        .from("admission_lead_crm_events")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("client_request_id", reqId)
        .eq("event_type", "WHATSAPP_OPENED")
        .maybeSingle();
      if (existingEvent) {
        const crmEvent = {
          ...(existingEvent as AdmissionLeadCrmEvent),
          performed_by_name: actorName,
        };
        return {
          leadId: input.leadId,
          eventType: "WHATSAPP_OPENED" as const,
          crmEvent,
          staffName: actorName,
          whatsappSummary: deriveLeadWhatsAppSummary({
            latestEvent: {
              from_value: crmEvent.from_value,
              to_value: crmEvent.to_value,
              remarks: crmEvent.remarks,
              performed_at: crmEvent.performed_at,
              performed_by_name: actorName,
            },
          }),
          idempotentReplay: true,
        };
      }
    }

    const fallbackRemarks =
      statusCode === "WHATSAPP_SENT_MANUAL"
        ? "WhatsApp message sent (manually confirmed by staff)."
        : "WhatsApp deep link opened (not sent by CRM).";

    let crmEvent: AdmissionLeadCrmEvent;
    try {
      crmEvent = await recordRequiredCrmEvent(supabase, {
        institutionId,
        leadId: input.leadId,
        eventType: "WHATSAPP_OPENED",
        performedBy: ctx.session.user.id,
        fromValue: statusCode,
        toValue: normalizedRecipient.e164,
        remarks: trimmedMessage || fallbackRemarks,
        clientRequestId: reqId,
      });
    } catch (insertError) {
      if (reqId) {
        const { data: replayed } = await supabase
          .from("admission_lead_crm_events")
          .select("*")
          .eq("institution_id", institutionId)
          .eq("client_request_id", reqId)
          .eq("event_type", "WHATSAPP_OPENED")
          .maybeSingle();
        if (replayed) {
          const replayEv = {
            ...(replayed as AdmissionLeadCrmEvent),
            performed_by_name: actorName,
          };
          return {
            leadId: input.leadId,
            eventType: "WHATSAPP_OPENED" as const,
            crmEvent: replayEv,
            staffName: actorName,
            whatsappSummary: deriveLeadWhatsAppSummary({
              latestEvent: {
                from_value: replayEv.from_value,
                to_value: replayEv.to_value,
                remarks: replayEv.remarks,
                performed_at: replayEv.performed_at,
                performed_by_name: actorName,
              },
            }),
            idempotentReplay: true,
          };
        }
      }
      throw insertError;
    }

    const enrichedEvent: AdmissionLeadCrmEvent = {
      ...crmEvent,
      performed_by_name: actorName,
    };

    return {
      leadId: input.leadId,
      eventType: "WHATSAPP_OPENED" as const,
      crmEvent: enrichedEvent,
      staffName: actorName,
      whatsappSummary: deriveLeadWhatsAppSummary({
        latestEvent: {
          from_value: enrichedEvent.from_value,
          to_value: enrichedEvent.to_value,
          remarks: enrichedEvent.remarks,
          performed_at: enrichedEvent.performed_at,
          performed_by_name: actorName,
        },
      }),
      idempotentReplay: false,
    };
  }

  const { data: rpcPayload, error: rpcError } = await supabase.rpc(
    "admissions_crm_record_channel_open",
    {
      p_lead_id: input.leadId,
      p_channel: input.channel,
      p_client_request_id: reqId,
    },
  );
  if (!rpcError && rpcPayload) {
    const payload = rpcPayload as Record<string, unknown>;
    const crmEvent = (payload.crm_event as AdmissionLeadCrmEvent | null | undefined) ?? null;
    const staffName =
      (payload.staff_name as string | null | undefined) ??
      crmEvent?.performed_by_name ??
      null;
    const callSummary =
      input.channel === "PHONE" && crmEvent
        ? deriveLeadCallSummary({
            latestPhoneOpen: {
              performed_at: crmEvent.performed_at,
              performed_by_name: staffName,
            },
          })
        : undefined;
    const whatsappSummary =
      input.channel === "WHATSAPP" && crmEvent
        ? deriveLeadWhatsAppSummary({
            latestEvent: {
              from_value: crmEvent.from_value,
              to_value: crmEvent.to_value,
              remarks: crmEvent.remarks,
              performed_at: crmEvent.performed_at,
              performed_by_name: staffName,
            },
          })
        : undefined;
    return {
      leadId: input.leadId,
      eventType: crmEvent?.event_type ?? `${input.channel}_OPENED`,
      crmEvent,
      staffName,
      callSummary,
      whatsappSummary,
      idempotentReplay: Boolean(payload.idempotent_replay),
    };
  }
  if (rpcError && !isMissingCrmRpcError(rpcError)) {
    throwMappedAdmissionsRpcError(rpcError, {
      notFoundMessage: "Lead was not found.",
      conflictMessage: "Channel event conflict.",
      logContext: "Admissions record channel open RPC failed",
    });
  }

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id, assigned_to_user_id")
    .eq("id", input.leadId)
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (lead.assigned_to_user_id as string | null) ?? null);

  const eventType =
    input.channel === "PHONE"
      ? "PHONE_ACTION_OPENED"
      : input.channel === "EMAIL"
        ? "EMAIL_COMPOSE_OPENED"
        : "WHATSAPP_OPENED";
  const remarks =
    input.channel === "PHONE"
      ? "Phone dialer opened (outcome not verified)."
      : input.channel === "EMAIL"
        ? "Email compose opened (not sent by CRM)."
        : "WhatsApp deep link opened (not sent by CRM).";

  const crmEvent = await recordRequiredCrmEvent(supabase, {
    institutionId,
    leadId: input.leadId,
    eventType,
    performedBy: ctx.session.user.id,
    toValue: input.channel,
    remarks,
    clientRequestId: reqId,
  });

  const actorName = (ctx.session.user as { full_name?: string | null }).full_name ?? null;
  const callSummary =
    input.channel === "PHONE"
      ? deriveLeadCallSummary({
          latestPhoneOpen: {
            performed_at: crmEvent.performed_at,
            performed_by_name: actorName,
          },
        })
      : undefined;
  const whatsappSummary =
    input.channel === "WHATSAPP"
      ? deriveLeadWhatsAppSummary({
          latestEvent: {
            from_value: crmEvent.from_value,
            to_value: crmEvent.to_value,
            remarks: crmEvent.remarks,
            performed_at: crmEvent.performed_at,
            performed_by_name: actorName,
          },
        })
      : undefined;

  return {
    leadId: input.leadId,
    eventType,
    crmEvent: { ...crmEvent, performed_by_name: actorName },
    staffName: actorName,
    callSummary,
    whatsappSummary,
    idempotentReplay: false,
  };
}

export async function convertLead(input: unknown, clientInstitutionId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  if (!ctx.canManageApplications) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to create applications during conversion.",
    );
  }
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadConvertSchema, input);
  const supabase = await createAuthenticatedServerClient();

  const { data: existing, error: existingError } = await supabase
    .from("admission_leads")
    .select("*")
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (existingError) throw new AppError("INTERNAL_ERROR");
  if (!existing) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(ctx, (existing.assigned_to_user_id as string | null) ?? null);
  if (existing.status === "CONVERTED") {
    return existing as AdmissionLead;
  }
  if (!isAdmissionLeadConvertibleStatus(existing.status as string)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Only open leads (New, Contacted, Follow-up, Qualified) can be converted.",
    );
  }

  const { data: row, error } = await supabase.rpc("convert_admission_lead", {
    p_lead_id: data.leadId,
    p_applicant_id: data.mode === "EXISTING" ? data.applicantId : null,
    p_admission_program_offering_id: data.admissionProgramOfferingId,
    p_awarding_university_id: data.awardingUniversityId ?? null,
    p_create_applicant: data.mode === "NEW",
    p_first_name: data.firstName ?? null,
    p_middle_name: data.middleName ?? null,
    p_last_name: data.lastName ?? null,
    p_email: data.email ?? null,
    p_mobile: data.mobile ?? null,
    p_alternate_mobile: data.alternateMobile ?? null,
    p_date_of_birth: data.dateOfBirth || null,
  });
  if (error) mapRpcError(error);
  const converted = row as AdmissionLead;
  await audit(
    ctx.session,
    "LEAD_CONVERTED",
    data.leadId,
    admissionLeadAuditSnapshot(existing as AdmissionLead),
    admissionLeadAuditSnapshot(converted),
  );
  return converted;
}

export async function getLeadStatusCounts() {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const counsellorScoped = isCounsellorLeadScoped(ctx);
  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const { resolveInstitutionDateRange } = await import(
    "@/lib/admissions/institution-date-range"
  );
  const timeZone = await getInstitutionTimezone(institutionId);
  const todayRange = resolveInstitutionDateRange({ preset: "TODAY", timeZone });
  const todayStart = todayRange.fromIso!;
  const todayEnd = todayRange.toIso!;

  // Single-pass RPC optimization: Consolidate queue counts into 1 query instead of 5 separate count scans
  try {
    const { data: rpcCounts, error: rpcError } = await supabase.rpc(
      "get_admission_lead_queue_counts",
      {
        p_institution_id: institutionId,
        p_user_id: counsellorScoped ? ctx.session.user.id : null,
        p_today_start: todayStart,
        p_today_end: todayEnd,
        p_lead_ids: null,
        p_counsellor_scoped: counsellorScoped,
      },
    );
    if (!rpcError && rpcCounts && typeof rpcCounts === "object") {
      const counts = rpcCounts as Record<string, number>;
      let newCount = Number(counts.NEW ?? 0);
      if (counts.NEW === undefined) {
        const { count: freshNew } = await supabase
          .from("admission_leads")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .is("deleted_at", null)
          .eq("status", "NEW");
        newCount = freshNew ?? 0;
      }
      return {
        newLeads: newCount,
        followUpsToday: Number(counts.NEEDS_FOLLOW_UP ?? 0),
        overdue: Number(counts.OVERDUE ?? 0),
        qualified: Number(counts.QUALIFIED ?? 0),
        converted: Number(counts.CONVERTED ?? 0),
      };
    }
  } catch {
    // Resilient fallback to individual count queries below
  }

  const openLeadStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];

  const [
    { count: newLeads },
    { count: followUpsToday },
    { count: overdue },
    { count: qualified },
    { count: converted },
  ] = await Promise.all([
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .eq("status", "NEW"),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .in("status", openLeadStatuses)
      .gte("next_follow_up_at", todayStart)
      .lte("next_follow_up_at", todayEnd),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .in("status", openLeadStatuses)
      .lt("next_follow_up_at", todayStart),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .eq("status", "QUALIFIED"),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .eq("status", "CONVERTED"),
  ]);

  return {
    newLeads: newLeads ?? 0,
    followUpsToday: followUpsToday ?? 0,
    overdue: overdue ?? 0,
    qualified: qualified ?? 0,
    converted: converted ?? 0,
  };
}
