import "server-only";

import {
  deletionRequestCodeLabel,
  isRpcMissingError,
  parseDeletedLeadDateGroupList,
  parseDeletionBatchDetail,
  parseDeletionBatchList,
  parseDeletionBatchMutation,
  parseDeletionRequestList,
  parseDeletionRequestMutation,
  parseDeletionRequestPreview,
  parseStaffDeletedLeadList,
  type DeletedLeadDateGroupList,
  type DeletionBatchDetail,
  type DeletionBatchList,
  type DeletionBatchMutationResult,
  type DeletionRequestList,
  type DeletionRequestMutationResult,
  type DeletionRequestPreview,
  type StaffDeletedLeadList,
} from "@/lib/data-protection/deletion-requests";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  requireCanonicalGlobalSuperAdmin,
  requireGlobalSuperAdmin,
} from "@/server/authz/require-user";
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
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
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
    await requireGlobalSuperAdmin();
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
  await requireGlobalSuperAdmin();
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
  await requireGlobalSuperAdmin();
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
        "Deletion requests are not available yet. Contact your administrator.",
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
        "Deletion requests are not available yet. Contact your administrator.",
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
        "Deletion requests are not available yet. Contact your administrator.",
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
  await requireGlobalSuperAdmin();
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
        "Deletion requests are not available yet. Contact your administrator.",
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

export type StaffAdmissionsDeletionRequestsWorkspaceLoad = {
  dateGroups: DeletedLeadDateGroupList;
  myRequests: DeletionRequestList;
  /** Phase-2 flat list when date-group RPC is missing but request history still works. */
  flatLeads: StaffDeletedLeadList | null;
};

export async function loadStaffAdmissionsDeletionRequestsWorkspace(query: {
  search?: string;
  groupsLimit: number;
  groupsOffset: number;
  requestsLimit: number;
  requestsOffset: number;
}): Promise<StaffAdmissionsDeletionRequestsWorkspaceLoad> {
  requireConfigured();
  await requireGlobalSuperAdmin();
  const [dateGroups, myRequests] = await Promise.all([
    listDeletedLeadDateGroups({
      search: query.search,
      limit: query.groupsLimit,
      offset: query.groupsOffset,
    }),
    listDeletionRequestsForDataProtection(
      {
        search: query.search,
        limit: query.requestsLimit,
        offset: query.requestsOffset,
        sort: "requested_desc",
      },
      "staff",
    ),
  ]);

  let flatLeads: StaffDeletedLeadList | null = null;
  if (
    dateGroups.code === "UNAVAILABLE" &&
    myRequests.code !== "UNAVAILABLE" &&
    myRequests.code !== "NOT_AUTHORIZED"
  ) {
    flatLeads = await listStaffDeletedLeadsForDeletionRequest({
      search: query.search,
      limit: query.groupsLimit,
      offset: query.groupsOffset,
    });
  }

  return { dateGroups, myRequests, flatLeads };
}

