import "server-only";

import { randomUUID } from "node:crypto";
import {
  isImportDuplicateScopeEligible,
  type ImportDuplicateScopeKind,
} from "@/lib/admissions/import-duplicate-scope";
import {
  canonicalIntakeMobile,
  normalizeIntakeEmail,
} from "@/lib/admissions/lead-intake-helpers";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import type {
  AdmissionLeadImportBatch,
  AdmissionLeadImportBatchStatus,
  AdmissionLeadImportRowNormalizedPayload,
} from "@/types/admissions";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

const OPEN_LEAD_STATUS_EXCLUSIONS = ["CLOSED", "NOT_INTERESTED"] as const;

async function resolveBatchScopeKind(
  service: ServiceClient,
  batch: AdmissionLeadImportBatch,
): Promise<ImportDuplicateScopeKind> {
  if (!batch.scope_id) {
    throw new AppError("VALIDATION_ERROR", "Import batch is missing operational scope.");
  }
  const { data, error } = await service
    .from("data_scopes")
    .select("kind")
    .eq("id", batch.scope_id)
    .eq("institution_id", batch.institution_id)
    .maybeSingle();
  const kind = data?.kind;
  if (error || (kind !== "REAL" && kind !== "TEST")) {
    throw new AppError("VALIDATION_ERROR", "Import batch scope is invalid for institution.");
  }
  return kind;
}

/**
 * Scope-aware open-lead duplicate probe for the row fallback processor.
 * Mirrors admissions_bulk_import_process_valid_chunk eligibility:
 * REAL → same scope or legacy NULL; TEST → exact scope only.
 * Selects id/scope only (no owner PII).
 */
async function findEligibleOpenDuplicateLead(
  service: ServiceClient,
  input: {
    institutionId: string;
    batchScopeId: string;
    batchScopeKind: ImportDuplicateScopeKind;
    mobileCanonical: string;
    emailNormalized: string | null;
  },
): Promise<{ id: string; reason: string } | null> {
  const base = () =>
    service
      .from("admission_leads")
      .select("id, scope_id, mobile_canonical, email_normalized, created_at")
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null)
      .not("status", "in", `(${OPEN_LEAD_STATUS_EXCLUSIONS.join(",")})`)
      .order("created_at", { ascending: true })
      .limit(25);

  const { data: byMobile, error: mobileErr } = await base().eq(
    "mobile_canonical",
    input.mobileCanonical,
  );
  if (mobileErr) {
    throw new AppError("INTERNAL_ERROR", "Import duplicate lookup failed.");
  }
  const mobileEligible = (byMobile ?? []).find((lead) =>
    isImportDuplicateScopeEligible({
      batchScopeId: input.batchScopeId,
      batchScopeKind: input.batchScopeKind,
      leadScopeId: lead.scope_id as string | null,
    }),
  );
  if (mobileEligible?.id) {
    return { id: mobileEligible.id as string, reason: "DUPLICATE_MOBILE" };
  }

  if (!input.emailNormalized) return null;

  const { data: byEmail, error: emailErr } = await base().eq(
    "email_normalized",
    input.emailNormalized,
  );
  if (emailErr) {
    throw new AppError("INTERNAL_ERROR", "Import duplicate lookup failed.");
  }
  const emailEligible = (byEmail ?? []).find((lead) =>
    isImportDuplicateScopeEligible({
      batchScopeId: input.batchScopeId,
      batchScopeKind: input.batchScopeKind,
      leadScopeId: lead.scope_id as string | null,
    }),
  );
  if (emailEligible?.id) {
    return { id: emailEligible.id as string, reason: "DUPLICATE_EMAIL" };
  }
  return null;
}

