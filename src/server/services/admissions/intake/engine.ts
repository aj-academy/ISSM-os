/**
 * Common lead intake engine — receipt-first state machine.
 *
 * Every provider (Meta, Google Ads, Sheets, Website API, Excel/CSV import)
 * goes through this engine:
 *   1. A durable receipt (admission_integration_intake_events) is persisted as
 *      RECEIVED before any processing, keyed by (institution, provider,
 *      idempotency key).
 *   2. Exactly one caller claims the receipt (PROCESSING, attempt + 1).
 *   3. The payload is validated / normalized, the programme is resolved from
 *      existing masters only, and the lead is resolved-or-created under
 *      advisory locks (duplicate engine).
 *   4. Only a CREATED outcome is assigned, exactly once.
 *   5. The receipt is finalized with a terminal or retryable state.
 *
 * Persistence is injected (see lead-intake.ts for the Supabase adapters) so
 * the orchestration can be exercised deterministically in unit tests. This
 * module must not import server-only modules or secrets.
 */

import {
  ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS,
  ADMISSION_INTAKE_PROCESSING_STALE_SECONDS,
  describeIntakeReceiptDisposition,
  isAutoRetryableIntakeResult,
  isRetryEligibleOutcome,
  type AdmissionIntakeProviderFailure,
} from "@/lib/admissions/intake-policy";
import { safeIntakeErrorMessage } from "@/server/services/admissions/intake/safe-intake-error-message";
import {
  canonicalIntakeMobile,
  isAcceptableIntakeSourceCode,
  isValidIntakeEmail,
  isValidIntakeSource,
  normalizeIntakeEmail,
  resolveIntakeSource,
} from "@/lib/admissions/lead-intake-helpers";
import type {
  AdmissionIntakeErrorCategory,
  AdmissionIntakeReceiptRef,
  AdmissionIntakeResultCode,
  AdmissionLeadIntakePayload,
  AdmissionLeadIntakeResult,
  AdmissionLeadSource,
} from "@/types/admissions";

const MOBILE_DIGITS_MIN = 10;
const MOBILE_DIGITS_MAX = 15;

export type IntakeReceiptRecord = {
  id: string;
  institution_id: string;
  integration_id: string | null;
  provider: string;
  idempotency_key: string;
  external_lead_id: string | null;
  result: AdmissionIntakeResultCode;
  error_category: string | null;
  error_summary: string | null;
  lead_id: string | null;
  existing_lead_id: string | null;
  source: string | null;
  assignment_mode: string | null;
  assigned_to_user_id: string | null;
  attempt_number: number;
  retry_eligible: boolean;
  needs_review: boolean;
  last_attempt_at: string | null;
  received_at: string;
  form_or_campaign: string | null;
  receipt_ref: AdmissionIntakeReceiptRef;
  safe_retry_payload: Record<string, unknown>;
  is_test: boolean;
  receipt_code?: string | null;
  vendor_id?: string | null;
  batch_id?: string | null;
  acknowledgement_status?: string | null;
};

export type NewIntakeReceipt = {
  institutionId: string;
  provider: AdmissionLeadIntakePayload["provider"];
  integrationId: string | null;
  idempotencyKey: string;
  externalLeadId: string | null;
  formOrCampaign: string | null;
  receivedAt: string;
  receiptRef: AdmissionIntakeReceiptRef;
  isTest: boolean;
  /** Sanitized payload stored until a terminal outcome, so a crash can be reprocessed. */
  safeRetryPayload?: Record<string, unknown>;
  receipt_code?: string | null;
  vendor_id?: string | null;
  batch_id?: string | null;
  acknowledgement_status?: string | null;
  vendorId?: string | null;
  batchId?: string | null;
  originalPayload?: Record<string, unknown> | null;
};

/** Providers that create vendor-facing receipts (VR- codes) by default. */
export function isVendorPortalIntakeProvider(provider: string): boolean {
  return (
    provider === "SHIKSHA" ||
    provider === "COLLEGEDUNIA" ||
    provider === "CAREERS360" ||
    provider === "COLLEGEDEKHO" ||
    provider === "GETMYUNI" ||
    provider === "OTHER_LEAD_SOURCE" ||
    provider === "VENDOR_PORTAL"
  );
}

export type IntakeReceiptFinalize = {
  result: AdmissionIntakeResultCode;
  errorCategory: AdmissionIntakeErrorCategory | null;
  errorSummary: string | null;
  leadId: string | null;
  existingLeadId: string | null;
  source: string | null;
  assignmentMode: string | null;
  assignedToUserId: string | null;
  needsReview: boolean;
  retryEligible: boolean;
  safeRetryPayload: Record<string, unknown>;
  externalProgrammeValue: string | null;
};

/**
 * Optimistic ownership check: a write applies only while the receipt is still
 * in the state (and attempt) this caller observed, so an attempt whose stale
 * claim was taken over cannot overwrite the new owner's outcome.
 */
export type IntakeReceiptFence = { result: AdmissionIntakeResultCode; attemptNumber: number };

