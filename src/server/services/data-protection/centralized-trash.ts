import "server-only";

import {
  isCentralizedTrashModuleFilter,
  isRecoverableTrashEntityType,
  type CentralizedTrashItem,
  type CentralizedTrashListPayload,
  type CentralizedTrashModuleFilter,
  type TrashEntityType,
} from "@/lib/data-protection/trash-registry";
import {
  type DeletedLeadListItem,
  type LeadRestorePreview,
} from "@/lib/data-protection/lead-restore";
import { AppError } from "@/lib/errors/app-error";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import {
  listDeletedLeadsForDataProtection,
  previewAdmissionLeadRestore,
  restoreAdmissionDeletedLead,
  type DeletedLeadTrashQuery,
} from "@/server/services/data-protection/lead-restore";

export type CentralizedTrashList = CentralizedTrashListPayload & {
  items: Array<DeletedLeadListItem & CentralizedTrashItem>;
};

function mapLeadItem(row: DeletedLeadListItem): DeletedLeadListItem & CentralizedTrashItem {
  return {
    ...row,
    entityType: "ADMISSIONS_LEAD",
    module: "ADMISSIONS",
    recordId: row.leadId,
    reference: row.leadNumber,
    campusId: null,
    campusName: null,
    deletionReason: row.deletionReason,
    recoveryStatus: row.code,
  };
}

function rejectUnsupportedEntity(entityType: string): never {
  throw new AppError(
    "VALIDATION_ERROR",
    `Trash recovery is not available for entity type ${entityType}.`,
  );
}

/**
 * Centralized list entrypoint. Only allowlisted adapters are callable.
 * Unsupported modules return an empty authorized list — never fabricated rows.
 */
export async function listCentralizedTrash(query: {
  module?: string;
  search?: string;
  institutionId?: string;
  deletedBy?: string;
  deletedFrom?: string;
  deletedTo?: string;
  status?: DeletedLeadTrashQuery["status"];
  sort?: DeletedLeadTrashQuery["sort"];
  limit?: number;
  offset?: number;
}): Promise<CentralizedTrashList> {
  await requireCanonicalGlobalSuperAdmin();

  const rawModule = query.module ?? "ALL";
  const moduleFilter: CentralizedTrashModuleFilter = isCentralizedTrashModuleFilter(rawModule)
    ? rawModule
    : "ALL";

  const leadList = await listDeletedLeadsForDataProtection({
    search: query.search,
    institutionId: query.institutionId,
    deletedBy: query.deletedBy,
    deletedFrom: query.deletedFrom,
    deletedTo: query.deletedTo,
    status: query.status,
    sort: query.sort,
    limit: query.limit,
    offset: query.offset,
  });

  return {
    ...leadList,
    moduleFilter,
    items: leadList.items.map(mapLeadItem),
    supportedModules: ["ALL", "ADMISSIONS"],
    coverageNote:
      "Recoverable coverage is limited to Admissions leads. Academics, Placements, students, and fees remain unsupported or protected.",
  };
}

export async function previewCentralizedTrashRestore(input: {
  entityType: string;
  recordId: string;
}): Promise<LeadRestorePreview> {
  await requireCanonicalGlobalSuperAdmin();
  if (!isRecoverableTrashEntityType(input.entityType)) {
    rejectUnsupportedEntity(input.entityType);
  }
  const entityType: TrashEntityType = input.entityType;
  if (entityType === "ADMISSIONS_LEAD") {
    return previewAdmissionLeadRestore(input.recordId);
  }
  rejectUnsupportedEntity(entityType);
}

export async function restoreCentralizedTrashRecord(input: {
  entityType: string;
  recordId: string;
  confirmReference: string;
  requestId: string;
}): Promise<LeadRestorePreview> {
  await requireCanonicalGlobalSuperAdmin();
  if (!isRecoverableTrashEntityType(input.entityType)) {
    rejectUnsupportedEntity(input.entityType);
  }
  const entityType: TrashEntityType = input.entityType;
  if (entityType === "ADMISSIONS_LEAD") {
    return restoreAdmissionDeletedLead({
      leadId: input.recordId,
      confirmLeadNumber: input.confirmReference,
      requestId: input.requestId,
    });
  }
  rejectUnsupportedEntity(entityType);
}
