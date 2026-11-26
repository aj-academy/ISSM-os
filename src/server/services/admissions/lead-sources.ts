/**
 * Institution-scoped Lead Source catalogue + attribution history.
 * Primary acquisition = first valid source; later vendors append attributions.
 */
import { cache } from "react";
import { AppError } from "@/lib/errors/app-error";
import { zodFieldErrors } from "@/lib/validation/admissions";
import { assertCanManageAdmissionsLeadSources } from "@/lib/admissions/access";
import {
  ADMISSION_LEAD_SOURCE_CATEGORIES,
  type AdmissionLeadSourceAttributionView,
  type AdmissionLeadSourceRow,
} from "@/lib/admissions/lead-source-catalogue";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  requireAdmissionsUser,
  type AdmissionsAccessContext,
} from "@/server/authz/admissions";
import { writeAuditLog } from "@/server/audit/write-audit";
import type { RoleCode } from "@/types/roles";
import { z } from "zod";

export {
  ADMISSION_LEAD_SOURCE_CATEGORIES,
  ADMISSION_LEAD_SOURCE_CATEGORY_LABELS,
  type AdmissionLeadSourceAttributionView,
  type AdmissionLeadSourceCategory,
  type AdmissionLeadSourceRow,
} from "@/lib/admissions/lead-source-catalogue";

export type AdmissionLeadSourceAttributionRow = AdmissionLeadSourceAttributionView;

const sourceInputSchema = z
  .object({
    name: z.string().trim().min(1, "Source name is required.").max(120),
    category: z.enum(ADMISSION_LEAD_SOURCE_CATEGORIES),
    code: z.string().trim().max(64).optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function normalizeSourceCode(value: string) {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
}

function normalizeSourceName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

async function audit(
  session: AdmissionsAccessContext["session"],
  action: string,
  entityId: string,
  after?: Record<string, unknown> | null,
) {
  await writeAuditLog({
    institutionId: session.user.institution_id,
    actorUserId: session.user.id,
    actorRole: (session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action,
    entityType: "ADMISSION_LEAD_SOURCE",
    entityId,
    after,
  });
}

const listLeadSourcesInternal = cache(
  async (institutionId: string, activeOnly: boolean): Promise<AdmissionLeadSourceRow[]> => {
    const supabase = await createAuthenticatedServerClient();
    let query = supabase
      .from("admission_lead_sources")
      .select("*")
      .eq("institution_id", institutionId)
      .order("name", { ascending: true });
    if (activeOnly) query = query.eq("is_active", true);
    const { data, error } = await query;
    if (error) throw new AppError("INTERNAL_ERROR");
    return (data ?? []) as AdmissionLeadSourceRow[];
  },
);

export async function listLeadSources(options: { activeOnly?: boolean } = {}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  return listLeadSourcesInternal(ctx.session.user.institution_id, Boolean(options.activeOnly));
}

export async function createLeadSource(input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadSources(ctx.canManageLeadSources);
  const parsed = sourceInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const name = normalizeSourceName(parsed.data.name);
  const code = normalizeSourceCode(parsed.data.code || name);
  if (!code) throw new AppError("VALIDATION_ERROR", "Source code is required.");

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_sources")
    .insert({
      institution_id: ctx.session.user.institution_id,
      code,
      name,
      category: parsed.data.category,
      is_active: parsed.data.isActive ?? true,
      is_system: false,
      created_by: ctx.session.user.id,
      updated_by: ctx.session.user.id,
    })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A source with this name or code already exists.");
    }
    throw new AppError("INTERNAL_ERROR");
  }
  await audit(ctx.session, "LEAD_SOURCE_CREATED", data.id, {
    code: data.code,
    name: data.name,
    category: data.category,
  });
  return data as AdmissionLeadSourceRow;
}

export async function updateLeadSource(id: string, input: unknown) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadSources(ctx.canManageLeadSources);
  const parsed = sourceInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError("VALIDATION_ERROR", "Please check the submitted information.", {
      fieldErrors: zodFieldErrors(parsed.error),
    });
  }
  const name = normalizeSourceName(parsed.data.name);
  const supabase = await createAuthenticatedServerClient();
  const patch: Record<string, unknown> = {
    name,
    category: parsed.data.category,
    updated_by: ctx.session.user.id,
  };
  if (typeof parsed.data.isActive === "boolean") patch.is_active = parsed.data.isActive;
  if (parsed.data.code) patch.code = normalizeSourceCode(parsed.data.code);

  const { data, error } = await supabase
    .from("admission_lead_sources")
    .update(patch)
    .eq("id", id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") {
      throw new AppError("CONFLICT", "A source with this name or code already exists.");
    }
    throw new AppError("INTERNAL_ERROR");
  }
  if (!data) throw new AppError("NOT_FOUND", "Lead source was not found.");
  await audit(ctx.session, "LEAD_SOURCE_UPDATED", data.id, {
    code: data.code,
    name: data.name,
    category: data.category,
    is_active: data.is_active,
  });
  return data as AdmissionLeadSourceRow;
}