async function createScopedImportLeadFallback(
  service: ServiceClient,
  input: {
    batch: AdmissionLeadImportBatch;
    firstName: string;
    middleName: string | null;
    lastName: string;
    mobileCanonical: string;
    emailNormalized: string | null;
    source: string;
    programmeId: string | null;
    admissionProgramOfferingId: string | null;
    enquirySummary: string | null;
    collegeName: string | null;
    collegeDegree: string | null;
    preferredAssigneeId: string | null;
    forceUnassigned: boolean;
    externalLeadId: string;
  },
): Promise<{ leadId: string; assignedToUserId: string | null }> {
  const { data: numberRows, error: numberErr } = await service.rpc(
    "admissions_allocate_lead_numbers",
    {
      p_institution_id: input.batch.institution_id,
      p_count: 1,
    },
  );
  const leadNumber = Array.isArray(numberRows) ? (numberRows[0] as string | undefined) : undefined;
  if (numberErr || !leadNumber) {
    throw new AppError("INTERNAL_ERROR", "Lead number allocation failed during import fallback.");
  }

  const assignedToUserId = input.forceUnassigned ? null : input.preferredAssigneeId;
  const { data: created, error: createErr } = await service
    .from("admission_leads")
    .insert({
      institution_id: input.batch.institution_id,
      lead_number: leadNumber,
      first_name: input.firstName,
      middle_name: input.middleName,
      last_name: input.lastName,
      email: input.emailNormalized,
      mobile: input.mobileCanonical,
      programme_id: input.programmeId,
      admission_program_offering_id: input.admissionProgramOfferingId,
      source: input.source,
      status: "NEW",
      assigned_to_user_id: assignedToUserId,
      enquiry_summary: input.enquirySummary,
      college_name: input.collegeName,
      college_degree: input.collegeDegree,
      external_provider: "MANUAL_IMPORT",
      external_lead_id: input.externalLeadId,
      external_form_or_campaign: input.batch.source_filename,
      intake_received_at: new Date().toISOString(),
      created_by: input.batch.uploaded_by,
      updated_by: input.batch.uploaded_by,
      scope_id: input.batch.scope_id,
    })
    .select("id, assigned_to_user_id")
    .single();
  if (createErr || !created?.id) {
    throw new AppError("INTERNAL_ERROR", "Import lead could not be created in fallback path.");
  }
  return {
    leadId: created.id as string,
    assignedToUserId: (created.assigned_to_user_id as string | null) ?? null,
  };
}

export const LEAD_IMPORT_CHUNK_SIZE = 2000;
export const LEAD_IMPORT_ADAPTIVE_CHUNK_SIZES = [2000, 1000, 500, 250] as const;
export const LEAD_IMPORT_LEASE_SECONDS = 90;
/**
 * Soft wall-clock budget for advancing IMPORTING batches inside the worker.
 * Multiple chunks run per tick so a 5-minute cron does not leave large files stranded.
 */
export const LEAD_IMPORT_WORKER_TIME_BUDGET_MS = 25_000;

export type LeadImportChunkResult = {
  batchId: string;
  status: AdmissionLeadImportBatchStatus;
  processedInChunk: number;
  remaining: number;
  effectiveLimit?: number;
};

function buildAdaptiveLimitLadder(initialLimit: number): number[] {
  const ladder = [initialLimit];
  for (const step of LEAD_IMPORT_ADAPTIVE_CHUNK_SIZES) {
    if (step < initialLimit) ladder.push(step);
  }
  return ladder;
}

function isRetryableTimeoutError(error: { code?: string; message?: string } | null | undefined) {
  if (!error) return false;
  if (error.code === "57014" || error.code === "55P03" || error.code === "40P01") return true;
  return /statement timeout|canceling statement|lock timeout|deadlock detected/i.test(
    error.message ?? "",
  );
}

/** Final batch outcome from row outcomes (duplicates count as handled, not failed). */
export function leadImportFinalStatus(counts: { accepted: number; duplicates: number; failed: number }) {
  if (counts.failed === 0) return "COMPLETED" as const;
  if (counts.accepted + counts.duplicates > 0) return "PARTIAL" as const;
  return "FAILED" as const;
}

function leaseExpiry(now: Date) {
  return new Date(now.getTime() + LEAD_IMPORT_LEASE_SECONDS * 1000).toISOString();
}

async function acquireLease(service: ServiceClient, batchId: string, institutionId: string, token: string) {
  const now = new Date();
  const { data, error } = await service
    .from("admission_lead_import_batches")
    .update({
      lease_token: token,
      lease_expires_at: leaseExpiry(now),
      last_heartbeat_at: now.toISOString(),
    })
    .eq("id", batchId)
    .eq("institution_id", institutionId)
    .eq("status", "IMPORTING")
    .or(
      `lease_expires_at.is.null,lease_expires_at.lt.${now.toISOString()}`,
    )
    .select("*");
  if (error) throw new AppError("INTERNAL_ERROR", "Import lease could not be acquired.");
  return ((data ?? [])[0] as AdmissionLeadImportBatch | undefined) ?? null;
}

async function heartbeat(service: ServiceClient, batchId: string, token: string) {
  const now = new Date();
  await service
    .from("admission_lead_import_batches")
    .update({ last_heartbeat_at: now.toISOString(), lease_expires_at: leaseExpiry(now) })
    .eq("id", batchId)
    .eq("lease_token", token);
}

/**
 * Preview-flagged DUPLICATE rows never create leads, but must still retain
 * vendor/source attribution + Duplicate Inbox entries for college ops.
 */
