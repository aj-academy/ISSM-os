import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import { sanitizeSearchTerm } from "@/lib/search";
import { postgrestIlikeOr } from "@/lib/search/postgrest-search";
import {
  RECIPIENT_PREVIEW_LIMIT,
  RECIPIENT_SNAPSHOT_BATCH_SIZE,
  RECIPIENT_SNAPSHOT_MAX,
  evaluateEmailCampaignRecipient,
  evaluateWhatsAppCampaignRecipient,
  summarizeRecipientDecisions,
  type RecipientCandidate,
  type RecipientDecision,
  type RecipientSelectorChannel,
} from "@/lib/admissions/communications/recipient-selector-policy";
import type { EmailConsentRecord } from "@/lib/email/consent-policy";
import { normalizeEmailAddress } from "@/lib/email/manual-composer-policy";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { recordEmailConsent } from "@/server/services/email/consent-store";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient, isServiceRoleConfigured } from "@/server/db/service-role-client";
import {
  applyLeadReadAccess,
  loadServiceLeadReadAccess,
} from "@/server/services/admissions/lead-read-access";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import { listLeadSources } from "@/server/services/admissions/lead-sources";
import { ADMISSION_LEAD_STATUSES } from "@/types/admissions";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PAGE_SIZES = [25, 50, 100] as const;

export type RecipientSelectorFilters = {
  channel: RecipientSelectorChannel;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  source: string;
  vendor: string;
  programmeId: string;
  assignedToUserId: string;
  assignment: "ALL" | "ASSIGNED" | "UNASSIGNED" | "MINE";
  campusId: string;
  scopeId: string;
  journey: "ALL" | "NOT_APPLIED" | "HAS_APPLICATION";
  createdFrom: string;
  createdTo: string;
};