export async function setLeadSourceActive(id: string, isActive: boolean) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadSources(ctx.canManageLeadSources);
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_sources")
    .update({ is_active: isActive, updated_by: ctx.session.user.id })
    .eq("id", id)
    .eq("institution_id", ctx.session.user.institution_id)
    .select("*")
    .single();
  if (error) throw new AppError("INTERNAL_ERROR");
  if (!data) throw new AppError("NOT_FOUND", "Lead source was not found.");
  await audit(ctx.session, isActive ? "LEAD_SOURCE_ACTIVATED" : "LEAD_SOURCE_DEACTIVATED", data.id, {
    is_active: isActive,
  });
  return data as AdmissionLeadSourceRow;
}

export async function resolveSourceByCodeOrId(options: {
  institutionId: string;
  sourceId?: string | null;
  sourceCode?: string | null;
  /** When true, only active sources resolve for new capture. */
  activeOnly?: boolean;
}) {
  // Service role: intake/import/webhook paths have no cookie session.
  const supabase = createServiceRoleClient();
  if (options.sourceId) {
    let q = supabase
      .from("admission_lead_sources")
      .select("*")
      .eq("institution_id", options.institutionId)
      .eq("id", options.sourceId);
    if (options.activeOnly) q = q.eq("is_active", true);
    const { data, error } = await q.maybeSingle();
    if (error) throw new AppError("INTERNAL_ERROR");
    return (data as AdmissionLeadSourceRow | null) ?? null;
  }
  const code = normalizeSourceCode(options.sourceCode ?? "");
  if (!code) return null;
  let q = supabase
    .from("admission_lead_sources")
    .select("*")
    .eq("institution_id", options.institutionId)
    .ilike("code", code);
  if (options.activeOnly) q = q.eq("is_active", true);
  const { data, error } = await q.maybeSingle();
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data as AdmissionLeadSourceRow | null) ?? null;
}

/**
 * Records (or refreshes) a source attribution for a lead.
 * First attribution for a lead becomes primary and syncs admission_leads.source / primary_source_id.
 * Subsequent different sources append history without overwriting primary.
 */
