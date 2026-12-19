import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  ADMISSION_LEAD_ARCHIVE_REASON_LABELS,
  admissionLeadAssignSchema,
  admissionLeadBulkDeleteSchema,
  admissionLeadConvertSchema,
  admissionLeadDuplicateSearchSchema,
  admissionLeadFollowupInputSchema,
  admissionLeadInputSchema,
  admissionLeadStatusSchema,
  admissionLeadUpdateSchema,
  admissionsLeadsListQuerySchema,
  admissionsListOffset,
  zodFieldErrors,
  type AdmissionLeadArchiveReason,
} from "@/lib/validation/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import {
  requireAdmissionsLeadsWriter,
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { requireGlobalSuperAdmin } from "@/server/authz/require-user";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveInstitutionId } from "@/server/services/academic-masters/hierarchy";
import { recordCrmEvent } from "@/server/services/admissions/crm-events";
import { assertAssigneeEligible } from "@/server/services/admissions/lead-assignment";
import {
  assertCanAccessAssignedLead,
  canAccessAssignedLead,
  isCounsellorLeadScoped,
  resolveCounsellorListOwnerFilter,
} from "@/server/services/admissions/lead-access";
import {
  ACTIVE_WORKLOAD_STATUSES,
  ADMISSION_LEAD_TRANSITIONS,
  admissionLeadAuditSnapshot,
  isAdmissionLeadConvertibleStatus,
  type AdmissionApplicant,
  type AdmissionDeletedLead,
  type AdmissionLead,
  type AdmissionLeadFollowup,
  type AdmissionLeadFollowupRecord,
  type AdmissionLeadListItem,
  type AdmissionLeadStatus,
  type CreateAdmissionLeadResult,
} from "@/types/admissions";
import type { RoleCode } from "@/types/roles";

export type LeadChannelOpenKind = "PHONE" | "EMAIL" | "WHATSAPP";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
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
  const offering = one(
    row.admission_program_offerings as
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
    admission_program_offerings: _o,
    ...rest
  } = row;
  return {
    ...(rest as AdmissionLead),
    programme_code: programme?.code ?? offeringProgramme?.code ?? null,
    programme_name: programme?.name ?? offeringProgramme?.name ?? null,
    offering_label: offeringProgramme
      ? `${offeringProgramme.code} — ${offeringProgramme.name}`
      : null,
    assigned_to_name: assignee?.full_name ?? null,
    assigned_to_email: assignee?.email ?? null,
  };
}

const LEAD_LIST_SELECT = `
  id, institution_id, lead_number, first_name, middle_name, last_name, email, mobile,
  alternate_mobile, programme_id, admission_program_offering_id, source, primary_source_id, status,
  assigned_to_user_id, enquiry_summary, next_follow_up_at, converted_applicant_id,
  converted_application_id, converted_at, external_provider, external_lead_id,
  external_form_or_campaign, intake_received_at, created_at, updated_at, created_by, updated_by,
  programmes ( code, name ),
  users!admission_leads_assigned_to_user_id_fkey ( full_name, email ),
  admission_program_offerings ( id, programmes ( code, name ) )
`;

const LEAD_CLOSING_SELECT =
  "closing_source_id, closing_source_set_by, closing_source_set_at, closing_source_note";

