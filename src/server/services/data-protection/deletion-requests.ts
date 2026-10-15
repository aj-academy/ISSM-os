import "server-only";

import {
  deletionRequestCodeLabel,
  isRpcMissingError,
  parseDeletionRequestList,
  parseDeletionRequestMutation,
  parseDeletionRequestPreview,
  parseStaffDeletedLeadList,
  type DeletionRequestList,
  type DeletionRequestMutationResult,
  type DeletionRequestPreview,
  type StaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsLeadsWriter } from "@/server/authz/admissions";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,80}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export type DeletionRequestListQuery = {
  search?: string;
  institutionId?: string;
  requesterId?: string;
  requestedFrom?: string;
  requestedTo?: string;
  status?: "ALL" | "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  recordType?: "ALL" | "ADMISSIONS_LEAD";
  sort?: "requested_desc" | "requested_asc" | "reference";
  limit?: number;
  offset?: number;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function assertUuid(value: string, label: string) {
  if (!UUID_PATTERN.test(value)) {
    throw new AppError("VALIDATION_ERROR", `${label} is not valid.`);
  }
}

function throwIfUnauthorized(code: string) {
  if (code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
}

function mapMutationFailure(result: DeletionRequestMutationResult): never {
  if (result.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (result.code === "VALIDATION_ERROR") {
    throw new AppError(
      "VALIDATION_ERROR",
      result.message ?? deletionRequestCodeLabel(result.code),
    );
  }
  throw new AppError(
    "VALIDATION_ERROR",
    result.message ?? deletionRequestCodeLabel(result.code),
  );
}

export async function listDeletionRequestsForDataProtection(
  query: DeletionRequestListQuery,
  mode: "super-admin" | "staff" = "super-admin",
): Promise<DeletionRequestList> {
  requireConfigured();
  if (mode === "super-admin") {
    await requireCanonicalGlobalSuperAdmin();
  } else {
    await requireAdmissionsLeadsWriter();
  }
  const supabase = await createAuthenticatedServerClient();
  const institutionId =
    query.institutionId && UUID_PATTERN.test(query.institutionId) ? query.institutionId : null;
  const requesterId =
    query.requesterId && UUID_PATTERN.test(query.requesterId) ? query.requesterId : null;
  const { data, error } = await supabase.rpc("list_data_protection_deletion_requests", {
    p_search: query.search?.trim() || null,
    p_institution_id: institutionId,
    p_requester_id: requesterId,
    p_requested_from:
      query.requestedFrom && DATE_PATTERN.test(query.requestedFrom) ? query.requestedFrom : null,
    p_requested_to:
      query.requestedTo && DATE_PATTERN.test(query.requestedTo) ? query.requestedTo : null,
    p_status: query.status ?? "ALL",
    p_record_type: query.recordType ?? "ALL",
    p_sort: query.sort ?? "requested_desc",
    p_limit: query.limit ?? 25,
    p_offset: query.offset ?? 0,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      return parseDeletionRequestList({ code: "UNAVAILABLE" });
    }
    logger.error("Deletion request list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionRequestList(data);
  throwIfUnauthorized(parsed.code);
  return parsed;
}

export async function previewDeletionRequest(requestId: string): Promise<DeletionRequestPreview> {
  requireConfigured();
  assertUuid(requestId, "Request");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("preview_data_protection_deletion_request", {
    p_request_id: requestId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      return parseDeletionRequestPreview({ code: "UNAVAILABLE" });
    }
    logger.error("Deletion request preview failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionRequestPreview(data);
  throwIfUnauthorized(parsed.code);
  if (parsed.code === "NOT_FOUND") {
    throw new AppError("NOT_FOUND", "Request was not found.");
  }
  return parsed;
}

export async function createDeletionRequest(input: {
  leadId: string;
  reason: string;
  clientRequestId: string;
}): Promise<DeletionRequestMutationResult> {
  requireConfigured();
  await requireAdmissionsLeadsWriter();
  assertUuid(input.leadId, "Lead");
  const reason = input.reason.trim();
  if (reason.length < 10) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Provide a meaningful review reason (at least 10 characters).",
    );
  }
  if (!REQUEST_ID_PATTERN.test(input.clientRequestId)) {
    throw new AppError("VALIDATION_ERROR", "Request correlation id is not valid.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("create_data_protection_deletion_request", {
    p_lead_id: input.leadId,
    p_reason: reason,
    p_client_request_id: input.clientRequestId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion requests are not available until the database migration is applied.",
      );
    }
    logger.error("Deletion request create failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionRequestMutation(data);
  if (parsed.code === "CREATED" || parsed.code === "DUPLICATE_PENDING") {
    return parsed;
  }
  mapMutationFailure(parsed);
}

export async function approveDeletionRequest(input: {
  requestId: string;
  decisionReason: string;
  confirmReference: string;
  clientRequestId: string;
}): Promise<DeletionRequestMutationResult> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  assertUuid(input.requestId, "Request");
  const reason = input.decisionReason.trim();
  if (reason.length < 10) {
    throw new AppError("VALIDATION_ERROR", "Provide a review reason (at least 10 characters).");
  }
  const confirm = input.confirmReference.trim();
  if (!confirm) {
    throw new AppError("VALIDATION_ERROR", "Type the request reference to confirm approval.");
  }
  if (!REQUEST_ID_PATTERN.test(input.clientRequestId)) {
    throw new AppError("VALIDATION_ERROR", "Request correlation id is not valid.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("approve_data_protection_deletion_request", {
    p_request_id: input.requestId,
    p_decision_reason: reason,
    p_confirm_reference: confirm,
    p_client_request_id: input.clientRequestId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion requests are not available until the database migration is applied.",
      );
    }
    logger.error("Deletion request approve failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionRequestMutation(data);
  if (parsed.code === "APPROVED" || parsed.code === "ALREADY_APPROVED") {
    return parsed;
  }
  mapMutationFailure(parsed);
}

export async function rejectDeletionRequest(input: {
  requestId: string;
  decisionReason: string;
  clientRequestId: string;
}): Promise<DeletionRequestMutationResult> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  assertUuid(input.requestId, "Request");
  const reason = input.decisionReason.trim();
  if (reason.length < 10) {
    throw new AppError("VALIDATION_ERROR", "Provide a rejection reason (at least 10 characters).");
  }
  if (!REQUEST_ID_PATTERN.test(input.clientRequestId)) {
    throw new AppError("VALIDATION_ERROR", "Request correlation id is not valid.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("reject_data_protection_deletion_request", {
    p_request_id: input.requestId,
    p_decision_reason: reason,
    p_client_request_id: input.clientRequestId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion requests are not available until the database migration is applied.",
      );
    }
    logger.error("Deletion request reject failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionRequestMutation(data);
  if (parsed.code === "REJECTED" || parsed.code === "ALREADY_REJECTED") {
    return parsed;
  }
  mapMutationFailure(parsed);
}

export async function cancelDeletionRequest(input: {
  requestId: string;
  clientRequestId: string;
}): Promise<DeletionRequestMutationResult> {
  requireConfigured();
  await requireAdmissionsLeadsWriter();
  assertUuid(input.requestId, "Request");
  if (!REQUEST_ID_PATTERN.test(input.clientRequestId)) {
    throw new AppError("VALIDATION_ERROR", "Request correlation id is not valid.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("cancel_data_protection_deletion_request", {
    p_request_id: input.requestId,
    p_client_request_id: input.clientRequestId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion requests are not available until the database migration is applied.",
      );
    }
    logger.error("Deletion request cancel failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionRequestMutation(data);
  if (parsed.code === "CANCELLED" || parsed.code === "ALREADY_CANCELLED") {
    return parsed;
  }
  mapMutationFailure(parsed);
}

export async function listStaffDeletedLeadsForDeletionRequest(query: {
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<StaffDeletedLeadList> {
  requireConfigured();
  await requireAdmissionsLeadsWriter();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_admissions_deleted_leads_for_deletion_request", {
    p_search: query.search?.trim() || null,
    p_limit: query.limit ?? 25,
    p_offset: query.offset ?? 0,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      return parseStaffDeletedLeadList({ code: "UNAVAILABLE" });
    }
    logger.error("Staff deleted leads for deletion request failed", {
      code: error.code ?? "UNKNOWN",
    });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseStaffDeletedLeadList(data);
  throwIfUnauthorized(parsed.code);
  return parsed;
}