export async function listStaffDeletedLeadsForDeletionRequest(query: {
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<StaffDeletedLeadList> {
  requireConfigured();
  await requireGlobalSuperAdmin();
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

export async function listDeletedLeadDateGroups(query: {
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<DeletedLeadDateGroupList> {
  requireConfigured();
  await requireGlobalSuperAdmin();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_admissions_deleted_lead_date_groups", {
    p_search: query.search?.trim() || null,
    p_limit: query.limit ?? 30,
    p_offset: query.offset ?? 0,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      return parseDeletedLeadDateGroupList({ code: "UNAVAILABLE" });
    }
    logger.error("Deleted lead date groups failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletedLeadDateGroupList(data);
  throwIfUnauthorized(parsed.code);
  return parsed;
}

export async function listDeletedLeadsForDateGroup(query: {
  archivedDate: string;
  search?: string;
  limit?: number;
  offset?: number;
}): Promise<StaffDeletedLeadList> {
  requireConfigured();
  await requireGlobalSuperAdmin();
  if (!DATE_PATTERN.test(query.archivedDate)) {
    throw new AppError("VALIDATION_ERROR", "Archived date is not valid.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("list_admissions_deleted_leads_for_date_group", {
    p_archived_date: query.archivedDate,
    p_search: query.search?.trim() || null,
    p_limit: query.limit ?? 50,
    p_offset: query.offset ?? 0,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      return parseStaffDeletedLeadList({ code: "UNAVAILABLE" });
    }
    logger.error("Deleted leads for date group failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseStaffDeletedLeadList(data);
  throwIfUnauthorized(parsed.code);
  return parsed;
}

export async function createDeletionRequestBatch(input: {
  leadIds: string[];
  reason: string;
  clientRequestId: string;
}): Promise<DeletionBatchMutationResult> {
  requireConfigured();
  await requireGlobalSuperAdmin();
  const leadIds = [...new Set(input.leadIds.filter((id) => UUID_PATTERN.test(id)))];
  if (leadIds.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Select at least one archived lead.");
  }
  if (leadIds.length > 50) {
    throw new AppError("VALIDATION_ERROR", "You can submit at most 50 leads in one batch.");
  }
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
  const { data, error } = await supabase.rpc("create_data_protection_deletion_request_batch", {
    p_lead_ids: leadIds,
    p_reason: reason,
    p_client_request_id: input.clientRequestId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion request batches are not available yet. Contact your administrator.",
      );
    }
    logger.error("Deletion request batch create failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionBatchMutation(data);
  if (parsed.code === "CREATED" || parsed.code === "DUPLICATE_PENDING") {
    return parsed;
  }
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (parsed.code === "VALIDATION_ERROR") {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.message ?? deletionRequestCodeLabel(parsed.code),
    );
  }
  throw new AppError(
    "VALIDATION_ERROR",
    parsed.message ?? deletionRequestCodeLabel(parsed.code),
  );
}

export async function listDeletionRequestBatches(query: {
  search?: string;
  institutionId?: string;
  status?: string;
  limit?: number;
  offset?: number;
  mode?: "super-admin" | "staff";
}): Promise<DeletionBatchList> {
  requireConfigured();
  const mode = query.mode ?? "super-admin";
  if (mode === "super-admin") {
    await requireCanonicalGlobalSuperAdmin();
  } else {
    await requireGlobalSuperAdmin();
  }
  const supabase = await createAuthenticatedServerClient();
  const institutionId =
    query.institutionId && UUID_PATTERN.test(query.institutionId) ? query.institutionId : null;
  const { data, error } = await supabase.rpc("list_data_protection_deletion_request_batches", {
    p_search: query.search?.trim() || null,
    p_institution_id: institutionId,
    p_status: query.status ?? "ALL",
    p_limit: query.limit ?? 25,
    p_offset: query.offset ?? 0,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      return parseDeletionBatchList({ code: "UNAVAILABLE" });
    }
    logger.error("Deletion request batch list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionBatchList(data);
  throwIfUnauthorized(parsed.code);
  return parsed;
}

export async function getDeletionRequestBatch(batchId: string): Promise<DeletionBatchDetail> {
  requireConfigured();
  await requireGlobalSuperAdmin();
  assertUuid(batchId, "Batch");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("get_data_protection_deletion_request_batch", {
    p_batch_id: batchId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      return parseDeletionBatchDetail({ code: "UNAVAILABLE" });
    }
    logger.error("Deletion request batch detail failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionBatchDetail(data);
  throwIfUnauthorized(parsed.code);
  if (parsed.code === "NOT_FOUND") {
    throw new AppError("NOT_FOUND", "Batch was not found.");
  }
  return parsed;
}

export async function decideDeletionRequestBatch(input: {
  batchId: string;
  decision: "APPROVE" | "REJECT";
  requestIds?: string[];
  decisionReason: string;
  confirmBatchReference?: string;
  clientRequestId: string;
}): Promise<DeletionBatchMutationResult> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  assertUuid(input.batchId, "Batch");
  const reason = input.decisionReason.trim();
  if (reason.length < 10) {
    throw new AppError("VALIDATION_ERROR", "Provide a review reason (at least 10 characters).");
  }
  if (input.decision === "APPROVE") {
    const confirm = (input.confirmBatchReference ?? "").trim();
    if (!confirm) {
      throw new AppError("VALIDATION_ERROR", "Type the batch reference to confirm approval.");
    }
  }
  if (!REQUEST_ID_PATTERN.test(input.clientRequestId)) {
    throw new AppError("VALIDATION_ERROR", "Request correlation id is not valid.");
  }
  const requestIds = (input.requestIds ?? []).filter((id) => UUID_PATTERN.test(id));
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("decide_data_protection_deletion_request_batch", {
    p_batch_id: input.batchId,
    p_decision: input.decision,
    p_request_ids: requestIds.length > 0 ? requestIds : null,
    p_decision_reason: reason,
    p_confirm_batch_reference: input.confirmBatchReference?.trim() || null,
    p_client_request_id: input.clientRequestId,
  });
  if (error) {
    if (isRpcMissingError(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Deletion request batches are not available yet. Contact your administrator.",
      );
    }
    logger.error("Deletion request batch decide failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletionBatchMutation(data);
  if (parsed.code === "OK" || parsed.code === "CREATED") {
    return parsed;
  }
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (parsed.code === "CONFIRMATION_MISMATCH" || parsed.code === "VALIDATION_ERROR") {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.message ?? deletionRequestCodeLabel(parsed.code),
    );
  }
  throw new AppError(
    "VALIDATION_ERROR",
    parsed.message ?? deletionRequestCodeLabel(parsed.code),
  );
}