export async function listAssignableLeadStaff() {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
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
  if (ids.length > 0) {
    // Prefer single-pass grouped server-side count RPC (avoids fetching 1,000+ raw rows).
    const rpcCounts = await supabase.rpc("admissions_staff_active_lead_counts", {
      p_user_ids: ids,
    });
    if (!rpcCounts.error && rpcCounts.data && typeof rpcCounts.data === "object") {
      const countMap = rpcCounts.data as Record<string, number | string>;
      for (const row of unique) {
        row.assigned_lead_count = Number(countMap[row.id] ?? 0);
      }
    } else {
      const { data: leadRows, error: leadError } = await supabase
        .from("admission_leads")
        .select("assigned_to_user_id")
        .eq("institution_id", institutionId)
        .in("assigned_to_user_id", ids)
        .is("deleted_at", null)
        .in("status", [...ACTIVE_WORKLOAD_STATUSES]);
      if (!leadError) {
        const counts = new Map<string, number>();
        for (const row of leadRows ?? []) {
          const owner = row.assigned_to_user_id as string | null;
          if (!owner) continue;
          counts.set(owner, (counts.get(owner) ?? 0) + 1);
        }
        for (const row of unique) {
          row.assigned_lead_count = counts.get(row.id) ?? 0;
        }
      }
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
}

function assertNotVendorCrmReader(role: string | null | undefined) {
  // Vendors must not browse the Lead CRM / probe existing lead details.
  if (role === "VENDOR_USER") {
    throw new AppError("FORBIDDEN", "Vendor users cannot access the Lead CRM.");
  }
}

type LeadListDrillDown = {
  leadIds: string[];
  suppressSource?: boolean;
  suppressStatus?: boolean;
  suppressProgramme?: boolean;
  suppressCreated?: boolean;
};

type ParsedLeadListQuery = ReturnType<typeof admissionsLeadsListQuerySchema.parse>;

type ResolvedLeadFilterContext = {
  ctx: AdmissionsAccessContext;
  institutionId: string;
  query: ParsedLeadListQuery;
  drillDown?: LeadListDrillDown | null;
  closingSourceId: string | null;
  closingSourceUnmatched: boolean;
  createdRange: { from: string | null; to: string | null };
  activityRange: { from: string | null; to: string | null };
  followUpRange: { from: string | null; to: string | null };
  todayStart: string;
  todayEnd: string;
};

const OPEN_LEAD_STATUSES = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"] as const;

async function resolveLeadFilterContext(
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  ctx: AdmissionsAccessContext,
  query: ParsedLeadListQuery,
  drillDown?: LeadListDrillDown | null,
): Promise<ResolvedLeadFilterContext> {
  const institutionId = ctx.session.user.institution_id;
  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const timeZone = await getInstitutionTimezone(institutionId);

  let closingSourceId: string | null = null;
  let closingSourceUnmatched = false;
  if (query.closingSource && query.closingSource !== "ALL") {
    const { data: closingSourceRow } = await supabase
      .from("admission_lead_sources")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("code", query.closingSource)
      .maybeSingle();
    if (closingSourceRow?.id) {
      closingSourceId = closingSourceRow.id as string;
    } else {
      closingSourceUnmatched = true;
    }
  }

  const now = new Date();
  const { resolveDateRangePreset } = await import("@/lib/admissions/date-range-presets");
  const createdRange = drillDown?.suppressCreated
    ? { from: null, to: null }
    : resolveDateRangePreset(
        query.createdPreset,
        query.createdFrom,
        query.createdTo,
        now,
        timeZone,
      );
  const activityRange = resolveDateRangePreset(
    query.activityPreset,
    query.activityFrom,
    query.activityTo,
    now,
    timeZone,
  );
  const followUpRange = resolveDateRangePreset(
    query.followUpPreset,
    query.followUpFrom,
    query.followUpTo,
    now,
    timeZone,
  );

  const { resolveInstitutionDateRange } = await import(
    "@/lib/admissions/institution-date-range"
  );
  const todayRange = resolveInstitutionDateRange({ preset: "TODAY", timeZone, now });

  return {
    ctx,
    institutionId,
    query,
    drillDown,
    closingSourceId,
    closingSourceUnmatched,
    createdRange,
    activityRange,
    followUpRange,
    todayStart: todayRange.fromIso!,
    todayEnd: todayRange.toIso!,
  };
}

/**
 * Shared filter builder for both `listLeads` (count + page ids) and `countLeadQueues`.
 * Guarantees that summary card counts, filtered totals, total pages, and paginated rows
 * evaluate the exact same visibility rules and active filters.
 */
function applyLeadFilters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  baseQuery: any,
  fctx: ResolvedLeadFilterContext,
  options: { queueOverride?: ParsedLeadListQuery["queue"] | null; ignoreOwnerFilter?: boolean } = {},
) {
  let q = baseQuery.eq("institution_id", fctx.institutionId).is("deleted_at", null);
  const { ctx, query, drillDown } = fctx;
  const activeQueue = options.queueOverride !== undefined ? (options.queueOverride ?? "ALL") : query.queue;

  if (drillDown && drillDown.leadIds.length > 0) {
    const ids = [...new Set(drillDown.leadIds)];
    q = q.in("id", ids);
  }

  const ownerScope = resolveCounsellorListOwnerFilter(
    ctx,
    query.assignedToUserId?.split(",")[0] ?? null,
  );
  if (isCounsellorLeadScoped(ctx)) {
    // Counsellors may only list leads currently assigned to them.
    q = q.eq("assigned_to_user_id", ctx.session.user.id);
  } else if (activeQueue === "MY" || (!options.ignoreOwnerFilter && query.mine)) {
    q = q.eq("assigned_to_user_id", ctx.session.user.id);
  } else if (activeQueue === "UNASSIGNED") {
    q = q.is("assigned_to_user_id", null);
  } else if (activeQueue === "ASSIGNED") {
    q = q.not("assigned_to_user_id", "is", null);
  } else if (!options.ignoreOwnerFilter) {
    if (query.assignedToUserIds?.length > 1) {
      q = q.in("assigned_to_user_id", query.assignedToUserIds);
    } else if (ownerScope.forcedOwnerId) {
      q = q.eq("assigned_to_user_id", ownerScope.forcedOwnerId);
    } else if (query.assignedToUserId) {
      q = q.eq("assigned_to_user_id", query.assignedToUserId.split(",")[0]);
    }
  }

  if (activeQueue === "QUALIFIED") {
    q = q.eq("status", "QUALIFIED");
  } else if (activeQueue === "CONVERTED") {
    q = q.eq("status", "CONVERTED");
  } else if (activeQueue === "UNASSIGNED") {
    q = q.in("status", [...OPEN_LEAD_STATUSES]);
  } else if (!drillDown?.suppressStatus) {
    const statusValues =
      query.statusValues?.length > 0
        ? query.statusValues
        : query.status !== "ALL"
          ? query.status.split(",").map((value) => value.trim()).filter(Boolean)
          : [];
    if (statusValues.length === 1) {
      q = q.eq("status", statusValues[0]);
    } else if (statusValues.length > 1) {
      q = q.in("status", statusValues);
    }
  }

  if (!drillDown?.suppressSource) {
    const sourceValues =
      query.sourceValues?.length > 0
        ? query.sourceValues
        : query.source !== "ALL"
          ? query.source.split(",").map((value) => value.trim()).filter(Boolean)
          : [];
    if (sourceValues.length === 1) {
      q = q.eq("source", sourceValues[0]);
    } else if (sourceValues.length > 1) {
      q = q.in("source", sourceValues);
    }
  }

  if (fctx.closingSourceId) {
    q = q.eq("closing_source_id", fctx.closingSourceId);
  }

  if (!drillDown?.suppressProgramme) {
    const programmeIds =
      query.programmeIds?.length > 0
        ? query.programmeIds
        : query.programmeId
          ? query.programmeId.split(",").map((value) => value.trim()).filter(Boolean)
          : [];
    if (programmeIds.length === 1) {
      q = q.eq("programme_id", programmeIds[0]);
    } else if (programmeIds.length > 1) {
      q = q.in("programme_id", programmeIds);
    }
  }

  if (query.journey === "NOT_APPLIED") {
    q = q.is("converted_application_id", null);
  } else if (query.journey === "HAS_APPLICATION") {
    q = q.not("converted_application_id", "is", null);
  }

  if (query.campaign) {
    const campaignTerm = sanitizeSearchTerm(query.campaign);
    q = q.ilike("external_form_or_campaign", `%${campaignTerm}%`);
  }

  if (fctx.createdRange.from) q = q.gte("created_at", fctx.createdRange.from);
  if (fctx.createdRange.to) q = q.lte("created_at", fctx.createdRange.to);

  if (fctx.activityRange.from) q = q.gte("updated_at", fctx.activityRange.from);
  if (fctx.activityRange.to) q = q.lte("updated_at", fctx.activityRange.to);

  if (fctx.followUpRange.from || fctx.followUpRange.to) {
    q = q.not("next_follow_up_at", "is", null);
    if (fctx.followUpRange.from) q = q.gte("next_follow_up_at", fctx.followUpRange.from);
    if (fctx.followUpRange.to) q = q.lte("next_follow_up_at", fctx.followUpRange.to);
  }

  if (activeQueue === "OVERDUE" || query.followUpDue === "OVERDUE") {
    q = q
      .in("status", [...OPEN_LEAD_STATUSES])
      .not("next_follow_up_at", "is", null)
      .lt("next_follow_up_at", fctx.todayStart);
  } else if (activeQueue === "NEEDS_FOLLOW_UP" || query.followUpDue === "TODAY") {
    q = q
      .in("status", [...OPEN_LEAD_STATUSES])
      .not("next_follow_up_at", "is", null)
      .gte("next_follow_up_at", fctx.todayStart)
      .lte("next_follow_up_at", fctx.todayEnd);
  } else if (query.followUpDue === "UPCOMING") {
    q = q
      .in("status", [...OPEN_LEAD_STATUSES])
      .not("next_follow_up_at", "is", null)
      .gt("next_follow_up_at", fctx.todayEnd);
  }

  if (query.search) {
    const term = sanitizeSearchTerm(query.search);
    const filters = postgrestIlikeOr(
      ["lead_number", "first_name", "middle_name", "last_name", "email", "mobile"],
      term,
    );
    if (filters) q = q.or(filters);
  }

  return q;
}

function throwLeadListQueryError(error: { code?: string; message?: string }) {
  const code = error.code ?? "UNKNOWN";
  const detail = error.message ?? "";
  logger.error("Admissions lead list failed", { code });
  if (code === "57014" || /timeout|canceling statement/i.test(detail)) {
    throw new AppError(
      "INTERNAL_ERROR",
      "Leads are taking too long to load under current load. Please retry.",
    );
  }
  throw new AppError("INTERNAL_ERROR");
}

export async function listLeads(
  input: unknown,
  drillDown?: LeadListDrillDown | null,
): Promise<{
  rows: AdmissionLeadListItem[];
  total: number;
  page: number;
  pageSize: number;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertNotVendorCrmReader(ctx.admissionsRole);
  const query = parseOrThrow(admissionsLeadsListQuerySchema, input);
  if (isCounsellorLeadScoped(ctx) && query.queue === "UNASSIGNED") {
    return { rows: [], total: 0, page: 1, pageSize: query.pageSize };
  }
  if (drillDown && drillDown.leadIds.length === 0) {
    return { rows: [], total: 0, page: 1, pageSize: query.pageSize };
  }
  const supabase = await createAuthenticatedServerClient();
  const fctx = await resolveLeadFilterContext(supabase, ctx, query, drillDown);
  if (fctx.closingSourceUnmatched) {
    return { rows: [], total: 0, page: 1, pageSize: query.pageSize };
  }

  // Exact id-only head count first so we clamp out-of-range pages cleanly
  // (preventing PGRST103 / empty-page failures when total shrinks or filters change)
  // and skip the joined page select entirely when total is 0.
  const countQuery = applyLeadFilters(
    supabase.from("admission_leads").select("id", { count: "exact", head: true }),
    fctx,
  );
  const { count, error: countError } = await countQuery;
  if (countError) {
    throwLeadListQueryError(countError);
  }
  const total = count ?? 0;
  if (total === 0) {
    return { rows: [], total: 0, page: 1, pageSize: query.pageSize };
  }

  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  let effectivePage = Math.min(query.page, totalPages);
  let from = admissionsListOffset({ page: effectivePage, pageSize: query.pageSize });

  // Two-phase indexed page fetch:
  // 1) Fetch only the current page's lead IDs with a deterministic tie-breaker
  //    (created_at DESC, id DESC) so deep offsets never join 3 tables across skipped rows.
  // 2) Hydrate only those pageSize rows via primary-key IN lookup and preserve order.
  const fetchPageIds = async (offsetFrom: number) =>
    applyLeadFilters(supabase.from("admission_leads").select("id"), fctx)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offsetFrom, offsetFrom + query.pageSize - 1);

  let { data: idRows, error: idError } = await fetchPageIds(from);

  // Concurrent delete/archive between count and page fetch can shift the last page.
  if (idError?.code === "PGRST103") {
    const { count: refreshedCount, error: refreshCountError } = await applyLeadFilters(
      supabase.from("admission_leads").select("id", { count: "exact", head: true }),
      fctx,
    );
    if (refreshCountError) throwLeadListQueryError(refreshCountError);
    const refreshedTotal = refreshedCount ?? 0;
    if (refreshedTotal === 0) {
      return { rows: [], total: 0, page: 1, pageSize: query.pageSize };
    }
    const refreshedTotalPages = Math.max(1, Math.ceil(refreshedTotal / query.pageSize));
    effectivePage = Math.min(effectivePage, refreshedTotalPages);
    from = admissionsListOffset({ page: effectivePage, pageSize: query.pageSize });
    const retried = await fetchPageIds(from);
    idRows = retried.data;
    idError = retried.error;
    if (idError) throwLeadListQueryError(idError);
    const retryIds = ((idRows ?? []) as Array<{ id: string }>).map((row) => row.id);
    if (retryIds.length === 0) {
      return { rows: [], total: refreshedTotal, page: effectivePage, pageSize: query.pageSize };
    }
    const { data: hydrated, error: hydrateError } = await supabase
      .from("admission_leads")
      .select(LEAD_LIST_SELECT)
      .eq("institution_id", fctx.institutionId)
      .is("deleted_at", null)
      .in("id", retryIds);
    if (hydrateError) throwLeadListQueryError(hydrateError);
    const byId = new Map(
      ((hydrated ?? []) as Record<string, unknown>[]).map((row) => [
        String(row.id),
        mapLeadRow(row),
      ]),
    );
    const ordered = retryIds
      .map((id) => byId.get(id))
      .filter((row): row is AdmissionLeadListItem => Boolean(row));
    return {
      rows: ordered,
      total: refreshedTotal,
      page: effectivePage,
      pageSize: query.pageSize,
    };
  }

  if (idError) {
    throwLeadListQueryError(idError);
  }

  const pageIds = ((idRows ?? []) as Array<{ id: string }>).map((row) => row.id);
  if (pageIds.length === 0) {
    return { rows: [], total, page: effectivePage, pageSize: query.pageSize };
  }

  const { data: hydratedRows, error: hydrateError } = await supabase
    .from("admission_leads")
    .select(LEAD_LIST_SELECT)
    .eq("institution_id", fctx.institutionId)
    .is("deleted_at", null)
    .in("id", pageIds);
  if (hydrateError) {
    throwLeadListQueryError(hydrateError);
  }

  const byId = new Map(
    ((hydratedRows ?? []) as Record<string, unknown>[]).map((row) => [
      String(row.id),
      mapLeadRow(row),
    ]),
  );
  const orderedRows = pageIds
    .map((id) => byId.get(id))
    .filter((row): row is AdmissionLeadListItem => Boolean(row));

  return {
    rows: orderedRows,
    total,
    page: effectivePage,
    pageSize: query.pageSize,
  };
}