export type IntakeStore = {
  insertReceiptIfAbsent(input: NewIntakeReceipt): Promise<{ receipt: IntakeReceiptRecord; inserted: boolean }>;
  getReceipt(institutionId: string, eventId: string): Promise<IntakeReceiptRecord | null>;
  claimReceipt(
    institutionId: string,
    eventId: string,
    options: { maxAttempts: number | null; staleSeconds: number },
  ): Promise<IntakeReceiptRecord | null>;
  /** Returns false when the fence no longer matches (nothing written). */
  finalizeReceipt(
    institutionId: string,
    eventId: string,
    patch: IntakeReceiptFinalize,
    fence: IntakeReceiptFence,
  ): Promise<boolean>;
  /**
   * Records the created lead on the PROCESSING receipt before assignment so a
   * crash before finalization resumes with that lead (no second lead, no
   * second assignment) even when the provider has no external lead id.
   */
  recordLeadCheckpoint(
    institutionId: string,
    eventId: string,
    leadId: string,
    fence: IntakeReceiptFence,
  ): Promise<boolean>;
  /** True when some receipt already recorded CREATED for this lead. */
  hasCreatedReceiptForLead(institutionId: string, leadId: string): Promise<boolean>;
  /**
   * Merge non-PII provider attribution onto a PROCESSING receipt (e.g. Meta
   * campaign_id from Graph). Fenced so a stale claim cannot overwrite.
   */
  enrichReceiptAttribution(
    institutionId: string,
    eventId: string,
    patch: { receiptRef: AdmissionIntakeReceiptRef; formOrCampaign?: string | null },
    fence: IntakeReceiptFence,
  ): Promise<boolean>;
};

export type ProgrammeResolution =
  | { ok: true; programmeId: string | null; offeringId: string | null }
  | {
      ok: false;
      reason: "UNKNOWN_PROGRAMME" | "UNKNOWN_OFFERING" | "MAPPING_LOOKUP_FAILED";
    };

export type ResolveAndCreateInput = {
  institutionId: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  email: string | null;
  mobile: string;
  programmeId: string | null;
  offeringId: string | null;
  source: string;
  enquirySummary: string | null;
  externalProvider: string;
  externalLeadId: string | null;
  formOrCampaign: string | null;
  receivedAt: string;
};

export type ResolveAndCreateOutcome =
  | { outcome: "CREATED"; lead: { id: string; programme_id: string | null; admission_program_offering_id: string | null } }
  | { outcome: "DUPLICATE"; reason: string; existingLeadId: string | null }
  | {
      outcome: "AMBIGUOUS_DUPLICATE";
      reason: string;
      existingLeadId: string | null;
      emailMatchLeadId: string | null;
    };

export type IntakeLeadGateway = {
  resolveProgramme(
    institutionId: string,
    input: {
      integrationId: string | null;
      programmeId: string | null;
      offeringId: string | null;
      programmeCode: string | null;
      offeringCode: string | null;
    },
  ): Promise<ProgrammeResolution>;
  resolveAndCreateLead(input: ResolveAndCreateInput): Promise<ResolveAndCreateOutcome>;
  getLead(
    institutionId: string,
    leadId: string,
  ): Promise<{
    id: string;
    assigned_to_user_id: string | null;
    programme_id: string | null;
    admission_program_offering_id: string | null;
  } | null>;
};

export type IntakeAssignmentDecision = {
  assigneeUserId: string | null;
  mode: string;
  fromPreferred: boolean;
};

export type IntakeAssignmentGateway = {
  resolveAssignee(input: {
    institutionId: string;
    programmeId: string | null;
    offeringId: string | null;
    preferredAssigneeId: string | null;
  }): Promise<IntakeAssignmentDecision>;
  /** Atomically claims an unassigned lead + writes the assignment event. */
  assignOnce(input: {
    institutionId: string;
    leadId: string;
    assigneeUserId: string;
    mode: string;
    eventType: "ASSIGNMENT_ENGINE_APPLIED" | "LEAD_ASSIGNED";
    reason: string;
  }): Promise<boolean>;
};

export type IntakeCounterDelta = {
  institutionId: string;
  integrationId: string;
  received: number;
  created: number;
  duplicate: number;
  invalid: number;
  failed: number;
  outcome: AdmissionIntakeResultCode | null;
  errorCategory: string | null;
  errorSummary: string | null;
};

export type IntakeSideEffects = {
  bumpCounters(delta: IntakeCounterDelta): Promise<void>;
  recordTimeline(institutionId: string, leadId: string, eventType: string, remarks: string): Promise<void>;
  warn(message: string, context?: Record<string, unknown>): void;
};

export type IntakeEngineDeps = {
  store: IntakeStore;
  leads: IntakeLeadGateway;
  assignment: IntakeAssignmentGateway;
  effects: IntakeSideEffects;
  now?: () => Date;
  maxAutoAttempts?: number;
  staleSeconds?: number;
};

export type IntakeProcessOptions = {
  /** Operator-initiated: not bound by the automatic attempt cap. */
  manual?: boolean;
  /**
   * Request-path deferred recovery pass. Must not schedule another deferred
   * retry, so a transient failure cannot recurse through `after()`.
   */
  deferred?: boolean;
};

type ValidatedPayload = {
  firstName: string;
  lastName: string;
  middleName: string | null;
  mobile: string;
  email: string | null;
  /** Seeded enum or institution catalogue code (e.g. VENDOR_ALPHA). */
  source: string;
};