async function processPreviewDuplicateRows(
  service: ServiceClient,
  batch: AdmissionLeadImportBatch,
  limit: number,
) {
  const { data: rows } = await service
    .from("admission_lead_import_rows")
    .select(
      "id, row_number, normalized_payload, existing_lead_id, match_reason, status",
    )
    .eq("batch_id", batch.id)
    .eq("institution_id", batch.institution_id)
    .eq("status", "DUPLICATE")
    .not("existing_lead_id", "is", null)
    .is("created_lead_id", null)
    .order("row_number", { ascending: true })
    .limit(limit);

  if (!rows?.length) return 0;

  // Share lookup promises across independent lead groups. Each lead's source
  // attribution remains serial so the primary-source decision cannot race.
  const sourceIdByCode = new Map<string, Promise<string | null>>();
  async function resolveSourceId(code: string): Promise<string | null> {
    const key = code.trim().toLowerCase();
    const cached = sourceIdByCode.get(key);
    if (cached) return cached;
    const pending = (async () => {
      const { data: sourceRow } = await service
        .from("admission_lead_sources")
        .select("id, code")
        .eq("institution_id", batch.institution_id)
        .ilike("code", code)
        .maybeSingle();
      return (sourceRow?.id as string | undefined) ?? null;
    })();
    sourceIdByCode.set(key, pending);
    return pending;
  }

  let handled = 0;
  async function processDuplicateRow(row: NonNullable<typeof rows>[number]) {
    const normalized = (row.normalized_payload ?? {}) as Partial<{
      firstName: string;
      lastName: string;
      mobile: string;
      email: string | null;
      source: string;
    }>;
    const existingLeadId = row.existing_lead_id as string;
    let attributionId: string | null = null;
    let sourceId: string | null = null;

    if (normalized.source) {
      sourceId = await resolveSourceId(normalized.source);
      if (sourceId) {
        const { data: existingAttr } = await service
          .from("admission_lead_source_attributions")
          .select("id")
          .eq("institution_id", batch.institution_id)
          .eq("lead_id", existingLeadId)
          .eq("source_id", sourceId)
          .maybeSingle();
        const seenAt = new Date().toISOString();
        if (existingAttr?.id) {
          attributionId = existingAttr.id as string;
          await service
            .from("admission_lead_source_attributions")
            .update({
              last_seen_at: seenAt,
              import_batch_id: batch.id,
              form_or_campaign: batch.source_filename,
            })
            .eq("id", attributionId);
        } else {
          const { data: primaryExisting } = await service
            .from("admission_lead_source_attributions")
            .select("id")
            .eq("institution_id", batch.institution_id)
            .eq("lead_id", existingLeadId)
            .eq("is_primary", true)
            .maybeSingle();
          const { data: inserted } = await service
            .from("admission_lead_source_attributions")
            .insert({
              institution_id: batch.institution_id,
              lead_id: existingLeadId,
              source_id: sourceId,
              origin: "IMPORT",
              is_primary: !primaryExisting,
              first_seen_at: seenAt,
              last_seen_at: seenAt,
              import_batch_id: batch.id,
              form_or_campaign: batch.source_filename,
            })
            .select("id")
            .maybeSingle();
          attributionId = (inserted?.id as string | undefined) ?? null;
        }
      }
    }

    // Prefer shared helper so recorded_by scopes Duplicate Inbox for the importer
    // and batch-finalize still owns admin + owner notifications.
    try {
      const { recordDuplicateSubmission } = await import(
        "@/server/services/admissions/lead-duplicate-inbox"
      );
      await recordDuplicateSubmission({
        institutionId: batch.institution_id,
        status: "AUTO_MATCHED",
        duplicateType: "IMPORT",
        matchReason:
          (row.match_reason as string | null) ?? "Existing lead matched at import preview.",
        incomingFirstName: normalized.firstName ?? null,
        incomingLastName: normalized.lastName ?? null,
        incomingMobile: normalized.mobile ?? null,
        incomingEmail: normalized.email ?? null,
        sourceCode: normalized.source ?? null,
        sourceId,
        vendorLabel: batch.source_filename,
        importBatchId: batch.id,
        importRowId: row.id as string,
        existingLeadId,
        attributionId,
        actorUserId: batch.uploaded_by ?? batch.confirmed_by ?? null,
        origin: "IMPORT",
        suppressNotification: true,
      });
    } catch (error) {
      logger.error("Duplicate inbox insert failed for preview row", {
        code: error instanceof Error ? error.message : "unknown",
        batchId: batch.id,
        rowId: row.id,
      });
    }

    await service
      .from("admission_lead_import_rows")
      .update({
        created_lead_id: existingLeadId,
        validation_reason: attributionId
          ? "Existing lead — source attribution retained"
          : "Existing lead — recorded in Duplicate Inbox",
      })
      .eq("id", row.id)
      .eq("institution_id", batch.institution_id)
      .eq("status", "DUPLICATE");
    handled += 1;
  }

  // Parallelise only distinct existing leads, keeping all rows for the same
  // lead in original order. Bound concurrency to avoid saturating the database.
  const groups = new Map<string, NonNullable<typeof rows>>();
  for (const row of rows) {
    const key = String(row.existing_lead_id);
    const group = groups.get(key) ?? [];
    group.push(row);
    groups.set(key, group);
  }
  const leadGroups = [...groups.values()];
  const DUPLICATE_ATTRIBUTION_CONCURRENCY = 4;
  for (let offset = 0; offset < leadGroups.length; offset += DUPLICATE_ATTRIBUTION_CONCURRENCY) {
    const outcomes = await Promise.allSettled(leadGroups.slice(offset, offset + DUPLICATE_ATTRIBUTION_CONCURRENCY).map(async (group) => {
      for (const row of group) await processDuplicateRow(row);
    }));
    const failedGroup = outcomes.find((outcome) => outcome.status === "rejected");
    // Wait for all in-flight writes before releasing a lease on failure.
    if (failedGroup?.status === "rejected") throw failedGroup.reason;
  }
  return handled;
}