/** Compact queue totals for Lead Command Desk summary cards (aligned with active list filters). */
export async function countLeadQueues(
  drillDown?: LeadListDrillDown | null,
  filterInput?: unknown,
) {
  // Head-only id counts (no joined list select). Avoids 7× listLeads under load (57014).
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertNotVendorCrmReader(ctx.admissionsRole);

  if (drillDown && drillDown.leadIds.length === 0) {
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

  const supabase = await createAuthenticatedServerClient();
  const parsedQuery = filterInput
    ? parseOrThrow(admissionsLeadsListQuerySchema, filterInput)
    : admissionsLeadsListQuerySchema.parse({});
  const fctx = await resolveLeadFilterContext(supabase, ctx, parsedQuery, drillDown);

  if (fctx.closingSourceUnmatched) {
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

  // Single-pass server-side aggregation RPC: 1 DB round-trip instead of 8 sequential count queries.
  const ownerScope = resolveCounsellorListOwnerFilter(
    ctx,
    parsedQuery.assignedToUserId?.split(",")[0] ?? null,
  );
  const assignedFilterIds = counsellorScoped
    ? [ctx.session.user.id]
    : parsedQuery.assignedToUserIds?.length > 1
      ? parsedQuery.assignedToUserIds
      : ownerScope.forcedOwnerId
        ? [ownerScope.forcedOwnerId]
        : parsedQuery.assignedToUserId
          ? [parsedQuery.assignedToUserId.split(",")[0]]
          : null;
  const statusFilterValues = drillDown?.suppressStatus
    ? null
    : parsedQuery.statusValues?.length > 0
      ? parsedQuery.statusValues
      : parsedQuery.status !== "ALL"
        ? parsedQuery.status.split(",").map((v) => v.trim()).filter(Boolean)
        : null;
  const sourceFilterValues = drillDown?.suppressSource
    ? null
    : parsedQuery.sourceValues?.length > 0
      ? parsedQuery.sourceValues
      : parsedQuery.source !== "ALL"
        ? parsedQuery.source.split(",").map((v) => v.trim()).filter(Boolean)
        : null;
  const programmeFilterIds = drillDown?.suppressProgramme
    ? null
    : parsedQuery.programmeIds?.length > 0
      ? parsedQuery.programmeIds
      : parsedQuery.programmeId
        ? parsedQuery.programmeId.split(",").map((v) => v.trim()).filter(Boolean)
        : null;

  const rpcOutcome = await supabase.rpc("admissions_count_lead_queues_filtered", {
    p_today_start: fctx.todayStart,
    p_today_end: fctx.todayEnd,
    p_lead_ids: drillDown?.leadIds?.length ? [...new Set(drillDown.leadIds)] : null,
    p_assigned_to_user_ids: assignedFilterIds?.length ? assignedFilterIds : null,
    p_statuses: statusFilterValues?.length ? statusFilterValues : null,
    p_sources: sourceFilterValues?.length ? sourceFilterValues : null,
    p_closing_source_id: fctx.closingSourceId,
    p_programme_ids: programmeFilterIds?.length ? programmeFilterIds : null,
    p_journey: parsedQuery.journey || "ALL",
    p_campaign: parsedQuery.campaign ? sanitizeSearchTerm(parsedQuery.campaign) : null,
    p_created_from: fctx.createdRange.from,
    p_created_to: fctx.createdRange.to,
    p_activity_from: fctx.activityRange.from,
    p_activity_to: fctx.activityRange.to,
    p_follow_up_from: fctx.followUpRange.from,
    p_follow_up_to: fctx.followUpRange.to,
    p_follow_up_due: parsedQuery.followUpDue || "ALL",
    p_search: parsedQuery.search ? sanitizeSearchTerm(parsedQuery.search) : null,
    p_mine: Boolean(parsedQuery.mine),
  });

  if (!rpcOutcome.error && rpcOutcome.data && typeof rpcOutcome.data === "object") {
    const agg = rpcOutcome.data as Record<string, number | string | null>;
    return {
      ALL: Number(agg.ALL ?? 0),
      MY: Number(agg.MY ?? 0),
      UNASSIGNED: counsellorScoped ? 0 : Number(agg.UNASSIGNED ?? 0),
      ASSIGNED: counsellorScoped ? 0 : Number(agg.ASSIGNED ?? 0),
      NEEDS_FOLLOW_UP: Number(agg.NEEDS_FOLLOW_UP ?? 0),
      OVERDUE: Number(agg.OVERDUE ?? 0),
      QUALIFIED: Number(agg.QUALIFIED ?? 0),
      CONVERTED: Number(agg.CONVERTED ?? 0),
    };
  }

  const rpcErrCode = rpcOutcome.error?.code ?? "";
  const rpcErrMsg = rpcOutcome.error?.message ?? "";
  const isMissingAggRpc =
    rpcErrCode === "PGRST202" ||
    rpcErrCode === "42883" ||
    /could not find the function|function .* does not exist|unknown rpc/i.test(rpcErrMsg);
  if (rpcOutcome.error && !isMissingAggRpc) {
    logger.error("Admissions lead queue count RPC failed", { code: rpcErrCode || "UNKNOWN" });
    if (rpcErrCode === "57014" || /timeout|canceling statement/i.test(rpcErrMsg)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts are taking too long to load. Please retry.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Lead summary counts could not be loaded.");
  }

  const countForQueue = (
    queueKey: ParsedLeadListQuery["queue"],
    ignoreOwnerFilter = false,
  ) =>
    applyLeadFilters(
      supabase.from("admission_leads").select("id", { count: "exact", head: true }),
      fctx,
      { queueOverride: queueKey, ignoreOwnerFilter },
    );

  // Two waves instead of seven concurrent exact counts — lowers peak PostgREST
  // pressure on admission_leads when several counsellors open Leads together.
  const wave1 = await Promise.all([
    countForQueue("ALL", false),
    countForQueue("MY", true),
    counsellorScoped
      ? Promise.resolve({ count: 0 })
      : countForQueue("UNASSIGNED", true),
    counsellorScoped
      ? Promise.resolve({ count: 0 })
      : countForQueue("ASSIGNED", true),
  ]);
  const wave2 = await Promise.all([
    countForQueue("QUALIFIED", false),
    countForQueue("NEEDS_FOLLOW_UP", false),
    countForQueue("OVERDUE", false),
    countForQueue("CONVERTED", false),
  ]);
  const results = [...wave1, ...wave2];

  const failed = results.find((result) => result.error);
  if (failed?.error) {
    const code = failed.error.code ?? "UNKNOWN";
    logger.error("Admissions lead queue count failed", { code });
    if (code === "57014" || /timeout|canceling statement/i.test(failed.error.message ?? "")) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead summary counts are taking too long to load. Please retry.",
      );
    }
    // Never coerce a failed count query into a genuine zero.
    throw new AppError("INTERNAL_ERROR", "Lead summary counts could not be loaded.");
  }

  const [all, mine, unassigned, assigned, qualified, needsFollowUp, overdue, converted] = results.map(
    (result) => result.count ?? 0,
  );

  return {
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
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_leads")
    .select(LEAD_LIST_SELECT)
    .eq("id", leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Lead was not found.");
  assertCanAccessAssignedLead(
    ctx,
    (data as { assigned_to_user_id?: string | null }).assigned_to_user_id ?? null,
  );
  const mapped = mapLeadRow(data as Record<string, unknown>);
  // Closing-source columns exist after 20261003210000; ignore if not migrated yet.
  const { data: closing, error: closingError } = await supabase
    .from("admission_leads")
    .select(LEAD_CLOSING_SELECT)
    .eq("id", leadId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  const withClosing = !closingError && closing
    ? {
        ...mapped,
        closing_source_id: (closing.closing_source_id as string | null) ?? null,
        closing_source_set_by: (closing.closing_source_set_by as string | null) ?? null,
        closing_source_set_at: (closing.closing_source_set_at as string | null) ?? null,
        closing_source_note: (closing.closing_source_note as string | null) ?? null,
      }
    : mapped;

  if (!withClosing.converted_application_id) return withClosing;
  const { data: linkedApp } = await supabase
    .from("admission_applications")
    .select("status")
    .eq("id", withClosing.converted_application_id)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  return {
    ...withClosing,
    linked_application_status:
      (linkedApp?.status as AdmissionLeadListItem["linked_application_status"]) ?? null,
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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder
  let leadsQuery: any = leadFilters.length
    ? supabase
        .from("admission_leads")
        .select(
          "id, lead_number, first_name, middle_name, last_name, email, mobile, status, assigned_to_user_id",
        )
        .eq("institution_id", institutionId)
        .is("deleted_at", null)
        .not("status", "in", "(CLOSED,NOT_INTERESTED)")
        .or(leadFilters.join(","))
        .order("created_at", { ascending: false })
        .limit(10)
    : null;
  if (leadsQuery && isCounsellorLeadScoped(ctx)) {
    leadsQuery = leadsQuery.eq("assigned_to_user_id", ctx.session.user.id);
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
  };
}

/**
 * Owner changes are lead-ops manager work; other lead writers may only claim
 * an unassigned lead for themselves. Any new owner must be eligible staff of
 * the caller's institution.
 */
async function assertCanSetLeadOwner(
  ctx: AdmissionsAccessContext,
  supabase: Awaited<ReturnType<typeof createAuthenticatedServerClient>>,
  previousOwner: string | null,
  nextOwner: string | null,
) {
  if (previousOwner === nextOwner) return;
  // Counsellors cannot claim unassigned leads or reassign ownership — lead-ops only.
  if (!ctx.canManageLeadOps) {
    throw new AppError(
      "FORBIDDEN",
      "Only an Admissions Manager or Admin can assign or reassign a lead.",
    );
  }
  if (nextOwner) {
    await assertAssigneeEligible(supabase, ctx.session.user.institution_id, nextOwner);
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
  const { data: resolved, error } = await service.rpc("admissions_intake_resolve_and_create_lead", {
    p_institution_id: institutionId,
    p_first_name: data.firstName,
    p_middle_name: data.middleName,
    p_last_name: data.lastName,
    p_email: data.email,
    p_mobile: data.mobile,
    p_programme_id: data.programmeId,
    p_admission_program_offering_id: data.admissionProgramOfferingId,
    p_source: data.source,
    p_enquiry_summary: data.enquirySummary,
    p_external_provider: null,
    p_external_lead_id: null,
    p_external_form_or_campaign: "STAFF_MANUAL",
    p_intake_received_at: new Date().toISOString(),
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
        .select("id, deleted_at, lead_number")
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
      throw new AppError(
        "NOT_FOUND",
        "A matching lead exists but is not visible with your current access.",
      );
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
  const patch: Record<string, unknown> = {
    updated_by: ctx.session.user.id,
    created_by: ctx.session.user.id,
  };
  if (data.alternateMobile) patch.alternate_mobile = data.alternateMobile;
  if (data.assignedToUserId) patch.assigned_to_user_id = data.assignedToUserId;
  if (data.nextFollowUpAt) patch.next_follow_up_at = new Date(data.nextFollowUpAt).toISOString();

  // Patch via service role after writer authz + owner eligibility checks above.
  // Authenticated updates can race with embed/RLS edge cases; the lead must
  // retain optional assignment / follow-up data the user submitted.
  const { data: patched, error: patchError } = await service
    .from("admission_leads")
    .update(patch)
    .eq("id", leadId)
    .eq("institution_id", institutionId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (patchError || !patched) {
    logger.error("Manual lead post-create patch failed after create", { leadId });
    if (data.assignedToUserId || data.nextFollowUpAt || data.alternateMobile) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Lead was created but assignment or follow-up details could not be saved. Open the lead and update it.",
      );
    }
  }

  if (data.assignedToUserId) {
    try {
      await supabase.from("admission_lead_assignment_events").insert({
        institution_id: institutionId,
        lead_id: leadId,
        event_type: "LEAD_ASSIGNED",
        previous_owner_user_id: null,
        new_owner_user_id: data.assignedToUserId,
        assignment_mode: "MANUAL",
        reason: "System: initial assignment on lead creation.",
        performed_by: ctx.session.user.id,
      });
    } catch {
      // Best-effort initial assignment audit — lead creation already succeeded.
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

  const lead = (await loadLeadById(supabase, institutionId, leadId)) ?? (payload.lead as AdmissionLead);
  return {
    outcome: "CREATED",
    lead,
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
  if (ownerProvided && previousOwner !== nextOwner) {
    const isReassignment = previousOwner != null && nextOwner != null;
    const eventType = isReassignment ? "LEAD_REASSIGNED" : "LEAD_ASSIGNED";
    const reason = isReassignment
      ? "Updated owner via lead edit."
      : previousOwner != null && nextOwner == null
        ? "System: owner cleared."
        : "System: assigned via lead edit.";
    await supabase.from("admission_lead_assignment_events").insert({
      institution_id: ctx.session.user.institution_id,
      lead_id: data.id,
      event_type: eventType,
      previous_owner_user_id: previousOwner,
      new_owner_user_id: nextOwner,
      assignment_mode: "MANUAL",
      reason,
      performed_by: ctx.session.user.id,
    });
    await recordCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.id,
      eventType,
      performedBy: ctx.session.user.id,
      fromValue: previousOwner,
      toValue: nextOwner,
      remarks: reason,
    });
  }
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
  await recordCrmEvent(supabase, {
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
  return row as AdmissionLead;
}

export type DeleteLeadsResult = {
  deleted: number;
  skipped: Array<{ leadId: string; reason: string }>;
};

function formatLeadArchiveReason(
  reason: AdmissionLeadArchiveReason | undefined,
  reasonNotes: string | undefined,
): string | null {
  if (!reason) return null;
  const label = ADMISSION_LEAD_ARCHIVE_REASON_LABELS[reason];
  const notes = reasonNotes?.trim();
  if (reason === "OTHER") return notes ? `Other: ${notes}` : "Other";
  return notes ? `${label}: ${notes}` : label;
}

type ArchiveAdmissionLeadRpcResult = {
  code?: string;
  message?: string;
  leadId?: string;
  status?: string;
  deletedAt?: string;
  deletionReason?: string | null;
};

/**
 * Soft-delete (archive) leads via canonical SECURITY DEFINER RPC.
 * Direct PostgREST updates to deleted_at / deleted_by / deletion_reason are blocked.
 * Converted / already-archived / out-of-scope leads are skipped.
 */
export async function deleteLeads(input: unknown, clientInstitutionId: string): Promise<DeleteLeadsResult> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadBulkDeleteSchema, input);
  const supabase = await createAuthenticatedServerClient();
  const institutionId = ctx.session.user.institution_id;
  const deletionReason = formatLeadArchiveReason(data.reason, data.reasonNotes);

  const result: DeleteLeadsResult = { deleted: 0, skipped: [] };

  for (const leadId of data.leadIds) {
    const { data: before, error: beforeError } = await supabase
      .from("admission_leads")
      .select("*")
      .eq("id", leadId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (beforeError) {
      result.skipped.push({ leadId, reason: "Unable to load lead." });
      continue;
    }
    if (!before) {
      result.skipped.push({ leadId, reason: "Lead not found." });
      continue;
    }
    if (!canAccessAssignedLead(ctx, (before.assigned_to_user_id as string | null) ?? null)) {
      result.skipped.push({ leadId, reason: "Lead not found." });
      continue;
    }

    const { data: rpcData, error: rpcError } = await supabase.rpc("archive_admission_lead", {
      p_lead_id: leadId,
      p_deletion_reason: deletionReason,
    });
    if (rpcError) {
      logger.error("Lead archive RPC failed", {
        code: rpcError.code,
        message: rpcError.message,
      });
      result.skipped.push({ leadId, reason: "Unable to archive lead." });
      continue;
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
      continue;
    }

    const deletedAt =
      typeof payload.deletedAt === "string" ? payload.deletedAt : new Date().toISOString();
    const nextStatus =
      typeof payload.status === "string" ? payload.status : (before.status as string);

    await audit(ctx.session, "LEAD_DELETED", leadId, admissionLeadAuditSnapshot(before as AdmissionLead), {
      deleted_at: deletedAt,
      status: nextStatus,
      archived: true,
      deletion_reason: deletionReason,
      via: "archive_admission_lead",
    });
    result.deleted += 1;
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
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const data = parseOrThrow(admissionLeadAssignSchema, input);
  if (data.expectedActorUserId && data.expectedActorUserId !== ctx.session.user.id) {
    if (!ctx.canManageLeadOps) {
      throw new AppError(
        "FORBIDDEN",
        "Your active session switched to another account without lead assignment permission. Refresh this page and sign in as an Admissions Admin or Manager.",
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

  await supabase.from("admission_lead_assignment_events").insert({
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
  await recordCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: data.id,
    eventType,
    performedBy: ctx.session.user.id,
    fromValue: previousOwner,
    toValue: nextOwner,
    remarks: reason,
  });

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
    .order("occurred_at", { ascending: false });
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

  const occurredAt = data.occurredAt
    ? new Date(data.occurredAt).toISOString()
    : new Date().toISOString();
  const nextFollowUpAt = data.nextFollowUpAt
    ? new Date(data.nextFollowUpAt).toISOString()
    : null;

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
  if (nextFollowUpAt) leadPatch.next_follow_up_at = nextFollowUpAt;
  if (countsAsContact) {
    if (lead.status === "NEW") leadPatch.status = "CONTACTED";
    else if (lead.status === "CONTACTED" || lead.status === "QUALIFIED") {
      leadPatch.status = "FOLLOW_UP";
    }
  }

  const { error: leadUpdateError } = await supabase
    .from("admission_leads")
    .update(leadPatch)
    .eq("id", data.leadId)
    .eq("institution_id", ctx.session.user.institution_id);
  if (leadUpdateError) mapWriteError(leadUpdateError, "Unable to update lead follow-up.");

  if (isInternalNote) {
    await recordCrmEvent(supabase, {
      institutionId: ctx.session.user.institution_id,
      leadId: data.leadId,
      eventType: "NOTE_ADDED",
      performedBy: ctx.session.user.id,
      followupId: followup!.id,
      remarks: data.summary,
    });
  }

  await audit(ctx.session, "LEAD_FOLLOWUP_ADDED", data.leadId, null, {
    followup_id: followup!.id,
    follow_up_type: followup!.follow_up_type,
    occurred_at: followup!.occurred_at,
  });
  return followup as AdmissionLeadFollowup;
}

/**
 * Records that staff opened tel: / mailto: / wa.me — not a sent/connected claim.
 * Does not change lead status and does not create a follow-up work item.
 */
export async function logLeadChannelOpened(
  input: { leadId: string; channel: LeadChannelOpenKind },
  clientInstitutionId: string,
) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadsWriter();
  resolveInstitutionId(ctx.session.user.institution_id, clientInstitutionId);
  const supabase = await createAuthenticatedServerClient();

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id, assigned_to_user_id")
    .eq("id", input.leadId)
    .eq("institution_id", ctx.session.user.institution_id)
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

  await recordCrmEvent(supabase, {
    institutionId: ctx.session.user.institution_id,
    leadId: input.leadId,
    eventType,
    performedBy: ctx.session.user.id,
    toValue: input.channel,
    remarks,
  });

  return { leadId: input.leadId, eventType };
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
  const { getInstitutionTimezone } = await import("@/server/services/timetable/timezone");
  const { resolveInstitutionDateRange } = await import(
    "@/lib/admissions/institution-date-range"
  );
  const timeZone = await getInstitutionTimezone(institutionId);
  const todayRange = resolveInstitutionDateRange({ preset: "TODAY", timeZone });
  const todayStart = todayRange.fromIso!;
  const todayEnd = todayRange.toIso!;
  const openStatuses = ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"];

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
      .in("status", openStatuses)
      .gte("next_follow_up_at", todayStart)
      .lte("next_follow_up_at", todayEnd),
    supabase
      .from("admission_leads")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .in("status", openStatuses)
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