export function validateIntakePayload(
  payload: AdmissionLeadIntakePayload,
): ({ ok: true } & ValidatedPayload) | { ok: false; reason: string } {
  const firstName = (payload.firstName ?? "").trim();
  const lastName = (payload.lastName ?? "").trim();
  if (!firstName || !lastName) return { ok: false, reason: "MISSING_NAME" };
  const mobile = canonicalIntakeMobile(payload.mobile);
  if (mobile.length < MOBILE_DIGITS_MIN || mobile.length > MOBILE_DIGITS_MAX) {
    return { ok: false, reason: "INVALID_MOBILE" };
  }
  const email = normalizeIntakeEmail(payload.email);
  if (email && !isValidIntakeEmail(email)) return { ok: false, reason: "INVALID_EMAIL" };
  const source = resolveIntakeSource(payload.source) ?? payload.source.trim().toUpperCase();
  if (!source || !isAcceptableIntakeSourceCode(source)) {
    return { ok: false, reason: "INVALID_SOURCE" };
  }
  return {
    ok: true,
    firstName,
    lastName,
    middleName: payload.middleName?.trim() || null,
    mobile,
    email,
    source,
  };
}

/** Sanitized, non-secret fields needed to re-run a retry-eligible receipt. */
export function buildSafeRetryPayload(payload: AdmissionLeadIntakePayload): Record<string, unknown> {
  return {
    firstName: payload.firstName ?? "",
    middleName: payload.middleName ?? null,
    lastName: payload.lastName ?? "",
    mobile: payload.mobile ?? "",
    email: payload.email ?? null,
    source: payload.source,
    programmeId: payload.programmeId ?? null,
    admissionProgramOfferingId: payload.admissionProgramOfferingId ?? null,
    programmeCode: payload.programmeCode ?? null,
    offeringCode: payload.offeringCode ?? null,
    enquirySummary: payload.enquirySummary ?? null,
    formOrCampaign: payload.formOrCampaign ?? null,
    preferredAssigneeId: payload.preferredAssigneeId ?? null,
    forceUnassigned: payload.forceUnassigned === true,
    externalLeadId: payload.externalLeadId ?? null,
    integrationId: payload.integrationId ?? null,
    importBatchId: payload.provider === "MANUAL_IMPORT" ? payload.importBatchId ?? null : null,
    provider: payload.provider,
    receivedAt: payload.receivedAt ?? null,
    metadata: payload.metadata ?? null,
  };
}

export function payloadFromSafeRetry(
  receipt: IntakeReceiptRecord,
): AdmissionLeadIntakePayload | null {
  const stored = receipt.safe_retry_payload ?? {};
  if (!stored.firstName && !stored.mobile) return null;
  const text = (value: unknown) => (typeof value === "string" ? value : null);
  return {
    institutionId: receipt.institution_id,
    provider: receipt.provider as AdmissionLeadIntakePayload["provider"],
    integrationId: receipt.integration_id,
    importBatchId: receipt.provider === "MANUAL_IMPORT" ? text(stored.importBatchId) : null,
    idempotencyKey: receipt.idempotency_key,
    externalLeadId: text(stored.externalLeadId) ?? receipt.external_lead_id,
    formOrCampaign: text(stored.formOrCampaign) ?? receipt.form_or_campaign,
    metadata:
      stored.metadata && typeof stored.metadata === "object" && !Array.isArray(stored.metadata)
        ? (stored.metadata as Record<string, string | number | boolean | null>)
        : null,
    source: (text(stored.source) ?? "OTHER") as AdmissionLeadSource,
    firstName: text(stored.firstName) ?? "",
    middleName: text(stored.middleName),
    lastName: text(stored.lastName) ?? "",
    mobile: text(stored.mobile) ?? "",
    email: text(stored.email),
    programmeId: text(stored.programmeId),
    admissionProgramOfferingId: text(stored.admissionProgramOfferingId),
    programmeCode: text(stored.programmeCode),
    offeringCode: text(stored.offeringCode),
    enquirySummary: text(stored.enquirySummary),
    preferredAssigneeId: text(stored.preferredAssigneeId),
    forceUnassigned: stored.forceUnassigned === true,
    receivedAt: text(stored.receivedAt) ?? receipt.received_at,
  };
}

export function intakeResultFromReceipt(
  receipt: IntakeReceiptRecord,
  overrides: Partial<AdmissionLeadIntakeResult> = {},
): AdmissionLeadIntakeResult {
  return {
    result: receipt.result,
    leadId: receipt.lead_id,
    existingLeadId: receipt.existing_lead_id,
    reason: receipt.error_summary,
    errorCategory: (receipt.error_category as AdmissionIntakeErrorCategory | null) ?? null,
    source: (receipt.source as AdmissionLeadSource | null) ?? null,
    externalLeadId: receipt.external_lead_id,
    intakeEventId: receipt.id,
    assignmentMode: receipt.assignment_mode,
    assignedToUserId: receipt.assigned_to_user_id,
    needsReview: receipt.needs_review,
    retryEligible: receipt.retry_eligible,
    attemptNumber: receipt.attempt_number,
    receiptCode: receipt.receipt_code ?? null,
    ...overrides,
  };
}