type BulkImportChunkRpcResult = {
  processed: number;
  accepted: number;
  duplicates: number;
  failed: number;
  remaining: number;
};

async function markRow(
  service: ServiceClient,
  institutionId: string,
  rowId: string,
  patch: Record<string, unknown>,
) {
  const { data, error } = await service
    .from("admission_lead_import_rows")
    .update(patch)
    .eq("id", rowId)
    .eq("institution_id", institutionId)
    .eq("status", "VALID")
    .select("id");
  if (error) throw new AppError("INTERNAL_ERROR", "Import row progress could not be saved.");
  return (data ?? []).length > 0;
}

/** Row-by-row intake used when the set-based chunk RPC is missing or returns no progress. */
async function processRow(
  service: ServiceClient,
  batch: AdmissionLeadImportBatch,
  row: { id: string; row_number: number; normalized_payload: unknown },
) {
  const normalized = (row.normalized_payload ?? {}) as Partial<AdmissionLeadImportRowNormalizedPayload>;
  const institutionId = batch.institution_id;
  try {
    const firstName = normalized.firstName?.trim() ?? "";
    const lastName = (normalized.lastName?.trim() || "-") as string;
    const mobile = normalized.mobile?.trim() ?? "";
    const source = (normalized.source?.trim() || "MANUAL_IMPORT") as string;
    if (!firstName || !mobile) {
      throw new AppError("VALIDATION_ERROR", "Row is missing required fields.");
    }
    const batchScopeKind = await resolveBatchScopeKind(service, batch);
    const batchScopeId = batch.scope_id as string;
    const mobileCanonical = canonicalIntakeMobile(mobile);
    const emailNormalized = normalizeIntakeEmail(normalized.email ?? null);
    if (mobileCanonical.length < 10 || mobileCanonical.length > 15) {
      throw new AppError("VALIDATION_ERROR", "Row is missing required fields.");
    }

    const mappingMeta = (batch as { column_mapping?: Record<string, unknown> }).column_mapping;
    const importAssignment =
      mappingMeta && typeof mappingMeta === "object" && mappingMeta.__importAssignment
        ? (mappingMeta.__importAssignment as {
            assignmentStrategy?: string;
            fixedAssigneeUserId?: string | null;
          })
        : null;
    const strategy =
      batch.assignment_strategy ?? importAssignment?.assignmentStrategy ?? "UNASSIGNED";
    const fixedAssignee =
      batch.fixed_assignee_user_id ?? importAssignment?.fixedAssigneeUserId ?? null;
    const preferredAssigneeId =
      strategy === "FIXED_STAFF"
        ? fixedAssignee
        : strategy === "COUNSELLOR_COLUMN"
          ? normalized.counsellorUserId ?? null
          : null;
    const forceUnassigned = strategy === "UNASSIGNED";
    const externalLeadId = `import:${batch.id}:${row.row_number}`;

    // Prefer scope-eligible matches (REAL+legacy NULL / TEST exact) before unscoped intake.
    const eligibleDup = await findEligibleOpenDuplicateLead(service, {
      institutionId,
      batchScopeId,
      batchScopeKind,
      mobileCanonical,
      emailNormalized,
    });
    if (eligibleDup) {
      await markRow(service, institutionId, row.id, {
        status: "SKIPPED",
        validation_reason: eligibleDup.reason,
        created_lead_id: eligibleDup.id,
      });
      return;
    }

    const { processAdmissionLeadIntake } = await import("@/server/services/admissions/lead-intake");
    const intake = await processAdmissionLeadIntake({
      institutionId,
      provider: "MANUAL_IMPORT",
      idempotencyKey: `import:${batch.id}:${row.row_number}`,
      externalLeadId,
      formOrCampaign: batch.source_filename,
      importBatchId: batch.id,
      source,
      firstName,
      middleName: normalized.middleName ?? null,
      lastName,
      mobile,
      email: normalized.email ?? null,
      programmeId: normalized.programmeId ?? null,
      admissionProgramOfferingId: normalized.admissionProgramOfferingId ?? null,
      enquirySummary: normalized.enquirySummary ?? null,
      preferredAssigneeId,
      forceUnassigned,
      receivedAt: new Date().toISOString(),
    });

    if (intake.result === "DUPLICATE" || intake.result === "AMBIGUOUS_DUPLICATE") {
      let existingScopeId: string | null | undefined = undefined;
      if (intake.existingLeadId) {
        const { data: existingLead } = await service
          .from("admission_leads")
          .select("id, scope_id")
          .eq("id", intake.existingLeadId)
          .eq("institution_id", institutionId)
          .maybeSingle();
        existingScopeId = (existingLead?.scope_id as string | null | undefined) ?? null;
      }
      const intakeEligible =
        Boolean(intake.existingLeadId) &&
        isImportDuplicateScopeEligible({
          batchScopeId,
          batchScopeKind,
          leadScopeId: existingScopeId,
        });
      if (intakeEligible) {
        await markRow(service, institutionId, row.id, {
          status: "SKIPPED",
          validation_reason: intake.reason ?? "DUPLICATE",
          created_lead_id: intake.existingLeadId,
        });
        return;
      }
      // Unscoped intake matched a cross-scope lead (e.g. TEST vs legacy/REAL).
      // Create inside the batch scope instead of attaching the foreign portfolio lead.
      const created = await createScopedImportLeadFallback(service, {
        batch,
        firstName,
        middleName: normalized.middleName ?? null,
        lastName,
        mobileCanonical,
        emailNormalized,
        source,
        programmeId: normalized.programmeId ?? null,
        admissionProgramOfferingId: normalized.admissionProgramOfferingId ?? null,
        enquirySummary: normalized.enquirySummary ?? null,
        collegeName: normalized.collegeName ?? null,
        collegeDegree: normalized.collegeDegree ?? null,
        preferredAssigneeId,
        forceUnassigned,
        externalLeadId: `${externalLeadId}:scoped`,
      });
      await markRow(service, institutionId, row.id, {
        status: "ACCEPTED",
        created_lead_id: created.leadId,
        assigned_to_user_id: created.assignedToUserId,
      });
      return;
    }
    if (intake.retryEligible || intake.result === "PROCESSING" || intake.result === "RECEIVED" ||
        (intake.result === "CREATED" && !intake.leadId)) {
      throw new AppError("INTERNAL_ERROR", "Import row is pending. Retry Continue import.");
    }
    if (intake.result !== "CREATED" || !intake.leadId) {
      const reason = intake.reason ?? intake.result;
      await markRow(service, institutionId, row.id, {
        status: "SKIPPED",
        validation_reason: reason,
      });
      return;
    }
    const leadPatch: Record<string, unknown> = {};
    if (batch.uploaded_by) leadPatch.created_by = batch.uploaded_by;
    // Service-role intake bypasses operational scope assignment; stamp the
    // validated parent-batch scope explicitly (never invent a REAL default).
    if (batch.scope_id) leadPatch.scope_id = batch.scope_id;
    const collegeName = normalized.collegeName?.trim() || null;
    const collegeDegree = normalized.collegeDegree?.trim() || null;
    if (collegeName) leadPatch.college_name = collegeName;
    if (collegeDegree) leadPatch.college_degree = collegeDegree;
    if (Object.keys(leadPatch).length > 0) {
      let leadUpdate = service
        .from("admission_leads")
        .update(leadPatch)
        .eq("id", intake.leadId)
        .eq("institution_id", institutionId)
        .is("deleted_at", null);
      if (leadPatch.created_by) {
        leadUpdate = leadUpdate.is("created_by", null);
      }
      if (leadPatch.scope_id) {
        leadUpdate = leadUpdate.is("scope_id", null);
      }
      await leadUpdate;
    }
    await markRow(service, institutionId, row.id, {
      status: "ACCEPTED",
      created_lead_id: intake.leadId,
      assigned_to_user_id: intake.assignedToUserId,
    });
  } catch (error) {
    // Temporary receipt, database and transport failures must leave the row VALID.
    if (!(error instanceof AppError && error.code === "VALIDATION_ERROR")) throw error;
    await markRow(service, institutionId, row.id, {
      status: "SKIPPED",
      validation_reason: error.safeMessage.slice(0, 500),
    });
  }
}