export type RecipientSelectorRow = RecipientDecision & {
  status: string;
  programmeName: string | null;
  source: string | null;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function asUuid(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  return UUID_RE.test(raw) ? raw : "";
}

function asText(value: unknown, max = 80): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function asIsoDate(value: unknown): string {
  const raw = asText(value, 10);
  return ISO_DATE_RE.test(raw) ? raw : "";
}

function asChannel(value: unknown): RecipientSelectorChannel {
  return value === "WHATSAPP" ? "WHATSAPP" : "EMAIL";
}

export function parseRecipientSelectorFilters(input: Record<string, unknown>): RecipientSelectorFilters {
  const pageRaw = Number(input.page);
  const pageSizeRaw = Number(input.pageSize);
  const pageSize = (PAGE_SIZES as readonly number[]).includes(pageSizeRaw) ? pageSizeRaw : 25;
  const assignmentRaw = asText(input.assignment, 16).toUpperCase();
  const assignment =
    assignmentRaw === "ASSIGNED" || assignmentRaw === "UNASSIGNED" || assignmentRaw === "MINE"
      ? assignmentRaw
      : "ALL";
  const journeyRaw = asText(input.journey, 20).toUpperCase();
  const journey =
    journeyRaw === "NOT_APPLIED" || journeyRaw === "HAS_APPLICATION" ? journeyRaw : "ALL";
  return {
    channel: asChannel(input.channel),
    page: Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1,
    pageSize,
    search: asText(input.search, 80),
    status: asText(input.status, 32).toUpperCase() || "ALL",
    source: asText(input.source, 64).toUpperCase() || "ALL",
    vendor: asText(input.vendor, 64),
    programmeId: asUuid(input.programmeId),
    assignedToUserId: asUuid(input.assignedToUserId),
    assignment,
    campusId: asUuid(input.campusId),
    scopeId: asUuid(input.scopeId),
    journey,
    createdFrom: asIsoDate(input.createdFrom),
    createdTo: asIsoDate(input.createdTo),
  };
}

function displayName(row: {
  first_name?: string | null;
  last_name?: string | null;
}): string {
  return `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim() || "Lead";
}

async function buildLeadQuery(
  filters: RecipientSelectorFilters,
  options: { count?: boolean; head?: boolean } = {},
) {
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  if (!actorUserId) throw new AppError("UNAUTHENTICATED");
  const access = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(institutionId, actorUserId)
    : null;
  if (access?.empty) {
    return { ctx, institutionId, actorUserId, access, query: null as null };
  }

  const supabase = access?.supabase ?? (await createAuthenticatedServerClient());
  const leadSelect = filters.campusId
    ? "id, lead_number, first_name, last_name, email, mobile, status, programme_id, source, assigned_to_user_id, scope_id, converted_application_id, created_at, deleted_at, admission_applications!admission_leads_converted_application_id_fkey!inner(campus_id)"
    : "id, lead_number, first_name, last_name, email, mobile, status, programme_id, source, assigned_to_user_id, scope_id, converted_application_id, created_at, deleted_at";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST builder chain
  let query: any = supabase
    .from("admission_leads")
    .select(
      leadSelect,
      options.count ? { count: "exact", head: options.head === true } : undefined,
    )
    .eq("institution_id", institutionId)
    .is("deleted_at", null);

  if (access) query = applyLeadReadAccess(query, access);
  if (filters.scopeId) query = query.eq("scope_id", filters.scopeId);
  if (filters.status !== "ALL" && (ADMISSION_LEAD_STATUSES as readonly string[]).includes(filters.status)) {
    query = query.eq("status", filters.status);
  }
  if (filters.source !== "ALL") query = query.eq("source", filters.source);
  else if (filters.vendor && filters.vendor !== "ALL") {
    query = query.eq("source", filters.vendor.toUpperCase());
  }
  if (filters.programmeId) query = query.eq("programme_id", filters.programmeId);
  if (filters.assignment === "MINE") query = query.eq("assigned_to_user_id", actorUserId);
  else if (filters.assignment === "UNASSIGNED") query = query.is("assigned_to_user_id", null);
  else if (filters.assignment === "ASSIGNED") query = query.not("assigned_to_user_id", "is", null);
  if (filters.assignedToUserId) query = query.eq("assigned_to_user_id", filters.assignedToUserId);
  if (filters.journey === "NOT_APPLIED") query = query.is("converted_application_id", null);
  if (filters.journey === "HAS_APPLICATION") query = query.not("converted_application_id", "is", null);
  if (filters.createdFrom) query = query.gte("created_at", `${filters.createdFrom}T00:00:00.000Z`);
  if (filters.createdTo) query = query.lte("created_at", `${filters.createdTo}T23:59:59.999Z`);
  if (filters.search) {
    const term = sanitizeSearchTerm(filters.search);
    const ilikeFilters = postgrestIlikeOr(
      ["lead_number", "first_name", "last_name", "email", "mobile"],
      term,
    );
    if (ilikeFilters) query = query.or(ilikeFilters);
  }

  if (filters.campusId) {
    query = query.eq(
      "admission_applications.campus_id",
      filters.campusId,
    );
  }

  return { ctx, institutionId, actorUserId, access, query };
}

async function loadEmailConsentsBatch(
  institutionId: string,
  emails: string[],
  leadIds: string[],
): Promise<Map<string, EmailConsentRecord[]>> {
  const map = new Map<string, EmailConsentRecord[]>();
  if (emails.length === 0 && leadIds.length === 0) return map;
  const service = createServiceRoleClient();
  const rows: Record<string, unknown>[] = [];
  const uniqueEmails = Array.from(new Set(emails.filter(Boolean)));
  const uniqueLeads = Array.from(new Set(leadIds.filter(Boolean)));
  for (let i = 0; i < uniqueEmails.length; i += 100) {
    const chunk = uniqueEmails.slice(i, i + 100);
    const { data, error } = await service
      .from("institution_email_consents")
      .select("purpose, channel, status, source, granted_at, revoked_at, evidence_ref, email_normalized, lead_id")
      .eq("institution_id", institutionId)
      .in("email_normalized", chunk)
      .limit(500);
    if (error) {
      if (error.code === "PGRST205" || error.message?.includes("institution_email_consents")) {
        return map;
      }
      logger.error("recipient selector email consent load failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Unable to load email consent.");
    }
    rows.push(...((data ?? []) as Record<string, unknown>[]));
  }
  for (let i = 0; i < uniqueLeads.length; i += 100) {
    const chunk = uniqueLeads.slice(i, i + 100);
    const { data, error } = await service
      .from("institution_email_consents")
      .select("purpose, channel, status, source, granted_at, revoked_at, evidence_ref, email_normalized, lead_id")
      .eq("institution_id", institutionId)
      .in("lead_id", chunk)
      .limit(500);
    if (error) {
      if (error.code === "PGRST205" || error.message?.includes("institution_email_consents")) {
        return map;
      }
      logger.error("recipient selector email consent load failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Unable to load email consent.");
    }
    rows.push(...((data ?? []) as Record<string, unknown>[]));
  }
  for (const row of rows) {
    const email = normalizeEmailAddress(String(row.email_normalized ?? ""));
    const leadId = row.lead_id ? String(row.lead_id) : "";
    const record: EmailConsentRecord = {
      purpose: row.purpose as EmailConsentRecord["purpose"],
      channel: "EMAIL",
      status: row.status as EmailConsentRecord["status"],
      source: row.source as EmailConsentRecord["source"],
      grantedAt: (row.granted_at as string | null) ?? null,
      revokedAt: (row.revoked_at as string | null) ?? null,
      evidenceRef: (row.evidence_ref as string | null) ?? null,
    };
    if (email) {
      const list = map.get(`e:${email}`) ?? [];
      list.push(record);
      map.set(`e:${email}`, list);
    }
    if (leadId) {
      const list = map.get(`l:${leadId}`) ?? [];
      list.push(record);
      map.set(`l:${leadId}`, list);
    }
  }
  return map;
}

async function loadWhatsAppConsentsBatch(
  institutionId: string,
  leadIds: string[],
): Promise<Map<string, { status: string | null; marketingStatus: string | null }>> {
  const map = new Map<string, { status: string | null; marketingStatus: string | null }>();
  if (leadIds.length === 0) return map;
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_whatsapp_consent")
    .select("lead_id, status, marketing_status")
    .eq("institution_id", institutionId)
    .in("lead_id", leadIds);
  if (error) {
    if (error.code === "PGRST205" || error.message?.includes("admission_whatsapp_consent")) {
      return map;
    }
    logger.error("recipient selector WhatsApp consent load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load WhatsApp consent.");
  }
  for (const row of data ?? []) {
    map.set(String(row.lead_id), {
      status: (row.status as string | null) ?? null,
      marketingStatus: (row.marketing_status as string | null) ?? null,
    });
  }
  return map;
}

async function evaluateCandidates(
  institutionId: string,
  channel: RecipientSelectorChannel,
  candidates: RecipientCandidate[],
  seenAddresses: Set<string>,
): Promise<RecipientDecision[]> {
  const leadIds = candidates.map((row) => row.leadId);
  if (channel === "EMAIL") {
    const emails = candidates
      .map((row) => normalizeEmailAddress(String(row.email ?? "")))
      .filter(Boolean);
    const consents = await loadEmailConsentsBatch(institutionId, emails, leadIds);
    return candidates.map((candidate) => {
      const email = normalizeEmailAddress(String(candidate.email ?? ""));
      const records = [
        ...(email ? consents.get(`e:${email}`) ?? [] : []),
        ...(consents.get(`l:${candidate.leadId}`) ?? []),
      ];
      return evaluateEmailCampaignRecipient({ candidate, consents: records, seenAddresses });
    });
  }
  const consents = await loadWhatsAppConsentsBatch(institutionId, leadIds);
  return candidates.map((candidate) => {
    const consent = consents.get(candidate.leadId);
    return evaluateWhatsAppCampaignRecipient({
      candidate,
      consentStatus: consent?.status ?? null,
      marketingStatus: consent?.marketingStatus ?? null,
      seenAddresses,
    });
  });
}

function toCandidate(row: Record<string, unknown>): RecipientCandidate {
  return {
    leadId: String(row.id),
    leadNumber: String(row.lead_number ?? ""),
    displayName: displayName(row as { first_name?: string; last_name?: string }),
    email: (row.email as string | null) ?? null,
    mobile: (row.mobile as string | null) ?? null,
    status: String(row.status ?? ""),
    deletedAt: (row.deleted_at as string | null) ?? null,
  };
}

export async function listCampaignRecipientPage(input: Record<string, unknown>) {
  requireConfigured();
  const filters = parseRecipientSelectorFilters(input);
  const built = await buildLeadQuery(filters, { count: true });
  if (!built.query) {
    return {
      rows: [] as RecipientSelectorRow[],
      total: 0,
      page: filters.page,
      pageSize: filters.pageSize,
      filters,
    };
  }
  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;
  const { data, error, count } = await built.query
    .order("created_at", { ascending: false })
    .range(from, to);
  if (error) {
    logger.error("recipient selector page failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load CRM contacts.");
  }
  const rawRows = (data ?? []) as Record<string, unknown>[];
  const seen = new Set<string>();
  const decisions = await evaluateCandidates(
    built.institutionId,
    filters.channel,
    rawRows.map(toCandidate),
    seen,
  );
  const rows: RecipientSelectorRow[] = decisions.map((decision, index) => ({
    ...decision,
    status: String(rawRows[index]?.status ?? ""),
    programmeName: null,
    source: (rawRows[index]?.source as string | null) ?? null,
  }));
  return {
    rows,
    total: count ?? rows.length,
    page: filters.page,
    pageSize: filters.pageSize,
    filters,
  };
}

export async function listCampaignRecipientCatalogues() {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  const service = createServiceRoleClient();
  const [staff, sources, programmes, campuses, scopes] = await Promise.all([
    listAssignableLeadStaff({ includeWorkloadCounts: false }),
    listLeadSources({ activeOnly: true }),
    service
      .from("programmes")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .order("code")
      .limit(200),
    service
      .from("campuses")
      .select("id, name, code")
      .eq("institution_id", institutionId)
      .order("name")
      .limit(100),
    actorUserId
      ? loadServiceLeadReadAccess(institutionId, actorUserId).then(async (access) => {
          if (access.scopeIds.length === 0) return [] as Array<{ id: string; label: string }>;
          const { data } = await service
            .from("data_scopes")
            .select("id, label, kind")
            .eq("institution_id", institutionId)
            .in("id", access.scopeIds)
            .limit(50);
          return (data ?? []).map((row) => ({
            id: String(row.id),
            label: `${row.label} (${row.kind})`,
          }));
        })
      : Promise.resolve([] as Array<{ id: string; label: string }>),
  ]);
  if (programmes.error || campuses.error) {
    logger.error("recipient selector catalogue load failed", {
      code: programmes.error?.code ?? campuses.error?.code,
    });
    throw new AppError("INTERNAL_ERROR", "Unable to load recipient filters.");
  }
  return {
    staff: staff.map((row) => ({ id: row.id, label: row.full_name || row.email })),
    sources: sources.map((row) => ({ code: row.code, name: row.name })),
    programmes: (programmes.data ?? []).map((row) => ({
      id: String(row.id),
      label: `${row.code} — ${row.name}`,
    })),
    campuses: (campuses.data ?? []).map((row) => ({
      id: String(row.id),
      label: row.code ? `${row.name} (${row.code})` : String(row.name),
    })),
    scopes,
    statuses: [...ADMISSION_LEAD_STATUSES],
  };
}

async function loadAuthorizedLeadsByIds(
  institutionId: string,
  actorUserId: string,
  leadIds: string[],
): Promise<Map<string, RecipientCandidate>> {
  const found = new Map<string, RecipientCandidate>();
  if (leadIds.length === 0) return found;
  const access = isServiceRoleConfigured()
    ? await loadServiceLeadReadAccess(institutionId, actorUserId)
    : null;
  if (access?.empty) return found;
  const supabase = access?.supabase ?? (await createAuthenticatedServerClient());
  for (let i = 0; i < leadIds.length; i += 100) {
    const chunk = leadIds.slice(i, i + 100);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST builder chain
    let query: any = supabase
      .from("admission_leads")
      .select("id, lead_number, first_name, last_name, email, mobile, status, deleted_at")
      .eq("institution_id", institutionId)
      .in("id", chunk);
    if (access) query = applyLeadReadAccess(query, access);
    const { data, error } = await query;
    if (error) {
      logger.error("recipient selector id lookup failed", { code: error.code });
      throw new AppError("INTERNAL_ERROR", "Unable to verify selected contacts.");
    }
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      found.set(String(row.id), toCandidate(row));
    }
  }
  return found;
}

export async function evaluateCampaignRecipientSelection(input: {
  channel: RecipientSelectorChannel;
  leadIds: string[];
}) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  if (!actorUserId) throw new AppError("UNAUTHENTICATED");
  const uniqueIds = Array.from(new Set(input.leadIds.filter((id) => UUID_RE.test(id)))).slice(
    0,
    RECIPIENT_SNAPSHOT_MAX,
  );
  const found = await loadAuthorizedLeadsByIds(institutionId, actorUserId, uniqueIds);
  const seen = new Set<string>();
  const authorized = uniqueIds
    .map((id) => found.get(id))
    .filter((row): row is RecipientCandidate => Boolean(row));
  const decisions = await evaluateCandidates(institutionId, input.channel, authorized, seen);
  const missing = uniqueIds
    .filter((id) => !found.has(id))
    .map((id) => ({
      leadId: id,
      leadNumber: "",
      displayName: "Unavailable",
      address: null,
      eligible: false,
      reason: "UNAUTHORIZED" as const,
    }));
  const all = [...decisions, ...missing];
  return {
    summary: summarizeRecipientDecisions(all),
    preview: all.filter((row) => row.eligible).slice(0, RECIPIENT_PREVIEW_LIMIT),
    decisions: all,
  };
}

function snapshotTablesMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return (
    error.code === "PGRST205" ||
    Boolean(error.message?.includes("admission_communication_recipient_snapshot"))
  );
}

async function persistSnapshot(input: {
  institutionId: string;
  actorUserId: string;
  channel: RecipientSelectorChannel;
  filters: RecipientSelectorFilters;
  decisions: RecipientDecision[];
  truncated: boolean;
}) {
  const summary = summarizeRecipientDecisions(input.decisions);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_communication_recipient_snapshots")
    .insert({
      institution_id: input.institutionId,
      channel: input.channel,
      created_by_user_id: input.actorUserId,
      filter_json: { ...input.filters, truncated: input.truncated },
      selected_count: summary.selected,
      eligible_count: summary.eligible,
      excluded_count: summary.excluded,
      invalid_count: summary.invalid,
      duplicate_count: summary.duplicate,
    })
    .select("id")
    .maybeSingle();
  if (error || !data?.id) {
    if (snapshotTablesMissing(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Recipient snapshots need the QA migration 20261225120000 before large selections can be stored.",
      );
    }
    logger.error("recipient snapshot insert failed", { code: error?.code });
    throw new AppError("INTERNAL_ERROR", "Unable to store the recipient snapshot.");
  }
  const snapshotId = String(data.id);
  for (let i = 0; i < input.decisions.length; i += RECIPIENT_SNAPSHOT_BATCH_SIZE) {
    const batch = input.decisions.slice(i, i + RECIPIENT_SNAPSHOT_BATCH_SIZE).map((row) => ({
      snapshot_id: snapshotId,
      institution_id: input.institutionId,
      lead_id: row.leadId,
      lead_number: row.leadNumber,
      display_name: row.displayName,
      address_normalized: row.address,
      eligible: row.eligible,
      exclusion_reason: row.reason,
    }));
    const inserted = await supabase.from("admission_communication_recipient_snapshot_rows").insert(batch);
    if (inserted.error) {
      logger.error("recipient snapshot rows insert failed", { code: inserted.error.code });
      throw new AppError("INTERNAL_ERROR", "Unable to store recipient snapshot rows.");
    }
  }
  return {
    snapshotId,
    summary,
    truncated: input.truncated,
    preview: input.decisions.filter((row) => row.eligible).slice(0, RECIPIENT_PREVIEW_LIMIT),
    excludedPreview: input.decisions.filter((row) => !row.eligible).slice(0, RECIPIENT_PREVIEW_LIMIT),
  };
}

export async function createCampaignRecipientSnapshot(input: Record<string, unknown>) {
  requireConfigured();
  const filters = parseRecipientSelectorFilters({ ...input, page: 1, pageSize: 100 });
  const built = await buildLeadQuery(filters, { count: true, head: true });
  if (!built.actorUserId) throw new AppError("UNAUTHENTICATED");
  if (!built.query) {
    return persistSnapshot({
      institutionId: built.institutionId,
      actorUserId: built.actorUserId,
      channel: filters.channel,
      filters,
      decisions: [],
      truncated: false,
    });
  }
  const { count, error } = await built.query;
  if (error) {
    logger.error("recipient snapshot count failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to count matching contacts.");
  }
  const matching = count ?? 0;
  const limit = Math.min(matching, RECIPIENT_SNAPSHOT_MAX);
  const decisions: RecipientDecision[] = [];
  const seen = new Set<string>();
  for (let offset = 0; offset < limit; offset += RECIPIENT_SNAPSHOT_BATCH_SIZE) {
    const pageBuilt = await buildLeadQuery(filters);
    if (!pageBuilt.query) break;
    const to = Math.min(offset + RECIPIENT_SNAPSHOT_BATCH_SIZE, limit) - 1;
    const page = await pageBuilt.query
      .order("created_at", { ascending: false })
      .range(offset, to);
    if (page.error) {
      logger.error("recipient snapshot batch failed", { code: page.error.code });
      throw new AppError("INTERNAL_ERROR", "Unable to snapshot matching contacts.");
    }
    const rawRows = (page.data ?? []) as Record<string, unknown>[];
    const batchDecisions = await evaluateCandidates(
      built.institutionId,
      filters.channel,
      rawRows.map(toCandidate),
      seen,
    );
    decisions.push(...batchDecisions);
    if (rawRows.length < RECIPIENT_SNAPSHOT_BATCH_SIZE) break;
  }
  return persistSnapshot({
    institutionId: built.institutionId,
    actorUserId: built.actorUserId,
    channel: filters.channel,
    filters,
    decisions,
    truncated: matching > RECIPIENT_SNAPSHOT_MAX,
  });
}

export async function revalidateCampaignRecipientSnapshot(snapshotId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  if (!UUID_RE.test(snapshotId)) {
    throw new AppError("VALIDATION_ERROR", "Invalid recipient snapshot.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data: snapshot, error } = await supabase
    .from("admission_communication_recipient_snapshots")
    .select("id, channel, institution_id")
    .eq("id", snapshotId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error) {
    if (snapshotTablesMissing(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Recipient snapshots need the QA migration 20261225120000 before they can be revalidated.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Unable to load the recipient snapshot.");
  }
  if (!snapshot) throw new AppError("FORBIDDEN", "Recipient snapshot was not found.");
  const { data: rows, error: rowsError } = await supabase
    .from("admission_communication_recipient_snapshot_rows")
    .select("lead_id")
    .eq("snapshot_id", snapshotId)
    .eq("institution_id", institutionId)
    .eq("eligible", true)
    .limit(RECIPIENT_SNAPSHOT_MAX);
  if (rowsError) throw new AppError("INTERNAL_ERROR", "Unable to load snapshot recipients.");
  const leadIds = (rows ?? []).map((row) => String(row.lead_id));
  return evaluateCampaignRecipientSelection({
    channel: snapshot.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL",
    leadIds,
  });
}

async function loadSnapshotLeadIds(snapshotId: string, institutionId: string): Promise<string[]> {
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_communication_recipient_snapshot_rows")
    .select("lead_id")
    .eq("snapshot_id", snapshotId)
    .eq("institution_id", institutionId)
    .limit(RECIPIENT_SNAPSHOT_MAX);
  if (error) {
    if (snapshotTablesMissing(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Recipient snapshots need the QA migration 20261225120000 before consent can be recorded for a large selection.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Unable to load snapshot recipients.");
  }
  return (data ?? []).map((row) => String(row.lead_id));
}

/**
 * Record verified marketing email consent for selected CRM contacts only.
 * Does not grant consent to the whole institution and does not override opt-out.
 */
export async function recordSelectedEmailMarketingConsent(input: {
  leadIds?: string[];
  snapshotId?: string | null;
  evidenceNote: string;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const actorUserId = ctx.session.user.id;
  if (!actorUserId) throw new AppError("UNAUTHENTICATED");
  const evidenceNote = String(input.evidenceNote ?? "").trim().slice(0, 400);
  if (evidenceNote.length < 8) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Record how consent was verified before saving it.",
    );
  }

  let leadIds = Array.from(new Set((input.leadIds ?? []).filter((id) => UUID_RE.test(id))));
  const snapshotId =
    typeof input.snapshotId === "string" && UUID_RE.test(input.snapshotId) ? input.snapshotId : "";
  if (snapshotId) {
    const supabase = await createAuthenticatedServerClient();
    const { data: snapshot, error } = await supabase
      .from("admission_communication_recipient_snapshots")
      .select("id, channel")
      .eq("id", snapshotId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (error || !snapshot) throw new AppError("FORBIDDEN", "Recipient snapshot was not found.");
    if (snapshot.channel !== "EMAIL") {
      throw new AppError("VALIDATION_ERROR", "Email consent can be recorded only for email selections.");
    }
    leadIds = await loadSnapshotLeadIds(snapshotId, institutionId);
  }
  if (leadIds.length === 0) {
    throw new AppError("VALIDATION_ERROR", "Select contacts before recording email consent.");
  }

  const evaluated = await evaluateCampaignRecipientSelection({ channel: "EMAIL", leadIds });
  const missingConsent = evaluated.decisions.filter(
    (row) => row.reason === "NO_CONSENT" && row.address,
  );
  if (missingConsent.length === 0) {
    return { recorded: 0, skipped: evaluated.decisions.length, ...evaluated };
  }

  let recorded = 0;
  for (const row of missingConsent) {
    await recordEmailConsent({
      institutionId,
      actorUserId,
      purpose: "MARKETING",
      status: "GRANTED",
      source: "STAFF_CAPTURE",
      email: row.address,
      leadId: row.leadId,
      evidenceRef: evidenceNote.slice(0, 500),
      auditNote: evidenceNote,
    });
    recorded += 1;
  }

  const refreshed = await evaluateCampaignRecipientSelection({ channel: "EMAIL", leadIds });
  return { recorded, skipped: evaluated.decisions.length - recorded, ...refreshed };
}
