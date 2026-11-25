import "server-only";

import { randomUUID } from "node:crypto";
import {
  DOCUMENT_RECOVERY_MIN_KEY_LENGTH,
  DOCUMENT_RECOVERY_MIN_REASON_LENGTH,
  DOCUMENT_RECOVERY_QUARANTINE_BUCKET,
  DOCUMENT_RECOVERY_RESTORABLE_STATUSES,
  documentRestoreExpectedOutcome,
  emptyDocumentRecoveryList,
  isDocumentRecoveryStatus,
  isRpcMissingError,
  mapDocumentRecoveryRpcError,
  parseDocumentRecoveryRow,
  parseDocumentRecoverySort,
  parseDocumentRecoveryStatusFilter,
  summarizeDocumentRecoveryStatuses,
  type DocumentQuarantineResult,
  type DocumentRecoveryFilterOption,
  type DocumentRecoveryListItem,
  type DocumentRecoveryListPayload,
  type DocumentRecoverySort,
  type DocumentRecoveryStatusFilter,
  type DocumentRestorePreview,
  type DocumentRestoreResult,
} from "@/lib/data-protection/document-recovery";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAdmissionsDocumentsUploader } from "@/server/authz/admissions";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { callDocumentRecoveryRpc } from "@/server/db/document-recovery-executor";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  assertRowVisibleToActor,
  loadActorScopeContext,
  visibleIdsForTable,
} from "@/server/identity/service-scope";
import {
  copyAdmissionDocumentToQuarantine,
  DocumentQuarantineStorageError,
  ensureOriginalObjectMatches,
  verifyQuarantineCopy,
} from "@/server/services/data-protection/document-quarantine-storage";
import { assertDocumentRecoveryEnabled } from "@/server/services/data-protection/document-recovery-gate";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,80}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TABLE = "data_protection_document_recovery";
const SUMMARY_SCAN_LIMIT = 5000;

export type DocumentRecoveryListQuery = {
  search?: string;
  institutionId?: string;
  status?: DocumentRecoveryStatusFilter | string;
  initiatedFrom?: string;
  initiatedTo?: string;
  sort?: DocumentRecoverySort | string;
  limit?: number;
  offset?: number;
};

type RecoveryRow = Record<string, unknown>;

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