/**
 * Set-based SQL chunk creates leads without college columns yet.
 * Stamp optional college_name / college_degree from normalized_payload after ACCEPTED.
 */
async function stampCollegeFieldsFromAcceptedRows(
  service: ServiceClient,
  batch: AdmissionLeadImportBatch,
) {
  const rpc = await service.rpc("admissions_bulk_import_stamp_college_fields", {
    p_batch_id: batch.id,
    p_institution_id: batch.institution_id,
  });
  if (!rpc.error) return;

  // Fallback when stamp RPC is not deployed yet.
  if (!["42883", "PGRST202"].includes(rpc.error.code ?? "")) {
    throw new AppError("INTERNAL_ERROR", "College field stamp failed during import.");
  }

  const { data: rows, error } = await service
    .from("admission_lead_import_rows")
    .select("created_lead_id, normalized_payload")
    .eq("batch_id", batch.id)
    .eq("institution_id", batch.institution_id)
    .eq("status", "ACCEPTED")
    .not("created_lead_id", "is", null)
    .order("row_number", { ascending: true })
    .limit(500);
  if (error || !rows?.length) return;

  for (const row of rows) {
    const leadId = row.created_lead_id as string | null;
    if (!leadId) continue;
    const normalized = (row.normalized_payload ?? {}) as Partial<AdmissionLeadImportRowNormalizedPayload>;
    const collegeName = normalized.collegeName?.trim() || null;
    const collegeDegree = normalized.collegeDegree?.trim() || null;
    if (!collegeName && !collegeDegree) continue;
    const patch: Record<string, unknown> = {};
    if (collegeName) patch.college_name = collegeName.slice(0, 160);
    if (collegeDegree) patch.college_degree = collegeDegree.slice(0, 80);
    await service
      .from("admission_leads")
      .update(patch)
      .eq("id", leadId)
      .eq("institution_id", batch.institution_id)
      .is("deleted_at", null);
  }
}

