import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import {
  parseDeletedLeadTrashList,
  parseLeadRestorePreview,
  type DeletedLeadListItem,
  type DeletedLeadTrashList,
  type LeadRestoreCode,
  type LeadRestorePreview,
} from "@/lib/data-protection/lead-restore";
import { resolveStoredDataClass } from "@/lib/identity/data-class";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireCanonicalGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  createServiceRoleClient,
  isServiceRoleConfigured,
} from "@/server/db/service-role-client";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,80}$/;

export type DeletedLeadTrashQuery = {
  search?: string;
  institutionId?: string;
  deletedBy?: string;
  deletedFrom?: string;
  deletedTo?: string;
  status?: "ALL" | "ELIGIBLE" | "ALREADY_RESTORED" | "CONFLICT";
  sort?: "deleted_desc" | "deleted_asc" | "reference";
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

const TRASH_ID_CHUNK = 200;

type TrashArchiveRow = {
  lead_id: string;
  lead_number: string;
  display_name: string;
  source: string | null;
  deleted_at: string;
  deleted_by: string | null;
  deleted_by_name: string | null;
  institution_id: string;
  deletion_reason: string | null;
};

type TrashLeadRow = {
  id: string;
  institution_id: string;
  scope_id: string | null;
  deleted_at: string | null;
  status: string | null;
  converted_application_id: string | null;
  converted_applicant_id: string | null;
  mobile_canonical: string | null;
  email_normalized: string | null;
  external_provider: string | null;
  external_lead_id: string | null;
  source: string | null;
};

function chunkIds(ids: string[], size = TRASH_ID_CHUNK) {
  const chunks: string[][] = [];
  for (let index = 0; index < ids.length; index += size) {
    chunks.push(ids.slice(index, index + size));
  }
  return chunks;
}

async function loadGsaTrashScope(session: Awaited<ReturnType<typeof requireCanonicalGlobalSuperAdmin>>) {
  const privileged = createServiceRoleClient();
  const actorClass = resolveStoredDataClass(session.dataClass);
  if (actorClass === "TEST") {
    const { data: memberships, error: membershipError } = await privileged
      .from("data_scope_memberships")
      .select("scope_id")
      .eq("user_id", session.user.id);
    if (membershipError) throw new AppError("INTERNAL_ERROR");
    const membershipIds = [...new Set((memberships ?? []).map((row) => String(row.scope_id)))];
    if (membershipIds.length === 0) {
      return { privileged, scopeIds: [] as string[], includeUnscoped: false };
    }
    const { data: scopes, error: scopeError } = await privileged
      .from("data_scopes")
      .select("id")
      .eq("kind", "TEST")
      .eq("institution_id", session.user.institution_id)
      .in("id", membershipIds);
    if (scopeError) throw new AppError("INTERNAL_ERROR");
    return {
      privileged,
      scopeIds: (scopes ?? []).map((row) => String(row.id)),
      includeUnscoped: false,
    };
  }

  const { data: scopes, error: scopeError } = await privileged
    .from("data_scopes")
    .select("id")
    .eq("kind", "REAL");
  if (scopeError) throw new AppError("INTERNAL_ERROR");
  return {
    privileged,
    scopeIds: (scopes ?? []).map((row) => String(row.id)),
    includeUnscoped: true,
  };
}

function leadVisibleToGsaTrash(
  lead: TrashLeadRow,
  scopeIds: Set<string>,
  includeUnscoped: boolean,
) {
  if (!lead.scope_id) return includeUnscoped;
  return scopeIds.has(lead.scope_id);
}

async function loadTrashLeads(
  privileged: ReturnType<typeof createServiceRoleClient>,
  leadIds: string[],
) {
  const leads = new Map<string, TrashLeadRow>();
  for (const chunk of chunkIds(leadIds)) {
    const { data, error } = await privileged
      .from("admission_leads")
      .select(
        "id, institution_id, scope_id, deleted_at, status, converted_application_id, converted_applicant_id, mobile_canonical, email_normalized, external_provider, external_lead_id, source",
      )
      .in("id", chunk);
    if (error) throw new AppError("INTERNAL_ERROR");
    for (const row of (data ?? []) as TrashLeadRow[]) {
      leads.set(row.id, row);
    }
  }
  return leads;
}

async function leadHasDuplicateConflict(
  privileged: ReturnType<typeof createServiceRoleClient>,
  lead: TrashLeadRow,
) {
  const mobile = lead.mobile_canonical?.trim() || "";
  const email = lead.email_normalized?.trim() || "";
  const provider = lead.external_provider?.trim() || "";
  const externalId = lead.external_lead_id?.trim() || "";
  if (!mobile && !email && !(provider && externalId)) return false;

  if (mobile) {
    const { count, error } = await privileged
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", lead.institution_id)
      .neq("id", lead.id)
      .is("deleted_at", null)
      .eq("mobile_canonical", mobile);
    if (error) throw new AppError("INTERNAL_ERROR");
    if ((count ?? 0) > 0) return true;
  }
  if (email) {
    const { count, error } = await privileged
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", lead.institution_id)
      .neq("id", lead.id)
      .is("deleted_at", null)
      .eq("email_normalized", email);
    if (error) throw new AppError("INTERNAL_ERROR");
    if ((count ?? 0) > 0) return true;
  }
  if (provider && externalId) {
    const { count, error } = await privileged
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", lead.institution_id)
      .neq("id", lead.id)
      .is("deleted_at", null)
      .eq("external_provider", provider)
      .eq("external_lead_id", externalId);
    if (error) throw new AppError("INTERNAL_ERROR");
    if ((count ?? 0) > 0) return true;
  }
  return false;
}

async function restoreCodeForTrashRow(
  privileged: ReturnType<typeof createServiceRoleClient>,
  archive: TrashArchiveRow,
  lead: TrashLeadRow | undefined,
  statusBefore: string | null,
): Promise<LeadRestoreCode> {
  if (!lead) return "NOT_FOUND";
  if (!lead.deleted_at) return "ALREADY_RESTORED";
  if (
    lead.status === "CONVERTED" ||
    lead.converted_application_id ||
    lead.converted_applicant_id ||
    statusBefore === "CONVERTED"
  ) {
    return "DEPENDENCY_CONFLICT";
  }
  if (await leadHasDuplicateConflict(privileged, lead)) return "DUPLICATE_CONFLICT";
  return "ELIGIBLE";
}

async function listDeletedLeadsFromScopedArchive(
  query: DeletedLeadTrashQuery,
): Promise<DeletedLeadTrashList> {
  const session = await requireCanonicalGlobalSuperAdmin();
  const { privileged, scopeIds, includeUnscoped } = await loadGsaTrashScope(session);
  const scopeSet = new Set(scopeIds);
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const institutionId =
    query.institutionId && UUID_PATTERN.test(query.institutionId) ? query.institutionId : null;
  const deletedBy = query.deletedBy && UUID_PATTERN.test(query.deletedBy) ? query.deletedBy : null;
  const deletedFrom =
    query.deletedFrom && datePattern.test(query.deletedFrom) ? query.deletedFrom : null;
  const deletedTo = query.deletedTo && datePattern.test(query.deletedTo) ? query.deletedTo : null;
  const search = query.search?.trim() || "";
  const status = query.status ?? "ALL";
  const sort = query.sort ?? "deleted_desc";
  const limit = Math.min(Math.max(query.limit ?? 25, 1), 50);
  const offset = Math.max(query.offset ?? 0, 0);

  const archives: Array<TrashArchiveRow & { status_before?: string | null }> = [];
  const archiveSelect =
    "lead_id, lead_number, display_name, source, deleted_at, deleted_by, deleted_by_name, institution_id, deletion_reason, status_before";
  const deletedToExclusive = deletedTo
    ? (() => {
        const next = new Date(`${deletedTo}T00:00:00.000Z`);
        next.setUTCDate(next.getUTCDate() + 1);
        return next.toISOString();
      })()
    : null;

  if (!includeUnscoped) {
    const scopedLeadIds: string[] = [];
    for (const scopeChunk of chunkIds(scopeIds)) {
      if (scopeChunk.length === 0) continue;
      for (let from = 0; ; from += 1000) {
        const { data, error } = await privileged
          .from("admission_leads")
          .select("id")
          .in("scope_id", scopeChunk)
          .range(from, from + 999);
        if (error) throw new AppError("INTERNAL_ERROR");
        const page = data ?? [];
        for (const row of page) scopedLeadIds.push(String(row.id));
        if (page.length < 1000) break;
      }
    }
    for (const leadChunk of chunkIds(scopedLeadIds)) {
      if (leadChunk.length === 0) continue;
      let archiveQuery = privileged
        .from("admission_deleted_leads")
        .select(archiveSelect)
        .in("lead_id", leadChunk);
      if (institutionId) archiveQuery = archiveQuery.eq("institution_id", institutionId);
      if (deletedBy) archiveQuery = archiveQuery.eq("deleted_by", deletedBy);
      if (deletedFrom) archiveQuery = archiveQuery.gte("deleted_at", `${deletedFrom}T00:00:00.000Z`);
      if (deletedToExclusive) archiveQuery = archiveQuery.lt("deleted_at", deletedToExclusive);
      const { data: archiveRows, error: archiveError } = await archiveQuery;
      if (archiveError) {
        logger.error("Deleted lead trash archive read failed", { code: archiveError.code ?? "UNKNOWN" });
        throw new AppError("INTERNAL_ERROR");
      }
      archives.push(...((archiveRows ?? []) as Array<TrashArchiveRow & { status_before?: string | null }>));
    }
  } else {
    const archivePageSize = 1000;
    for (let from = 0; ; from += archivePageSize) {
      let archiveQuery = privileged
        .from("admission_deleted_leads")
        .select(archiveSelect)
        .order("deleted_at", { ascending: false })
        .range(from, from + archivePageSize - 1);
      if (institutionId) archiveQuery = archiveQuery.eq("institution_id", institutionId);
      if (deletedBy) archiveQuery = archiveQuery.eq("deleted_by", deletedBy);
      if (deletedFrom) archiveQuery = archiveQuery.gte("deleted_at", `${deletedFrom}T00:00:00.000Z`);
      if (deletedToExclusive) archiveQuery = archiveQuery.lt("deleted_at", deletedToExclusive);
      const { data: archiveRows, error: archiveError } = await archiveQuery;
      if (archiveError) {
        logger.error("Deleted lead trash archive read failed", { code: archiveError.code ?? "UNKNOWN" });
        throw new AppError("INTERNAL_ERROR");
      }
      const page = (archiveRows ?? []) as Array<TrashArchiveRow & { status_before?: string | null }>;
      archives.push(...page);
      if (page.length < archivePageSize) break;
    }
  }
  const leads = await loadTrashLeads(
    privileged,
    archives.map((row) => row.lead_id),
  );
  const institutionIds = [...new Set(archives.map((row) => row.institution_id))];
  const institutionNames = new Map<string, string>();
  for (const chunk of chunkIds(institutionIds)) {
    if (chunk.length === 0) continue;
    const { data, error } = await privileged.from("institutions").select("id, name").in("id", chunk);
    if (error) throw new AppError("INTERNAL_ERROR");
    for (const row of data ?? []) {
      institutionNames.set(String(row.id), String(row.name ?? "Institution"));
    }
  }
  if (search) {
    const lowered = search.toLowerCase();
    for (let index = archives.length - 1; index >= 0; index -= 1) {
      const row = archives[index]!;
      const institutionName = institutionNames.get(row.institution_id) ?? "";
      const haystack = `${row.lead_number} ${row.display_name} ${institutionName}`.toLowerCase();
      if (!haystack.includes(lowered)) archives.splice(index, 1);
    }
  }

  const visible = archives.filter((row) => {
    const lead = leads.get(row.lead_id);
    if (!lead) return includeUnscoped;
    return leadVisibleToGsaTrash(lead, scopeSet, includeUnscoped);
  });

  const classifyAll = visible.length <= 100;
  const classified: Array<DeletedLeadListItem & { restoreCode: LeadRestoreCode }> = [];
  for (const row of visible) {
    const lead = leads.get(row.lead_id);
    const restoreCode = classifyAll
      ? await restoreCodeForTrashRow(privileged, row, lead, row.status_before ?? null)
      : !lead
        ? "NOT_FOUND"
        : !lead.deleted_at
          ? "ALREADY_RESTORED"
          : lead.status === "CONVERTED" ||
              lead.converted_application_id ||
              lead.converted_applicant_id ||
              row.status_before === "CONVERTED"
            ? "DEPENDENCY_CONFLICT"
            : "ELIGIBLE";
    classified.push({
      leadId: row.lead_id,
      leadNumber: row.lead_number,
      displayName: row.display_name,
      source: lead?.source ?? row.source,
      deletedAt: row.deleted_at,
      deletedBy: row.deleted_by,
      deletedByName: row.deleted_by_name,
      deletionReason:
        typeof row.deletion_reason === "string" && row.deletion_reason.trim()
          ? row.deletion_reason.trim()
          : null,
      institutionId: row.institution_id,
      institutionName: institutionNames.get(row.institution_id) ?? "Institution",
      code: restoreCode,
      campusSupported: false,
      restoreCode,
    });
  }

  const recentlyCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const summary = {
    totalDeleted: classified.filter((row) => row.restoreCode !== "ALREADY_RESTORED").length,
    eligible: classified.filter((row) => row.restoreCode === "ELIGIBLE").length,
    recentlyDeleted: classified.filter(
      (row) =>
        row.restoreCode !== "ALREADY_RESTORED" && Date.parse(row.deletedAt) >= recentlyCutoff,
    ).length,
    restored: classified.filter((row) => row.restoreCode === "ALREADY_RESTORED").length,
    conflicts: classified.filter((row) =>
      ["DEPENDENCY_CONFLICT", "DUPLICATE_CONFLICT", "NOT_FOUND"].includes(row.restoreCode),
    ).length,
  };

  const statusFiltered = classified.filter((row) => {
    if (status === "ELIGIBLE") return row.restoreCode === "ELIGIBLE";
    if (status === "ALREADY_RESTORED") return row.restoreCode === "ALREADY_RESTORED";
    if (status === "CONFLICT") {
      return ["DEPENDENCY_CONFLICT", "DUPLICATE_CONFLICT", "NOT_FOUND"].includes(row.restoreCode);
    }
    return row.restoreCode !== "ALREADY_RESTORED";
  });

  statusFiltered.sort((left, right) => {
    if (sort === "reference") return left.leadNumber.localeCompare(right.leadNumber);
    const delta = Date.parse(left.deletedAt) - Date.parse(right.deletedAt);
    return sort === "deleted_asc" ? delta : -delta;
  });

  const institutions = [...new Map(
    visible.map((row) => [
      row.institution_id,
      { id: row.institution_id, name: institutionNames.get(row.institution_id) ?? "Institution" },
    ]),
  ).values()].sort((left, right) => left.name.localeCompare(right.name));

  const actorIds = [...new Set(visible.map((row) => row.deleted_by).filter((id): id is string => Boolean(id)))];
  const actorClass = new Map<string, string>();
  for (const chunk of chunkIds(actorIds)) {
    if (chunk.length === 0) continue;
    const { data, error } = await privileged.from("users").select("id, data_class").in("id", chunk);
    if (error) throw new AppError("INTERNAL_ERROR");
    for (const row of data ?? []) {
      actorClass.set(String(row.id), resolveStoredDataClass(row.data_class as string | null));
    }
  }
  const actorIsTest = resolveStoredDataClass(session.dataClass) === "TEST";
  const deletedByOptions = [...new Map(
    visible.flatMap((row) => {
      if (!row.deleted_by) return [];
      const klass = actorClass.get(row.deleted_by) ?? "UNKNOWN";
      if (actorIsTest ? klass !== "TEST" : klass === "TEST") return [];
      return [[row.deleted_by, { id: row.deleted_by, name: row.deleted_by_name?.trim() || "Unknown" }] as const];
    }),
  ).values()].sort((left, right) => left.name.localeCompare(right.name));

  return {
    code: "OK",
    summary,
    total: statusFiltered.length,
    limit,
    offset,
    items: await Promise.all(
      statusFiltered.slice(offset, offset + limit).map(async ({ restoreCode: _restoreCode, ...item }) => {
        if (classifyAll) return item;
        const archive = visible.find((row) => row.lead_id === item.leadId);
        const lead = leads.get(item.leadId);
        const code = archive
          ? await restoreCodeForTrashRow(privileged, archive, lead, archive.status_before ?? null)
          : item.code;
        return { ...item, code };
      }),
    ),
    institutions,
    deletedBy: deletedByOptions,
    campusSupported: false,
  };
}

export async function listDeletedLeadsForDataProtection(
  query: DeletedLeadTrashQuery,
): Promise<DeletedLeadTrashList> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  if (isServiceRoleConfigured()) {
    return listDeletedLeadsFromScopedArchive(query);
  }

  const supabase = await createAuthenticatedServerClient();
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const institutionId =
    query.institutionId && UUID_PATTERN.test(query.institutionId) ? query.institutionId : null;
  const deletedBy = query.deletedBy && UUID_PATTERN.test(query.deletedBy) ? query.deletedBy : null;
  const { data, error } = await supabase.rpc("list_data_protection_deleted_leads", {
    p_search: query.search?.trim() || null,
    p_institution_id: institutionId,
    p_deleted_by: deletedBy,
    p_deleted_from: query.deletedFrom && datePattern.test(query.deletedFrom) ? query.deletedFrom : null,
    p_deleted_to: query.deletedTo && datePattern.test(query.deletedTo) ? query.deletedTo : null,
    p_status: query.status ?? "ALL",
    p_sort: query.sort ?? "deleted_desc",
    p_limit: query.limit ?? 25,
    p_offset: query.offset ?? 0,
  });
  if (error) {
    logger.error("Deleted lead trash list failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseDeletedLeadTrashList(data);
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  const leadIds = parsed.items.map((item) => item.leadId);
  if (leadIds.length === 0) return parsed;

  const { data: reasonRows, error: reasonError } = await supabase
    .from("admission_deleted_leads")
    .select("lead_id, deletion_reason")
    .in("lead_id", leadIds);
  // deletion_reason lands with 20261016120000; keep trash usable before deploy.
  if (reasonError) return parsed;
  const reasonByLead = new Map<string, string | null>();
  for (const row of reasonRows ?? []) {
    const reason = row.deletion_reason;
    reasonByLead.set(
      String(row.lead_id),
      typeof reason === "string" && reason.trim() ? reason.trim() : null,
    );
  }
  return {
    ...parsed,
    items: parsed.items.map((item) => ({
      ...item,
      deletionReason: item.deletionReason ?? reasonByLead.get(item.leadId) ?? null,
    })),
  };
}

async function loadLeadDeletionReason(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  leadId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from("admission_deleted_leads")
    .select("deletion_reason, snapshot")
    .eq("lead_id", leadId)
    .maybeSingle();
  if (error || !data) return null;
  if (typeof data.deletion_reason === "string" && data.deletion_reason.trim()) {
    return data.deletion_reason.trim();
  }
  const snapshot = data.snapshot as { deletion_reason?: unknown } | null;
  const fromSnapshot = snapshot?.deletion_reason;
  return typeof fromSnapshot === "string" && fromSnapshot.trim() ? fromSnapshot.trim() : null;
}

export async function previewAdmissionLeadRestore(leadId: string): Promise<LeadRestorePreview> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  assertUuid(leadId, "Lead");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("preview_admission_lead_restore", {
    p_lead_id: leadId,
  });
  if (error) {
    logger.error("Lead restore preview failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseLeadRestorePreview(data);
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (parsed.deletionReason) return parsed;
  const deletionReason = await loadLeadDeletionReason(supabase, leadId);
  return deletionReason ? { ...parsed, deletionReason } : parsed;
}

export async function restoreAdmissionDeletedLead(input: {
  leadId: string;
  confirmLeadNumber: string;
  requestId: string;
}): Promise<LeadRestorePreview> {
  requireConfigured();
  await requireCanonicalGlobalSuperAdmin();
  assertUuid(input.leadId, "Lead");
  const confirmation = input.confirmLeadNumber.trim();
  if (!confirmation) {
    throw new AppError("VALIDATION_ERROR", "Type the lead reference to confirm restore.");
  }
  if (!REQUEST_ID_PATTERN.test(input.requestId)) {
    throw new AppError("VALIDATION_ERROR", "Restore request is not valid.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("restore_admission_deleted_lead", {
    p_lead_id: input.leadId,
    p_confirm_lead_number: confirmation,
    p_request_id: input.requestId,
  });
  if (error) {
    logger.error("Lead restore failed", { code: error.code ?? "UNKNOWN" });
    throw new AppError("INTERNAL_ERROR");
  }
  const parsed = parseLeadRestorePreview(data);
  if (parsed.code === "NOT_AUTHORIZED") {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  return parsed;
}