export async function recordLeadSourceAttribution(input: {
  institutionId: string;
  leadId: string;
  sourceId: string;
  origin: "MANUAL" | "IMPORT" | "WEBSITE" | "INTEGRATION" | "APPLICATION" | "OTHER";
  importBatchId?: string | null;
  intakeEventId?: string | null;
  formOrCampaign?: string | null;
  externalReference?: string | null;
  capturedByUserId?: string | null;
  seenAt?: string | null;
}): Promise<{ attributionId: string; isPrimary: boolean; created: boolean }> {
  requireConfigured();
  // Service role: intake/import/webhook attribution must not depend on cookies.
  const supabase = createServiceRoleClient();
  const seenAt = input.seenAt ?? new Date().toISOString();

  const { data: existing, error: existingError } = await supabase
    .from("admission_lead_source_attributions")
    .select("id, is_primary, last_seen_at")
    .eq("institution_id", input.institutionId)
    .eq("lead_id", input.leadId)
    .eq("source_id", input.sourceId)
    .maybeSingle();
  if (existingError) {
    logger.error("recordLeadSourceAttribution select failed", { code: existingError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  if (existing) {
    const { error: touchError } = await supabase
      .from("admission_lead_source_attributions")
      .update({
        last_seen_at: seenAt,
        form_or_campaign: input.formOrCampaign ?? null,
        import_batch_id: input.importBatchId ?? null,
        intake_event_id: input.intakeEventId ?? null,
        external_reference: input.externalReference ?? null,
      })
      .eq("id", existing.id)
      .eq("institution_id", input.institutionId);
    if (touchError) {
      logger.error("recordLeadSourceAttribution touch failed", { code: touchError.code });
      throw new AppError("INTERNAL_ERROR");
    }
    return { attributionId: existing.id as string, isPrimary: Boolean(existing.is_primary), created: false };
  }

  const { data: primaryExisting, error: primaryError } = await supabase
    .from("admission_lead_source_attributions")
    .select("id")
    .eq("institution_id", input.institutionId)
    .eq("lead_id", input.leadId)
    .eq("is_primary", true)
    .maybeSingle();
  if (primaryError) {
    logger.error("recordLeadSourceAttribution primary lookup failed", { code: primaryError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  const isPrimary = !primaryExisting;
  const { data: inserted, error: insertError } = await supabase
    .from("admission_lead_source_attributions")
    .insert({
      institution_id: input.institutionId,
      lead_id: input.leadId,
      source_id: input.sourceId,
      origin: input.origin,
      is_primary: isPrimary,
      first_seen_at: seenAt,
      last_seen_at: seenAt,
      captured_by_user_id: input.capturedByUserId ?? null,
      import_batch_id: input.importBatchId ?? null,
      intake_event_id: input.intakeEventId ?? null,
      form_or_campaign: input.formOrCampaign ?? null,
      external_reference: input.externalReference ?? null,
    })
    .select("id")
    .single();
  if (insertError) {
    logger.error("recordLeadSourceAttribution insert failed", { code: insertError.code });
    throw new AppError("INTERNAL_ERROR");
  }

  if (isPrimary) {
    const source = await resolveSourceByCodeOrId({
      institutionId: input.institutionId,
      sourceId: input.sourceId,
    });
    if (source) {
      const { error: leadError } = await supabase
        .from("admission_leads")
        .update({
          primary_source_id: source.id,
          source: source.code,
        })
        .eq("id", input.leadId)
        .eq("institution_id", input.institutionId);
      if (leadError) {
        logger.error("recordLeadSourceAttribution lead primary sync failed", {
          code: leadError.code,
        });
        throw new AppError("INTERNAL_ERROR");
      }
    }
  }

  return { attributionId: inserted.id as string, isPrimary, created: true };
}

export async function listLeadSourceAttributions(leadId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_source_attributions")
    .select(
      "id, institution_id, lead_id, source_id, origin, is_primary, first_seen_at, last_seen_at, import_batch_id, form_or_campaign, admission_lead_sources ( code, name )",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("lead_id", leadId)
    .order("first_seen_at", { ascending: true });
  if (error) throw new AppError("INTERNAL_ERROR");
  return (data ?? []).map((row) => {
    const source = Array.isArray(row.admission_lead_sources)
      ? row.admission_lead_sources[0]
      : row.admission_lead_sources;
    return {
      id: row.id as string,
      institution_id: row.institution_id as string,
      lead_id: row.lead_id as string,
      source_id: row.source_id as string,
      origin: row.origin as string,
      is_primary: Boolean(row.is_primary),
      first_seen_at: row.first_seen_at as string,
      last_seen_at: row.last_seen_at as string,
      import_batch_id: (row.import_batch_id as string | null) ?? null,
      form_or_campaign: (row.form_or_campaign as string | null) ?? null,
      source_code: (source as { code?: string } | null)?.code ?? null,
      source_name: (source as { name?: string } | null)?.name ?? null,
    };
  });
}

export async function changeLeadPrimarySource(input: {
  leadId: string;
  newSourceId: string;
  reason: string;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadSources(ctx.canManageLeadSources);
  const reason = input.reason.trim();
  if (reason.length < 3) {
    throw new AppError("VALIDATION_ERROR", "A reason is required to change the primary source.");
  }

  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id, primary_source_id, source")
    .eq("id", input.leadId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");

  const newSource = await resolveSourceByCodeOrId({
    institutionId,
    sourceId: input.newSourceId,
  });
  if (!newSource) throw new AppError("VALIDATION_ERROR", "Select a valid source.");

  const oldSourceId = (lead.primary_source_id as string | null) ?? null;
  if (oldSourceId === newSource.id) {
    return { leadId: lead.id as string, sourceId: newSource.id };
  }

  await recordLeadSourceAttribution({
    institutionId,
    leadId: input.leadId,
    sourceId: newSource.id,
    origin: "OTHER",
    capturedByUserId: ctx.session.user.id,
  });

  if (oldSourceId) {
    await supabase
      .from("admission_lead_source_attributions")
      .update({ is_primary: false })
      .eq("institution_id", institutionId)
      .eq("lead_id", input.leadId)
      .eq("source_id", oldSourceId);
  }
  await supabase
    .from("admission_lead_source_attributions")
    .update({ is_primary: true })
    .eq("institution_id", institutionId)
    .eq("lead_id", input.leadId)
    .eq("source_id", newSource.id);

  const { error: updateError } = await supabase
    .from("admission_leads")
    .update({
      primary_source_id: newSource.id,
      source: newSource.code,
      updated_by: ctx.session.user.id,
    })
    .eq("id", input.leadId)
    .eq("institution_id", institutionId);
  if (updateError) throw new AppError("INTERNAL_ERROR");

  await supabase.from("admission_lead_primary_source_changes").insert({
    institution_id: institutionId,
    lead_id: input.leadId,
    old_source_id: oldSourceId,
    new_source_id: newSource.id,
    reason,
    changed_by: ctx.session.user.id,
  });

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "LEAD_PRIMARY_SOURCE_CHANGED",
    entityType: "ADMISSION_LEAD",
    entityId: input.leadId,
    after: {
      old_source_id: oldSourceId,
      new_source_id: newSource.id,
      new_source_code: newSource.code,
      reason,
    },
  });

  return { leadId: input.leadId, sourceId: newSource.id };
}

/**
 * Sets closing / conversion source for a lead.
 * Does NOT rewrite primary acquisition. Options should come from known history
 * unless an authorised source manager explicitly selects another catalogue source.
 */
export async function setLeadClosingSource(input: {
  leadId: string;
  sourceId: string;
  note?: string;
  allowOutsideHistory?: boolean;
}) {
  requireConfigured();
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadSources(ctx.canManageLeadSources);
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();

  const { data: lead, error: leadError } = await supabase
    .from("admission_leads")
    .select("id, closing_source_id")
    .eq("id", input.leadId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (leadError) throw new AppError("INTERNAL_ERROR");
  if (!lead) throw new AppError("NOT_FOUND", "Lead was not found.");

  const source = await resolveSourceByCodeOrId({
    institutionId,
    sourceId: input.sourceId,
  });
  if (!source) throw new AppError("VALIDATION_ERROR", "Select a valid closing source.");

  if (!input.allowOutsideHistory) {
    const { data: history, error: historyError } = await supabase
      .from("admission_lead_source_attributions")
      .select("source_id")
      .eq("institution_id", institutionId)
      .eq("lead_id", input.leadId)
      .eq("source_id", source.id)
      .maybeSingle();
    if (historyError) throw new AppError("INTERNAL_ERROR");
    if (!history) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Closing source must be selected from this lead's known source history.",
      );
    }
  }

  const previousSourceId = (lead.closing_source_id as string | null) ?? null;
  if (previousSourceId === source.id) {
    return { leadId: input.leadId, sourceId: source.id };
  }

  const setAt = new Date().toISOString();
  const { error: updateError } = await supabase
    .from("admission_leads")
    .update({
      closing_source_id: source.id,
      closing_source_set_by: ctx.session.user.id,
      closing_source_set_at: setAt,
      closing_source_note: input.note?.trim() || null,
      updated_by: ctx.session.user.id,
    })
    .eq("id", input.leadId)
    .eq("institution_id", institutionId);
  if (updateError) throw new AppError("INTERNAL_ERROR");

  await supabase.from("admission_lead_closing_source_changes").insert({
    institution_id: institutionId,
    lead_id: input.leadId,
    previous_source_id: previousSourceId,
    new_source_id: source.id,
    note: input.note?.trim() || null,
    set_by: ctx.session.user.id,
    set_at: setAt,
  });

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "LEAD_CLOSING_SOURCE_SET",
    entityType: "ADMISSION_LEAD",
    entityId: input.leadId,
    after: {
      previous_source_id: previousSourceId,
      new_source_id: source.id,
      new_source_code: source.code,
      note: input.note?.trim() || null,
    },
  });

  return { leadId: input.leadId, sourceId: source.id };
}

/**
 * Compact extras for Leads list Source column (+N and tooltip labels).
 * Primary remains `admission_leads.source` / catalogue label on the row.
 */
export async function listLeadSourceAttributionExtrasForLeads(leadIds: string[]) {
  requireConfigured();
  const uniqueIds = [...new Set(leadIds.filter(Boolean))];
  if (uniqueIds.length === 0) {
    return {} as Record<string, { additionalCount: number; additionalLabels: string[] }>;
  }
  const ctx = await requireAdmissionsUser();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_lead_source_attributions")
    .select(
      "lead_id, is_primary, admission_lead_sources ( code, name )",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .in("lead_id", uniqueIds)
    .order("first_seen_at", { ascending: true });
  if (error) throw new AppError("INTERNAL_ERROR");

  const map: Record<string, { additionalCount: number; additionalLabels: string[] }> = {};
  for (const row of data ?? []) {
    const leadId = row.lead_id as string;
    if (row.is_primary) continue;
    const source = Array.isArray(row.admission_lead_sources)
      ? row.admission_lead_sources[0]
      : row.admission_lead_sources;
    const label =
      (source as { name?: string } | null)?.name ??
      (source as { code?: string } | null)?.code ??
      "Additional source";
    if (!map[leadId]) {
      map[leadId] = { additionalCount: 0, additionalLabels: [] };
    }
    map[leadId].additionalCount += 1;
    map[leadId].additionalLabels.push(label);
  }
  return map;
}