async function processValidRowsFallback(
  service: ServiceClient,
  batch: AdmissionLeadImportBatch,
  limit: number,
) {
  const safeLimit = Math.min(Math.max(limit, 1), 200);
  const { data: rows, error } = await service
    .from("admission_lead_import_rows")
    .select("id, row_number, normalized_payload")
    .eq("batch_id", batch.id)
    .eq("institution_id", batch.institution_id)
    .eq("status", "VALID")
    .order("row_number", { ascending: true })
    .limit(safeLimit);
  if (error) {
    throw new AppError("INTERNAL_ERROR", "Import rows could not be loaded. Please retry Continue import.");
  }
  let processed = 0;
  const deadline = Date.now() + LEAD_IMPORT_WORKER_TIME_BUDGET_MS;
  for (const row of rows ?? []) {
    if (processed > 0 && Date.now() >= deadline) break;
    await processRow(service, batch, row);
    processed += 1;
  }
  const remaining = await countRows(service, batch, "VALID");
  return { processed, remaining };
}

async function countRows(
  service: ServiceClient,
  batch: AdmissionLeadImportBatch,
  status: string | string[],
  leadFilter?: "WITH_LEAD" | "WITHOUT_LEAD",
) {
  let query = service
    .from("admission_lead_import_rows")
    .select("id", { count: "exact", head: true })
    .eq("batch_id", batch.id)
    .eq("institution_id", batch.institution_id);
  query = Array.isArray(status) ? query.in("status", status) : query.eq("status", status);
  if (leadFilter === "WITH_LEAD") query = query.not("created_lead_id", "is", null);
  if (leadFilter === "WITHOUT_LEAD") query = query.is("created_lead_id", null);
  const { count, error } = await query;
  if (error || count === null) throw new AppError("INTERNAL_ERROR", "Import counts could not be loaded.");
  return count;
}