function throwRpcError(
  error: { message?: string | null; code?: string | null },
  context: string,
): never {
  if (isRpcMissingError(error)) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Document recovery is not available until the database migration is applied.",
    );
  }
  const mapped = mapDocumentRecoveryRpcError(error);
  if (mapped.code === "INTERNAL_ERROR") {
    logger.error(`${context} failed`, { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  throw new AppError(mapped.code, mapped.message);
}

function unwrapRow(data: unknown): RecoveryRow {
  const row = (Array.isArray(data) ? data[0] : data) as RecoveryRow | null | undefined;
  if (!row || typeof row !== "object") {
    throw new AppError("INTERNAL_ERROR");
  }
  return row;
}

function rowStatus(row: RecoveryRow) {
  return isDocumentRecoveryStatus(row.operation_status) ? row.operation_status : null;
}

/** Records a failure. Never throws; the original Storage object is never touched. */
async function markRecoveryFailed(
  actorUserId: string,
  recoveryId: string,
  code: string,
  reason: string,
  needsReconciliation: boolean,
) {
  try {
    const { error } = await callDocumentRecoveryRpc(
      actorUserId,
      `select * from public.data_protection_mark_document_recovery_failed($1, $2, $3, $4)`,
      [recoveryId, code, reason, needsReconciliation],
    );
    if (error) {
      logger.error("Document recovery mark-failed RPC failed", { code: error.code ?? "UNKNOWN" });
    }
  } catch (error) {
    logger.error("Document recovery mark-failed threw", {
      error: error instanceof Error ? error.message : "unknown",
    });
  }
}

function storageFailureMessage(error: DocumentQuarantineStorageError) {
  switch (error.kind) {
    case "ORIGINAL_MISSING":
      return "The original document file could not be read.";
    case "FILE_TOO_LARGE":
      return "The document is too large to quarantine.";
    case "CHECKSUM_MISMATCH":
      return "The quarantine copy failed checksum verification.";
    case "ORIGINAL_CHANGED":
      return "The original document changed during the operation.";
    case "INVALID_INPUT":
      return "The document location is not valid for quarantine.";
    default:
      return "Document storage operation failed.";
  }
}

/**
 * Staff quarantine ("remove") for Admissions OTHER documents.
 * Order: begin RPC (durable COPYING row) -> verified Storage copy -> finalize RPC.
 * The original Storage object is retained.
 */
export async function quarantineAdmissionApplicationDocument(input: {
  documentId: string;
  reason: string;
  idempotencyKey: string;
  correlationId?: string;
}): Promise<DocumentQuarantineResult> {
  requireConfigured();
  assertDocumentRecoveryEnabled();
  const access = await requireAdmissionsDocumentsUploader();
  const actorUserId = access.session.user.id;
  assertUuid(input.documentId, "Document");
  const reason = input.reason.trim();
  if (reason.length < DOCUMENT_RECOVERY_MIN_REASON_LENGTH) {
    throw new AppError(
      "VALIDATION_ERROR",
      `Provide a reason of at least ${DOCUMENT_RECOVERY_MIN_REASON_LENGTH} characters.`,
    );
  }
  const idempotencyKey = input.idempotencyKey.trim();
  if (!KEY_PATTERN.test(idempotencyKey)) {
    throw new AppError("VALIDATION_ERROR", "Request key is not valid.");
  }
  const correlationId = input.correlationId?.trim() || randomUUID();
  if (!KEY_PATTERN.test(correlationId) || correlationId.length < DOCUMENT_RECOVERY_MIN_KEY_LENGTH) {
    throw new AppError("VALIDATION_ERROR", "Request correlation id is not valid.");
  }

  const { data: beginData, error: beginError } = await callDocumentRecoveryRpc(
    actorUserId,
    `select * from public.data_protection_begin_document_quarantine($1, $2, $3, $4)`,
    [input.documentId, reason, idempotencyKey, correlationId],
  );
  if (beginError) throwRpcError(beginError, "Document quarantine begin");

  const begun = unwrapRow(beginData);
  const recoveryId = String(begun.id ?? "");
  assertUuid(recoveryId, "Recovery");
  const status = rowStatus(begun);

  if (status === "QUARANTINED") {
    return { recoveryId, documentId: input.documentId, status, idempotent: true };
  }
  if (status === "RESTORED" || status === "FAILED" || status === "RESTORING") {
    throw new AppError(
      "CONFLICT",
      "This quarantine request already finished. Submit a new request if you still need to remove the document.",
    );
  }

  const institutionId = String(begun.institution_id ?? "");
  const originalBucket = String(begun.original_bucket ?? "");
  const originalPath = String(begun.original_object_path ?? "");

  let copy;
  try {
    copy = await copyAdmissionDocumentToQuarantine({
      institutionId,
      recoveryId,
      originalBucket,
      originalPath,
    });
  } catch (error) {
    const storageError = error instanceof DocumentQuarantineStorageError ? error : null;
    const partial = storageError ? storageError.maybePartial : true;
    logger.error("Document quarantine copy failed", {
      recoveryId,
      kind: storageError?.kind ?? "UNKNOWN",
      partial,
    });
    await markRecoveryFailed(
      actorUserId,
      recoveryId,
      storageError?.kind ?? "STORAGE_COPY_FAILED",
      storageError ? storageFailureMessage(storageError) : "Document storage operation failed.",
      partial,
    );
    throw new AppError(
      "INTERNAL_ERROR",
      "The document could not be quarantined. It remains available; an administrator can review the failed operation.",
    );
  }

  const { data: finalData, error: finalError } = await callDocumentRecoveryRpc(
    actorUserId,
    `select * from public.data_protection_finalize_document_quarantine($1, $2, $3, $4, $5, $6, $7)`,
    [
      recoveryId,
      copy.recoveryPath,
      copy.checksum,
      copy.fileSize,
      copy.contentType,
      copy.etag,
      correlationId,
    ],
  );
  if (finalError) {
    // The verified copy exists but metadata was not finalized.
    await markRecoveryFailed(
      actorUserId,
      recoveryId,
      "FINALIZE_FAILED",
      "Quarantine copy exists but metadata finalization failed.",
      true,
    );
    throwRpcError(finalError, "Document quarantine finalize");
  }

  const finalized = unwrapRow(finalData);
  return {
    recoveryId,
    documentId: input.documentId,
    status: rowStatus(finalized) ?? "QUARANTINED",
    idempotent: false,
  };
}

async function loadUserNames(ids: string[]) {
  const map = new Map<string, string>();
  if (ids.length === 0) return map;
  try {
    const supabase = await createAuthenticatedServerClient();
    const { data } = await supabase.from("users").select("id, full_name").in("id", ids);
    for (const row of (data ?? []) as Array<{ id: string; full_name: string | null }>) {
      if (row.full_name) map.set(row.id, row.full_name);
    }
  } catch {
    /* names are decorative */
  }
  return map;
}

async function loadDocumentFileNames(documentIds: string[], actorUserId?: string) {
  const map = new Map<string, string>();
  if (documentIds.length === 0) return map;
  try {
    // Enforce parent admission_applications scope visibility before returning document file names.
    const admin = createServiceRoleClient();
    const { data } = await admin
      .from("admission_application_documents")
      .select("id, original_file_name, application_id")
      .in("id", documentIds);
    const docs = (data ?? []) as Array<{
      id: string;
      original_file_name: string | null;
      application_id?: string | null;
    }>;
    let visibleAppIds: Set<string> | null = null;
    if (actorUserId) {
      const scopeCtx = await loadActorScopeContext(actorUserId, admin);
      const appIds = docs.map((row) => row.application_id).filter((id): id is string => Boolean(id));
      visibleAppIds = await visibleIdsForTable(scopeCtx, "admission_applications", appIds, {
        service: admin,
      });
    }
    for (const row of docs) {
      if (visibleAppIds && row.application_id && !visibleAppIds.has(String(row.application_id))) {
        continue;
      }
      if (row.original_file_name) map.set(row.id, row.original_file_name);
    }
  } catch {
    /* decorative */
  }
  return map;
}

function institutionJoinName(row: RecoveryRow): string | null {
  const joined = row.institutions as unknown;
  const record = (Array.isArray(joined) ? joined[0] : joined) as { name?: unknown } | null;
  return record && typeof record.name === "string" ? record.name : null;
}

/** Global Super Admin list (authenticated client; RLS allows canonical GSA select only). */
export async function listDocumentRecovery(
  query: DocumentRecoveryListQuery = {},
): Promise<DocumentRecoveryListPayload> {
  requireConfigured();
  const session = await requireCanonicalGlobalSuperAdmin();
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 100);
  const offset = Math.max(query.offset ?? 0, 0);
  const status = parseDocumentRecoveryStatusFilter(query.status);
  const sort = parseDocumentRecoverySort(query.sort);
  const institutionId =
    query.institutionId && UUID_PATTERN.test(query.institutionId) ? query.institutionId : null;
  const search = query.search?.trim() ?? "";

  const supabase = await createAuthenticatedServerClient();

  let listQuery = supabase
    .from(TABLE)
    .select("*, institutions ( id, name )", { count: "exact" });
  if (institutionId) listQuery = listQuery.eq("institution_id", institutionId);
  if (query.initiatedFrom && DATE_PATTERN.test(query.initiatedFrom)) {
    listQuery = listQuery.gte("initiated_at", `${query.initiatedFrom}T00:00:00.000Z`);
  }
  if (query.initiatedTo && DATE_PATTERN.test(query.initiatedTo)) {
    listQuery = listQuery.lte("initiated_at", `${query.initiatedTo}T23:59:59.999Z`);
  }
  if (status !== "ALL") listQuery = listQuery.eq("operation_status", status);
  if (search) {
    if (UUID_PATTERN.test(search)) {
      listQuery = listQuery.or(`id.eq.${search},original_document_id.eq.${search}`);
    } else {
      const escaped = search.replace(/[%_,()]/g, " ").trim();
      if (escaped) listQuery = listQuery.ilike("quarantine_reason", `%${escaped}%`);
    }
  }
  const { data, error, count } = await listQuery
    .order("initiated_at", { ascending: sort === "initiated_asc" })
    .range(offset, offset + limit - 1);

  if (error) {
    if (isRpcMissingError(error)) {
      return emptyDocumentRecoveryList("UNAVAILABLE", limit, offset);
    }
    logger.error("Document recovery list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }

  const rows = (data ?? []) as unknown as RecoveryRow[];
  const userIds = [
    ...new Set(
      rows.flatMap((row) => [row.initiated_by, row.restored_by]).filter(
        (value): value is string => typeof value === "string",
      ),
    ),
  ];
  const [userNames, fileNames] = await Promise.all([
    loadUserNames(userIds),
    loadDocumentFileNames(
      rows.map((row) => row.original_document_id).filter((v): v is string => typeof v === "string"),
      session.user.id,
    ),
  ]);

  const items: DocumentRecoveryListItem[] = [];
  for (const row of rows) {
    const parsed = parseDocumentRecoveryRow(row, {
      institutionName: institutionJoinName(row),
      originalFileName: fileNames.get(String(row.original_document_id)) ?? null,
      initiatedByName: userNames.get(String(row.initiated_by)) ?? null,
      restoredByName: row.restored_by ? (userNames.get(String(row.restored_by)) ?? null) : null,
    });
    if (parsed) items.push(parsed);
  }

  // Summary reflects institution/date scope but not status/search, so the strip stays stable.
  let summaryQuery = supabase.from(TABLE).select("operation_status");
  if (institutionId) summaryQuery = summaryQuery.eq("institution_id", institutionId);
  if (query.initiatedFrom && DATE_PATTERN.test(query.initiatedFrom)) {
    summaryQuery = summaryQuery.gte("initiated_at", `${query.initiatedFrom}T00:00:00.000Z`);
  }
  if (query.initiatedTo && DATE_PATTERN.test(query.initiatedTo)) {
    summaryQuery = summaryQuery.lte("initiated_at", `${query.initiatedTo}T23:59:59.999Z`);
  }
  const { data: statusRows } = await summaryQuery.limit(SUMMARY_SCAN_LIMIT);
  const summary = summarizeDocumentRecoveryStatuses(
    ((statusRows ?? []) as Array<{ operation_status: string }>).map((r) => r.operation_status),
  );

  const { data: instRows } = await supabase
    .from("institutions")
    .select("id, name")
    .order("name")
    .limit(200);
  const institutions: DocumentRecoveryFilterOption[] = (
    (instRows ?? []) as Array<{ id: string; name: string }>
  ).map((row) => ({ id: row.id, name: row.name }));

  return {
    code: "OK",
    summary,
    total: count ?? items.length,
    limit,
    offset,
    items,
    institutions,
  };
}

async function loadRecoveryRow(recoveryId: string) {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from(TABLE)
    .select("*, institutions ( id, name )")
    .eq("id", recoveryId)
    .maybeSingle();
  if (error) {
    if (isRpcMissingError(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Document recovery is not available until the database migration is applied.",
      );
    }
    logger.error("Document recovery load failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Document recovery record was not found.");
  return data as unknown as RecoveryRow;
}

async function findRestoreConflict(row: RecoveryRow, actorUserId?: string): Promise<string | null> {
  if (!row.application_id || !row.document_type_id) return null;
  const admin = createServiceRoleClient();
  if (actorUserId) {
    const scopeCtx = await loadActorScopeContext(actorUserId, admin);
    await assertRowVisibleToActor(scopeCtx, "admission_applications", String(row.application_id), {
      service: admin,
    });
  }
  const { data, error } = await admin
    .from("admission_application_documents")
    .select("id")
    .eq("institution_id", String(row.institution_id))
    .eq("application_id", String(row.application_id))
    .eq("document_type_id", String(row.document_type_id))
    .eq("is_current", true)
    .is("quarantined_at", null)
    .neq("id", String(row.original_document_id))
    .limit(1)
    .maybeSingle();
  if (error) {
    logger.error("Document restore conflict lookup failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  return (data as { id: string } | null)?.id ?? null;
}

/** Read-only restore preview for the canonical Global Super Admin. */
export async function previewDocumentRestore(recoveryId: string): Promise<DocumentRestorePreview> {
  requireConfigured();
  const session = await requireCanonicalGlobalSuperAdmin();
  assertUuid(recoveryId, "Recovery");
  const row = await loadRecoveryRow(recoveryId);
  const fileNames = await loadDocumentFileNames([String(row.original_document_id)], session.user.id);
  const userNames = await loadUserNames(
    [row.initiated_by, row.restored_by].filter((v): v is string => typeof v === "string"),
  );
  const item = parseDocumentRecoveryRow(row, {
    institutionName: institutionJoinName(row),
    originalFileName: fileNames.get(String(row.original_document_id)) ?? null,
    initiatedByName: userNames.get(String(row.initiated_by)) ?? null,
    restoredByName: row.restored_by ? (userNames.get(String(row.restored_by)) ?? null) : null,
  });
  if (!item) throw new AppError("INTERNAL_ERROR");

  const warnings: string[] = [];
  const conflictDocumentId = item.canRestore ? await findRestoreConflict(row, session.user.id) : null;
  const hasConflict = Boolean(conflictDocumentId);
  if (hasConflict) {
    warnings.push("Another current document already occupies this document type.");
  }
  if (item.operationStatus === "NEEDS_RECONCILIATION") {
    warnings.push("This operation needs reconciliation; Storage will be re-verified before restore.");
  }
  if (item.operationStatus === "RESTORED") warnings.push("This document was already restored.");
  if (item.operationStatus === "FAILED" || item.operationStatus === "COPYING") {
    warnings.push("No verified quarantine copy is available for this operation.");
  }

  return {
    item,
    canRestore: item.canRestore && !hasConflict,
    hasConflict,
    conflictDocumentId,
    originalRetained: true,
    purgeAuthorized: false,
    warnings,
    expectedOutcome: documentRestoreExpectedOutcome(hasConflict),
  };
}

/**
 * Restores a quarantined document. The quarantine copy and original Storage object are verified
 * against the recorded checksum before the finalize RPC makes the document visible again.
 */
export async function restoreDocumentRecovery(input: {
  recoveryId: string;
  confirmDocumentId: string;
  correlationId?: string;
}): Promise<DocumentRestoreResult> {
  requireConfigured();
  assertDocumentRecoveryEnabled();
  const session = await requireCanonicalGlobalSuperAdmin();
  const actorUserId = session.user.id;
  assertUuid(input.recoveryId, "Recovery");
  assertUuid(input.confirmDocumentId, "Document");
  const correlationId = input.correlationId?.trim() || randomUUID();
  if (!KEY_PATTERN.test(correlationId)) {
    throw new AppError("VALIDATION_ERROR", "Request correlation id is not valid.");
  }

  const row = await loadRecoveryRow(input.recoveryId);
  const status = rowStatus(row);
  if (String(row.original_document_id) !== input.confirmDocumentId) {
    throw new AppError("VALIDATION_ERROR", "Document confirmation does not match.");
  }
  if (status === "RESTORED") {
    return {
      recoveryId: input.recoveryId,
      documentId: input.confirmDocumentId,
      status,
      idempotent: true,
    };
  }
  if (!status || !DOCUMENT_RECOVERY_RESTORABLE_STATUSES.includes(status)) {
    throw new AppError("CONFLICT", "This document is not in a restorable state.");
  }
  const recoveryPath = typeof row.recovery_object_path === "string" ? row.recovery_object_path : "";
  const checksum =
    typeof row.content_checksum_sha256 === "string" ? row.content_checksum_sha256 : "";
  if (!recoveryPath || !checksum) {
    throw new AppError("CONFLICT", "No verified quarantine copy is recorded for this document.");
  }

  const conflictId = await findRestoreConflict(row, actorUserId);
  if (conflictId) {
    throw new AppError(
      "CONFLICT",
      "Another current document already occupies this document type. Restore is blocked.",
    );
  }

  try {
    await verifyQuarantineCopy({
      recoveryBucket: String(row.recovery_bucket ?? DOCUMENT_RECOVERY_QUARANTINE_BUCKET),
      recoveryPath,
      expectedChecksum: checksum,
    });
    await ensureOriginalObjectMatches({
      originalBucket: String(row.original_bucket ?? ""),
      originalPath: String(row.original_object_path ?? ""),
      recoveryBucket: String(row.recovery_bucket ?? DOCUMENT_RECOVERY_QUARANTINE_BUCKET),
      recoveryPath,
      expectedChecksum: checksum,
      contentType: typeof row.content_type === "string" ? row.content_type : null,
    });
  } catch (error) {
    const storageError = error instanceof DocumentQuarantineStorageError ? error : null;
    logger.error("Document restore verification failed", {
      recoveryId: input.recoveryId,
      kind: storageError?.kind ?? "UNKNOWN",
    });
    // Only integrity failures are flagged; transient download errors leave state unchanged.
    if (
      storageError &&
      (storageError.kind === "CHECKSUM_MISMATCH" || storageError.kind === "ORIGINAL_CHANGED")
    ) {
      await markRecoveryFailed(
        actorUserId,
        input.recoveryId,
        storageError.kind,
        storageFailureMessage(storageError),
        true,
      );
    }
    throw new AppError(
      "INTERNAL_ERROR",
      "The document could not be verified for restore. No changes were made to the document.",
    );
  }

  const { data, error } = await callDocumentRecoveryRpc(
    actorUserId,
    `select * from public.data_protection_finalize_document_restore($1, $2, $3)`,
    [input.recoveryId, input.confirmDocumentId, correlationId],
  );
  if (error) throwRpcError(error, "Document restore finalize");

  const finalized = unwrapRow(data);
  return {
    recoveryId: input.recoveryId,
    documentId: input.confirmDocumentId,
    status: rowStatus(finalized) ?? "RESTORED",
    idempotent: false,
  };
}