function emptyResult(
  payload: Pick<AdmissionLeadIntakePayload, "source" | "externalLeadId">,
  overrides: Partial<AdmissionLeadIntakeResult>,
): AdmissionLeadIntakeResult {
  return {
    result: "FAILED",
    leadId: null,
    existingLeadId: null,
    reason: null,
    errorCategory: "INTERNAL_ERROR",
    source: payload.source ?? null,
    externalLeadId: payload.externalLeadId ?? null,
    intakeEventId: null,
    assignmentMode: null,
    assignedToUserId: null,
    ...overrides,
  };
}

export function createAdmissionIntakeEngine(deps: IntakeEngineDeps) {
  const now = deps.now ?? (() => new Date());
  const maxAutoAttempts = deps.maxAutoAttempts ?? ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS;
  const staleSeconds = deps.staleSeconds ?? ADMISSION_INTAKE_PROCESSING_STALE_SECONDS;

  async function bump(
    receipt: Pick<IntakeReceiptRecord, "institution_id" | "integration_id">,
    delta: Partial<Omit<IntakeCounterDelta, "institutionId" | "integrationId">>,
  ) {
    if (!receipt.integration_id) return;
    try {
      await deps.effects.bumpCounters({
        institutionId: receipt.institution_id,
        integrationId: receipt.integration_id,
        received: 0,
        created: 0,
        duplicate: 0,
        invalid: 0,
        failed: 0,
        outcome: null,
        errorCategory: null,
        errorSummary: null,
        ...delta,
      });
    } catch {
      deps.effects.warn("Integration counter update failed");
    }
  }

  /** Best-effort: runs after the receipt outcome is durable and must not change it. */
  async function timeline(institutionId: string, leadId: string, eventType: string, remarks: string) {
    try {
      await deps.effects.recordTimeline(institutionId, leadId, eventType, remarks);
    } catch {
      deps.effects.warn("Intake timeline write failed", { leadId });
    }
  }

  async function finalize(
    receipt: IntakeReceiptRecord,
    patch: IntakeReceiptFinalize,
  ): Promise<IntakeReceiptRecord> {
    const applied = await deps.store.finalizeReceipt(receipt.institution_id, receipt.id, patch, {
      result: receipt.result,
      attemptNumber: receipt.attempt_number,
    });
    const result = patch.result;
    if (applied) {
      await bump(receipt, {
        created: result === "CREATED" ? 1 : 0,
        duplicate: result === "DUPLICATE" || result === "AMBIGUOUS_DUPLICATE" ? 1 : 0,
        invalid: result === "INVALID" ? 1 : 0,
        failed:
          result === "FAILED" ||
          result === "PROVIDER_ERROR" ||
          result === "AUTH_ERROR" ||
          result === "RATE_LIMITED" ||
          result === "PERMANENT_FAILURE"
            ? 1
            : 0,
        outcome: result,
        errorCategory: patch.errorCategory,
        errorSummary: patch.errorSummary,
      });
    } else {
      // Counters are not bumped: the owning attempt records the outcome.
      deps.effects.warn("Intake receipt changed owner before finalize; outcome not written", {
        eventId: receipt.id,
      });
    }
    return {
      ...receipt,
      result,
      error_category: patch.errorCategory,
      error_summary: patch.errorSummary,
      lead_id: patch.leadId,
      existing_lead_id: patch.existingLeadId,
      source: patch.source,
      assignment_mode: patch.assignmentMode,
      assigned_to_user_id: patch.assignedToUserId,
      needs_review: patch.needsReview,
      retry_eligible: patch.retryEligible,
      safe_retry_payload: patch.safeRetryPayload,
    };
  }

  function basePatch(receipt: IntakeReceiptRecord): IntakeReceiptFinalize {
    return {
      result: "FAILED",
      errorCategory: null,
      errorSummary: null,
      leadId: null,
      existingLeadId: null,
      source: receipt.source,
      assignmentMode: null,
      assignedToUserId: null,
      needsReview: false,
      retryEligible: false,
      safeRetryPayload: {},
      externalProgrammeValue: null,
    };
  }

  /** Persist a receipt before any processing. Throws when it cannot be stored. */
  async function recordReceipt(input: NewIntakeReceipt) {
    const { receipt, inserted } = await deps.store.insertReceiptIfAbsent(input);
    if (inserted) await bump(receipt, { received: 1 });
    return { receipt, inserted };
  }

  /**
   * Explains a receipt that could not be claimed: replay its stored outcome,
   * report an in-flight attempt, or convert an exhausted retryable receipt
   * into PERMANENT_FAILURE (operator retry still allowed).
   */
  async function resolveUnclaimed(
    receipt: IntakeReceiptRecord,
    options: IntakeProcessOptions,
  ): Promise<AdmissionLeadIntakeResult> {
    const disposition = describeIntakeReceiptDisposition(receipt, {
      manual: options.manual === true,
      now: now().getTime(),
      maxAttempts: maxAutoAttempts,
      staleSeconds,
    });
    if (disposition === "IN_FLIGHT" || disposition === "CLAIMABLE") {
      return intakeResultFromReceipt(receipt, {
        result: "PROCESSING",
        reason: "IN_FLIGHT",
        replayed: true,
      });
    }
    if (disposition === "EXHAUSTED" && (isAutoRetryableIntakeResult(receipt.result) || receipt.result === "PROCESSING")) {
      const reason = safeIntakeErrorMessage(
        `RETRY_ATTEMPTS_EXHAUSTED${receipt.error_summary ? `: ${receipt.error_summary}` : ""}`,
      );
      const finalized = await finalize(receipt, {
        ...basePatch(receipt),
        result: "PERMANENT_FAILURE",
        errorCategory: "PERMANENT_FAILURE",
        errorSummary: reason,
        needsReview: true,
        retryEligible: true,
        safeRetryPayload: receipt.safe_retry_payload ?? {},
      });
      return intakeResultFromReceipt(finalized);
    }
    return intakeResultFromReceipt(receipt, {
      reason: receipt.error_summary ?? "IDEMPOTENT_REPLAY",
      replayed: true,
    });
  }

  /** Claim a receipt for one attempt; null when another caller owns it or it is final. */
  async function claim(receipt: IntakeReceiptRecord, options: IntakeProcessOptions) {
    return deps.store.claimReceipt(receipt.institution_id, receipt.id, {
      maxAttempts: options.manual ? null : maxAutoAttempts,
      staleSeconds,
    });
  }

  /**
   * A temporary failure on the attempt that reaches the automatic cap is
   * finalized as PERMANENT_FAILURE: the worker never picks it again, so it
   * must surface as operator-actionable instead of looking auto-retryable.
   */
  function capAutoRetry(receipt: IntakeReceiptRecord, patch: IntakeReceiptFinalize): IntakeReceiptFinalize {
    if (!isAutoRetryableIntakeResult(patch.result) || receipt.attempt_number < maxAutoAttempts) return patch;
    return {
      ...patch,
      result: "PERMANENT_FAILURE",
      errorCategory: "PERMANENT_FAILURE",
      errorSummary: safeIntakeErrorMessage(
        `RETRY_ATTEMPTS_EXHAUSTED${patch.errorSummary ? `: ${patch.errorSummary}` : ""}`,
      ),
      needsReview: true,
      retryEligible: true,
    };
  }

  /** Record a provider-level failure (e.g. Meta Graph fetch) on a claimed receipt. */
  async function failClaimed(
    receipt: IntakeReceiptRecord,
    failure: AdmissionIntakeProviderFailure,
  ): Promise<AdmissionLeadIntakeResult> {
    const retryEligible = isRetryEligibleOutcome(failure.result, failure.reason);
    const finalized = await finalize(
      receipt,
      capAutoRetry(receipt, {
        ...basePatch(receipt),
        result: failure.result,
        errorCategory: failure.category,
        errorSummary: safeIntakeErrorMessage(failure.reason),
        needsReview: failure.result === "AUTH_ERROR" || failure.result === "PERMANENT_FAILURE",
        retryEligible,
        safeRetryPayload: receipt.safe_retry_payload ?? {},
      }),
    );
    return intakeResultFromReceipt(finalized);
  }

  async function assignCreatedLead(
    receipt: IntakeReceiptRecord,
    payload: AdmissionLeadIntakePayload,
    lead: { id: string; programme_id: string | null; admission_program_offering_id: string | null },
  ) {
    try {
      if (payload.forceUnassigned) {
        return { mode: "MANUAL", assignedToUserId: null as string | null };
      }
      const preferredAssigneeId = payload.preferredAssigneeId?.trim() || null;
      if (!preferredAssigneeId) {
        return { mode: "MANUAL", assignedToUserId: null as string | null };
      }
      const decision = await deps.assignment.resolveAssignee({
        institutionId: receipt.institution_id,
        programmeId: lead.programme_id,
        offeringId: lead.admission_program_offering_id,
        preferredAssigneeId,
      });
      if (!decision.assigneeUserId) {
        return { mode: decision.mode, assignedToUserId: null as string | null };
      }
      const claimed = await deps.assignment.assignOnce({
        institutionId: receipt.institution_id,
        leadId: lead.id,
        assigneeUserId: decision.assigneeUserId,
        mode: decision.mode,
        eventType: decision.fromPreferred ? "LEAD_ASSIGNED" : "ASSIGNMENT_ENGINE_APPLIED",
        reason: `${decision.fromPreferred ? "Assigned" : "Auto-assigned"} from ${payload.provider} intake`,
      });
      if (claimed) return { mode: decision.mode, assignedToUserId: decision.assigneeUserId };
      const current = await deps.leads.getLead(receipt.institution_id, lead.id);
      return { mode: decision.mode, assignedToUserId: current?.assigned_to_user_id ?? null };
    } catch (error) {
      deps.effects.warn("Intake assignment failed (lead still created)", {
        leadId: lead.id,
        message: error instanceof Error ? safeIntakeErrorMessage(error.message) : "unknown",
      });
      return { mode: null as string | null, assignedToUserId: null as string | null };
    }
  }

  type CreatedLeadRef = {
    id: string;
    programme_id: string | null;
    admission_program_offering_id: string | null;
  };

  /**
   * Persist source attribution (+ Duplicate Inbox on duplicate). Never throws —
   * intake success must not depend on attribution tables being present.
   */
  async function attributeIntakeSource(input: {
    institutionId: string;
    leadId: string;
    sourceCode: string | null | undefined;
    origin: "INTEGRATION" | "IMPORT" | "WEBSITE" | "OTHER";
    intakeEventId: string;
    formOrCampaign?: string | null;
    importBatchId?: string | null;
    isDuplicate: boolean;
    incoming?: {
      firstName?: string | null;
      lastName?: string | null;
      mobile?: string | null;
      email?: string | null;
    };
    vendorLabel?: string | null;
  }) {
    if (!input.sourceCode) return;
    try {
      const { recordLeadSourceAttribution, resolveSourceByCodeOrId } = await import(
        "@/server/services/admissions/lead-sources"
      );
      const source = await resolveSourceByCodeOrId({
        institutionId: input.institutionId,
        sourceCode: input.sourceCode,
        activeOnly: false,
      });
      if (!source) return;
      const attr = await recordLeadSourceAttribution({
        institutionId: input.institutionId,
        leadId: input.leadId,
        sourceId: source.id,
        origin: input.origin,
        intakeEventId: input.intakeEventId,
        importBatchId: input.importBatchId ?? null,
        formOrCampaign: input.formOrCampaign ?? null,
        seenAt: new Date().toISOString(),
      });
      if (input.isDuplicate) {
        const { recordDuplicateSubmission } = await import(
          "@/server/services/admissions/lead-duplicate-inbox"
        );
        const duplicateType =
          input.origin === "IMPORT"
            ? "IMPORT"
            : source.category === "VENDOR" || source.category === "PARTNER"
              ? "VENDOR"
              : "INTEGRATION";
        await recordDuplicateSubmission({
          institutionId: input.institutionId,
          duplicateType,
          status: "AUTO_MATCHED",
          matchReason: "Matched existing canonical lead during intake.",
          incomingFirstName: input.incoming?.firstName ?? null,
          incomingLastName: input.incoming?.lastName ?? null,
          incomingMobile: input.incoming?.mobile ?? null,
          incomingEmail: input.incoming?.email ?? null,
          sourceCode: source.code,
          sourceId: source.id,
          vendorLabel: input.vendorLabel ?? source.name,
          intakeEventId: input.intakeEventId,
          importBatchId: input.importBatchId ?? null,
          existingLeadId: input.leadId,
          attributionId: attr.attributionId,
          origin: input.origin === "IMPORT" ? "IMPORT" : "EXTERNAL",
          suppressNotification: input.origin === "IMPORT",
        });
      }
    } catch (error) {
      deps.effects.warn("Intake source attribution skipped", {
        leadId: input.leadId,
        message: error instanceof Error ? safeIntakeErrorMessage(error.message) : "unknown",
      });
    }
  }

  /** Assignment (exactly once) → CREATED finalize → timeline. */
  async function completeCreated(
    receipt: IntakeReceiptRecord,
    payload: AdmissionLeadIntakePayload,
    lead: CreatedLeadRef,
    source: string | null,
    rawProgramme: string | null,
  ): Promise<AdmissionLeadIntakeResult> {
    const assignment = await assignCreatedLead(receipt, payload, lead);

    const finalized = await finalize(receipt, {
      ...basePatch(receipt),
      result: "CREATED",
      errorCategory: "SUCCESS",
      errorSummary: null,
      leadId: lead.id,
      source,
      assignmentMode: assignment.mode,
      assignedToUserId: assignment.assignedToUserId,
      externalProgrammeValue: rawProgramme,
    });
    await attributeIntakeSource({
      institutionId: receipt.institution_id,
      leadId: lead.id,
      sourceCode: source,
      origin: payload.provider === "MANUAL_IMPORT" ? "IMPORT" : "INTEGRATION",
      intakeEventId: receipt.id,
      formOrCampaign: payload.formOrCampaign ?? null,
      importBatchId: payload.provider === "MANUAL_IMPORT" ? payload.importBatchId ?? null : null,
      isDuplicate: false,
      vendorLabel:
        typeof payload.metadata?.vendor === "string" ? payload.metadata.vendor : null,
    });
    await timeline(
      receipt.institution_id,
      lead.id,
      payload.provider === "MANUAL_IMPORT" ? "LEAD_IMPORTED" : "LEAD_CREATED_FROM_INTEGRATION",
      `Created via ${payload.provider}`,
    );
    if (assignment.assignedToUserId) {
      await timeline(
        receipt.institution_id,
        lead.id,
        "LEAD_ASSIGNED",
        `Assigned via ${payload.provider} intake`,
      );
    }
    return intakeResultFromReceipt(finalized);
  }

  /** Runs validation → programme → resolve/create → assignment on a claimed receipt. */
  async function runClaimed(
    receipt: IntakeReceiptRecord,
    payload: AdmissionLeadIntakePayload,
  ): Promise<AdmissionLeadIntakeResult> {
    const rawProgramme = payload.programmeCode?.trim() || null;
    let checkpointLeadId: string | null = receipt.lead_id;
    try {
      if (payload.isTest || receipt.is_test) {
        const finalized = await finalize(receipt, {
          ...basePatch(receipt),
          result: "TEST_EVENT",
          errorCategory: "TEST_EVENT",
          errorSummary: "PROVIDER_TEST_SUBMISSION",
        });
        return intakeResultFromReceipt(finalized);
      }

      // A previous attempt created the lead and crashed before finalizing:
      // resume with that lead instead of re-running creation.
      if (receipt.lead_id) {
        const resumed = await deps.leads.getLead(receipt.institution_id, receipt.lead_id);
        if (resumed) {
          const source = isValidIntakeSource(payload.source)
            ? payload.source
            : ((receipt.source as AdmissionLeadSource | null) ?? null);
          return await completeCreated(receipt, payload, resumed, source, rawProgramme);
        }
        checkpointLeadId = null;
      }

      const validated = validateIntakePayload(payload);
      if (!validated.ok) {
        const finalized = await finalize(receipt, {
          ...basePatch(receipt),
          result: "INVALID",
          errorCategory: "INVALID_DATA",
          errorSummary: validated.reason,
          source: payload.source ?? null,
          externalProgrammeValue: rawProgramme,
        });
        return intakeResultFromReceipt(finalized);
      }

      const programme = await deps.leads.resolveProgramme(receipt.institution_id, {
        integrationId: payload.integrationId ?? null,
        programmeId: payload.programmeId ?? null,
        offeringId: payload.admissionProgramOfferingId ?? null,
        programmeCode: rawProgramme,
        offeringCode: payload.offeringCode?.trim() || null,
      });
      if (!programme.ok) {
        const finalized = await finalize(receipt, {
          ...basePatch(receipt),
          result: "INVALID",
          errorCategory: "INVALID_DATA",
          errorSummary: programme.reason,
          source: validated.source,
          needsReview: true,
          retryEligible: true,
          safeRetryPayload: buildSafeRetryPayload(payload),
          externalProgrammeValue: rawProgramme ?? payload.offeringCode?.trim() ?? null,
        });
        return intakeResultFromReceipt(finalized);
      }

      const outcome = await deps.leads.resolveAndCreateLead({
        institutionId: receipt.institution_id,
        firstName: validated.firstName,
        middleName: validated.middleName,
        lastName: validated.lastName,
        email: validated.email,
        mobile: validated.mobile,
        programmeId: programme.programmeId,
        offeringId: programme.offeringId,
        source: validated.source,
        enquirySummary: payload.enquirySummary ?? null,
        externalProvider: payload.provider,
        externalLeadId: payload.externalLeadId ?? null,
        formOrCampaign: payload.formOrCampaign ?? null,
        receivedAt: payload.receivedAt ?? receipt.received_at,
      });

      if (outcome.outcome === "AMBIGUOUS_DUPLICATE") {
        const finalized = await finalize(receipt, {
          ...basePatch(receipt),
          result: "AMBIGUOUS_DUPLICATE",
          errorCategory: "DUPLICATE",
          errorSummary: outcome.reason || "AMBIGUOUS_MOBILE_EMAIL_CONFLICT",
          existingLeadId: outcome.existingLeadId,
          source: validated.source,
          needsReview: true,
          externalProgrammeValue: rawProgramme,
        });
        if (outcome.existingLeadId) {
          await timeline(
            receipt.institution_id,
            outcome.existingLeadId,
            "INTEGRATION_DUPLICATE",
            `Ambiguous duplicate from ${payload.provider}; needs review (email matched another lead)`,
          );
        }
        return intakeResultFromReceipt(finalized, { emailMatchLeadId: outcome.emailMatchLeadId });
      }

      let createdLead: CreatedLeadRef | null = outcome.outcome === "CREATED" ? outcome.lead : null;

      if (
        outcome.outcome === "DUPLICATE" &&
        outcome.reason === "DUPLICATE_EXTERNAL_LEAD_ID" &&
        outcome.existingLeadId &&
        !(await deps.store.hasCreatedReceiptForLead(receipt.institution_id, outcome.existingLeadId))
      ) {
        // A previous attempt created this lead but crashed before finalizing
        // its receipt: complete that creation instead of reporting a duplicate.
        const existing = await deps.leads.getLead(receipt.institution_id, outcome.existingLeadId);
        if (existing) createdLead = existing;
      }

      if (!createdLead) {
        const duplicate = outcome as Extract<ResolveAndCreateOutcome, { outcome: "DUPLICATE" }>;
        const finalized = await finalize(receipt, {
          ...basePatch(receipt),
          result: "DUPLICATE",
          errorCategory: "DUPLICATE",
          errorSummary: duplicate.reason || "DUPLICATE",
          existingLeadId: duplicate.existingLeadId,
          source: validated.source,
          externalProgrammeValue: rawProgramme,
        });
        if (duplicate.existingLeadId) {
          await attributeIntakeSource({
            institutionId: receipt.institution_id,
            leadId: duplicate.existingLeadId,
            isDuplicate: true,
            sourceCode: validated.source,
            origin: payload.provider === "MANUAL_IMPORT" ? "IMPORT" : "INTEGRATION",
            intakeEventId: finalized.id,
            formOrCampaign: payload.formOrCampaign ?? null,
            importBatchId: payload.provider === "MANUAL_IMPORT" ? payload.importBatchId ?? null : null,
            incoming: {
              firstName: validated.firstName,
              lastName: validated.lastName,
              mobile: validated.mobile,
              email: validated.email,
            },
            vendorLabel:
              typeof payload.metadata?.vendor === "string" ? payload.metadata.vendor : null,
          });
          await timeline(
            receipt.institution_id,
            duplicate.existingLeadId,
            "INTEGRATION_DUPLICATE",
            `Duplicate intake from ${payload.provider}; primary source preserved`,
          );
        }
        return intakeResultFromReceipt(finalized);
      }

      try {
        const recorded = await deps.store.recordLeadCheckpoint(
          receipt.institution_id,
          receipt.id,
          createdLead.id,
          { result: receipt.result, attemptNumber: receipt.attempt_number },
        );
        if (recorded) checkpointLeadId = createdLead.id;
      } catch {
        // Recovery still works through the provider-scoped external lead id.
        deps.effects.warn("Intake lead checkpoint failed", { eventId: receipt.id });
      }

      return await completeCreated(receipt, payload, createdLead, validated.source, rawProgramme);
    } catch (error) {
      const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
      const reason = safeIntakeErrorMessage(message);
      try {
        const finalized = await finalize(
          receipt,
          capAutoRetry(receipt, {
            ...basePatch(receipt),
            result: "FAILED",
            errorCategory: "INTERNAL_ERROR",
            errorSummary: reason,
            leadId: checkpointLeadId,
            source: payload.source ?? null,
            retryEligible: true,
            safeRetryPayload: buildSafeRetryPayload(payload),
            externalProgrammeValue: rawProgramme,
          }),
        );
        return intakeResultFromReceipt(finalized);
      } catch {
        // Receipt stays PROCESSING; it becomes reclaimable once stale.
        deps.effects.warn("Intake receipt finalize failed", { eventId: receipt.id });
        return intakeResultFromReceipt(receipt, {
          result: "FAILED",
          errorCategory: "INTERNAL_ERROR",
          reason,
          retryEligible: true,
        });
      }
    }
  }

  /** Authoritative entry point: persist receipt → claim → process → finalize. */
  async function process(
    payload: AdmissionLeadIntakePayload,
    options: IntakeProcessOptions = {},
  ): Promise<AdmissionLeadIntakeResult> {
    if (!payload.institutionId || !payload.idempotencyKey || !payload.provider) {
      return emptyResult(payload, {
        result: "INVALID",
        reason: "MISSING_INTAKE_CONTEXT",
        errorCategory: "INVALID_DATA",
      });
    }

    let receipt: IntakeReceiptRecord;
    try {
      ({ receipt } = await recordReceipt({
        institutionId: payload.institutionId,
        provider: payload.provider,
        integrationId: payload.integrationId ?? null,
        idempotencyKey: payload.idempotencyKey,
        externalLeadId: payload.externalLeadId ?? null,
        formOrCampaign: payload.formOrCampaign ?? null,
        receivedAt: payload.receivedAt ?? now().toISOString(),
        receiptRef: payload.receiptRef ?? {},
        isTest: payload.isTest === true,
        safeRetryPayload: payload.isTest ? {} : buildSafeRetryPayload(payload),
        vendorId: payload.vendorId ?? null,
        batchId: payload.provider === "MANUAL_IMPORT" ? null : payload.batchId ?? null,
      }));
    } catch (error) {
      deps.effects.warn("Intake receipt could not be persisted", {
        message: error instanceof Error ? safeIntakeErrorMessage(error.message) : "unknown",
      });
      return emptyResult(payload, {
        result: "FAILED",
        reason: "RECEIPT_PERSIST_FAILED",
        errorCategory: "INTERNAL_ERROR",
        retryEligible: true,
      });
    }

    let claimed: IntakeReceiptRecord | null;
    try {
      claimed = await claim(receipt, options);
    } catch (error) {
      deps.effects.warn("Intake receipt claim failed; left for retry worker", {
        eventId: receipt.id,
        message: error instanceof Error ? safeIntakeErrorMessage(error.message) : "unknown",
      });
      return intakeResultFromReceipt(receipt, {
        result: "FAILED",
        errorCategory: "INTERNAL_ERROR",
        reason: "RECEIPT_CLAIM_FAILED",
        retryEligible: true,
      });
    }
    if (!claimed) return resolveUnclaimed(receipt, options);
    return runClaimed(claimed, payload);
  }

  async function enrichClaimedAttribution(
    receipt: IntakeReceiptRecord,
    patch: { receiptRef: AdmissionIntakeReceiptRef; formOrCampaign?: string | null },
  ) {
    return deps.store.enrichReceiptAttribution(
      receipt.institution_id,
      receipt.id,
      patch,
      { result: receipt.result, attemptNumber: receipt.attempt_number },
    );
  }

  return {
    recordReceipt,
    claim,
    resolveUnclaimed,
    failClaimed,
    runClaimed,
    enrichClaimedAttribution,
    process,
  };
}

export type AdmissionIntakeEngine = ReturnType<typeof createAdmissionIntakeEngine>;