async function finalizeBatch(service: ServiceClient, batch: AdmissionLeadImportBatch, token: string) {
  const accepted = await countRows(service, batch, "ACCEPTED");
  const duplicates = await countRows(service, batch, "SKIPPED", "WITH_LEAD");
  const failed = await countRows(service, batch, "SKIPPED", "WITHOUT_LEAD");
  const status = leadImportFinalStatus({ accepted, duplicates, failed });
  const now = new Date().toISOString();
  const { data } = await service
    .from("admission_lead_import_batches")
    .update({
      status,
      accepted_rows: accepted,
      processed_rows: accepted + duplicates + failed,
      failed_rows: failed,
      failure_message: status === "FAILED" ? "ALL_ROWS_FAILED" : null,
      last_heartbeat_at: now,
      lease_token: null,
      lease_expires_at: null,
    })
    .eq("id", batch.id)
    .eq("lease_token", token)
    .select("*");
  const finalBatch = ((data ?? [])[0] as AdmissionLeadImportBatch | undefined) ?? null;
  if (finalBatch) {
    await writeAuditLog({
      institutionId: batch.institution_id,
      actorUserId: batch.confirmed_by,
      action: "LEAD_IMPORT_CONFIRMED",
      entityType: "ADMISSION_LEAD_IMPORT_BATCH",
      entityId: batch.id,
      after: { status, accepted_rows: accepted, duplicate_rows_at_import: duplicates, failed_rows: failed },
    });
    // Consolidated internal notifications (admin + concerned owners). Never notify vendors.
    try {
      const {
        buildImportBatchNotifySummaryFromRows,
        notifyImportBatchLeadSummary,
      } = await import("@/server/services/notifications/lead-operational-notifications");
      const summary = await buildImportBatchNotifySummaryFromRows(
        batch.institution_id,
        batch.id,
        {
          service,
          sourceFilename: batch.source_filename,
          uploadedByUserId: batch.uploaded_by ?? batch.confirmed_by ?? null,
          acceptedNewLeads: accepted,
          existingUniqueLeads: duplicates,
          failedRows: failed,
        },
      );
      await notifyImportBatchLeadSummary(summary);
    } catch {
      // Notification failure must not damage import finalization.
    }
  }
  return finalBatch;
}

/**
 * Processes up to one chunk of VALID rows for an IMPORTING batch under a
 * lease, so concurrent callers (confirm action, worker) never overlap. Rows
 * move VALID → ACCEPTED / SKIPPED with a conditional update; a crash leaves
 * the remaining rows VALID for the next chunk once the lease expires.
 * Returns null when another caller holds the lease.
 */
export async function processLeadImportChunk(input: {
  batchId: string;
  institutionId: string;
  limit?: number;
}): Promise<LeadImportChunkResult | null> {
  const service = createServiceRoleClient();
  const token = randomUUID();
  const batch = await acquireLease(service, input.batchId, input.institutionId, token);
  if (!batch) return null;

  const requestedLimit = Math.min(Math.max(input.limit ?? LEAD_IMPORT_CHUNK_SIZE, 1), 5000);
  const limitLadder = buildAdaptiveLimitLadder(requestedLimit);
  let limit = limitLadder[0]!;
  let leaseHeld = true;
  const releaseLease = async () => {
    if (!leaseHeld) return;
    leaseHeld = false;
    await service
      .from("admission_lead_import_batches")
      .update({ lease_token: null, lease_expires_at: null })
      .eq("id", batch.id)
      .eq("lease_token", token);
  };

  try {
    // Duplicate attribution must not block creating the ready rows.
    await processPreviewDuplicateRows(service, batch, Math.min(limit, 200)).catch((error) => {
      logger.error("Lead import duplicate attribution skipped", {
        batchId: batch.id,
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      });
    });

    let rpcData: unknown = null;
    let rpcError: { code?: string; message?: string } | null = null;
    for (let attempt = 0; attempt < limitLadder.length; attempt += 1) {
      limit = limitLadder[attempt]!;
      const res = await service.rpc("admissions_bulk_import_process_valid_chunk", {
        p_batch_id: batch.id,
        p_institution_id: batch.institution_id,
        p_limit: limit,
      });
      rpcData = res.data;
      rpcError = res.error;
      if (!rpcError) break;
      if (isRetryableTimeoutError(rpcError) && attempt + 1 < limitLadder.length) {
        const nextLimit = limitLadder[attempt + 1]!;
        logger.warn("Lead import chunk RPC timed out; stepping down chunk size", {
          code: rpcError.code,
          batchId: batch.id,
          previousLimit: limit,
          nextLimit,
        });
        await heartbeat(service, batch.id, token).catch(() => undefined);
        continue;
      }
      break;
    }

    let processed = 0;
    let remaining = 0;
    const chunk = (rpcData ?? {}) as Partial<BulkImportChunkRpcResult>;
    const rpcProcessed = Number(chunk.processed);
    const rpcUsable = !rpcError && Number.isFinite(rpcProcessed);
    if (!rpcUsable) {
      if (rpcError && !["42883", "PGRST202"].includes(rpcError.code ?? "")) {
        logger.error("Lead import chunk RPC failed", { code: rpcError.code, batchId: batch.id, limit });
        throw new AppError("INTERNAL_ERROR", "Import processing is temporarily unavailable. Retry Continue import.");
      }
      logger.error("Lead import chunk RPC failed; using row fallback", {
        code: rpcError?.code ?? "EMPTY",
        batchId: batch.id,
        message: rpcError?.message?.slice(0, 200) ?? "no processed count",
      });
      const fallback = await processValidRowsFallback(service, batch, limit);
      processed = fallback.processed;
      remaining = fallback.remaining;
    } else {
      processed = rpcProcessed;
      remaining = Number.isFinite(Number(chunk.remaining))
        ? Number(chunk.remaining)
        : await countRows(service, batch, "VALID");
      if (processed > 0) {
        await stampCollegeFieldsFromAcceptedRows(service, batch).catch((error) => {
          logger.error("Lead import college stamp skipped", {
            batchId: batch.id,
            message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
          });
        });
      }
      // A no-op RPC (missing migration / empty payload) must not freeze the bar at 0%.
      if (processed === 0 && remaining > 0) {
        const fallback = await processValidRowsFallback(service, batch, limit);
        processed = fallback.processed;
        remaining = fallback.remaining;
      }
    }

    await heartbeat(service, batch.id, token);

    if (remaining === 0) {
      // Drain every remaining preview-DUPLICATE attribution before finalize.
      for (;;) {
        const drained = await processPreviewDuplicateRows(
          service,
          batch,
          Math.min(LEAD_IMPORT_CHUNK_SIZE, 200),
        ).catch(() => 0);
        if (drained === 0) break;
        await heartbeat(service, batch.id, token);
      }
      const finalBatch = await finalizeBatch(service, batch, token);
      leaseHeld = false;
      return {
        batchId: batch.id,
        status: finalBatch?.status ?? "IMPORTING",
        processedInChunk: processed,
        remaining: 0,
        effectiveLimit: limit,
      };
    }

    const handled = await countRows(service, batch, ["ACCEPTED", "SKIPPED"]);
    const accepted = await countRows(service, batch, "ACCEPTED");
    const failed = await countRows(service, batch, "SKIPPED", "WITHOUT_LEAD");
    await service
      .from("admission_lead_import_batches")
      .update({
        accepted_rows: accepted,
        processed_rows: handled,
        failed_rows: Math.min(failed, handled),
        last_heartbeat_at: new Date().toISOString(),
        lease_token: null,
        lease_expires_at: null,
      })
      .eq("id", batch.id)
      .eq("lease_token", token);
    leaseHeld = false;
    return {
      batchId: batch.id,
      status: "IMPORTING" as const,
      processedInChunk: processed,
      remaining,
      effectiveLimit: limit,
    };
  } finally {
    await releaseLease().catch(() => undefined);
  }
}

/** Worker entry: advances IMPORTING batches whose lease is free. */
export async function processImportingBatches(
  options: { maxBatches?: number; timeBudgetMs?: number } = {},
) {
  if (!isPublicSupabaseConfigured()) return 0;
  const service = createServiceRoleClient();
  const now = new Date().toISOString();
  const timeBudgetMs = Math.min(
    Math.max(options.timeBudgetMs ?? LEAD_IMPORT_WORKER_TIME_BUDGET_MS, 1_000),
    55_000,
  );
  const { data: batches } = await service
    .from("admission_lead_import_batches")
    .select("id, institution_id")
    .eq("status", "IMPORTING")
    .or(`lease_expires_at.is.null,lease_expires_at.lt.${now}`)
    .order("last_heartbeat_at", { ascending: true, nullsFirst: true })
    .limit(Math.min(Math.max(options.maxBatches ?? 5, 1), 20));
  let chunks = 0;
  const deadline = Date.now() + timeBudgetMs;
  for (const batch of batches ?? []) {
    try {
      // Drain multiple chunks per batch while the soft budget remains so a
      // 5-minute cron tick does not leave thousands of rows waiting on the next fire.
      let chunkLimit = LEAD_IMPORT_CHUNK_SIZE;
      while (Date.now() < deadline) {
        const result = await processLeadImportChunk({
          batchId: batch.id,
          institutionId: batch.institution_id,
          limit: chunkLimit,
        });
        if (!result) break;
        chunks += 1;
        if (result.effectiveLimit && result.effectiveLimit < chunkLimit) {
          chunkLimit = result.effectiveLimit;
        }
        if (result.remaining === 0 || result.status !== "IMPORTING") break;
      }
    } catch (error) {
      logger.error("Lead import chunk failed", {
        batchId: batch.id,
        message: error instanceof Error ? error.message.slice(0, 200) : "unknown",
      });
    }
    if (Date.now() >= deadline) break;
  }
  return chunks;
}
