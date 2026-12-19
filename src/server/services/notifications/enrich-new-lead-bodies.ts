import "server-only";

import {
  buildLeadContributionAttribution,
  formatNewLeadReceivedNotificationBody,
  resolveLeadSourceDisplayLabel,
} from "@/lib/admissions/lead-contribution-attribution";
import { resolveNotificationTemplate } from "@/lib/notifications/v1-config";
import { admissionLeadSourceLabel } from "@/types/admissions";
import type { NotificationItemV1 } from "@/types/notifications";
import { createServiceRoleClient } from "@/server/db/service-role-client";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

function needsNewLeadBodyEnrichment(item: NotificationItemV1): boolean {
  if (item.eventType !== "NEW_LEAD_RECEIVED" || !item.targetId) return false;
  const body = String(item.bodyText ?? "");
  if (body.includes("Added BY -")) return false;
  const stale = resolveNotificationTemplate("NEW_LEAD_RECEIVED").body;
  return body === stale || body.includes("A new admissions lead has been received");
}

/**
 * Rebuilds Added BY / Source copy for NEW_LEAD_RECEIVED rows still on the old static template.
 * Used on inbox read so existing unread cards update without a DB backfill.
 */
export async function enrichNewLeadNotificationBodies(
  institutionId: string,
  items: NotificationItemV1[],
  service: ServiceClient = createServiceRoleClient(),
): Promise<NotificationItemV1[]> {
  const stale = items.filter(needsNewLeadBodyEnrichment);
  if (stale.length === 0) return items;

  const leadIds = [...new Set(stale.map((item) => String(item.targetId)))];
  let leadRows: Array<Record<string, unknown>> = [];
  try {
    const full = await service
      .from("admission_leads")
      .select(
        "id, source, external_provider, external_form_or_campaign, primary_source_id, created_by",
      )
      .eq("institution_id", institutionId)
      .in("id", leadIds);
    if (full.error) {
      const slim = await service
        .from("admission_leads")
        .select("id, source, external_provider, external_form_or_campaign, created_by")
        .eq("institution_id", institutionId)
        .in("id", leadIds);
      leadRows = (slim.data ?? []) as Array<Record<string, unknown>>;
    } else {
      leadRows = (full.data ?? []) as Array<Record<string, unknown>>;
    }
  } catch {
    return items;
  }
  if (leadRows.length === 0) return items;

  const leadById = new Map(leadRows.map((row) => [String(row.id), row]));
  const createdByIds = [
    ...new Set(
      leadRows
        .map((row) => (typeof row.created_by === "string" ? row.created_by : null))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const primarySourceIds = [
    ...new Set(
      leadRows
        .map((row) => (typeof row.primary_source_id === "string" ? row.primary_source_id : null))
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const [usersRes, sourcesRes] = await Promise.all([
    createdByIds.length > 0
      ? service.from("users").select("id, full_name, email").in("id", createdByIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
    primarySourceIds.length > 0
      ? service
          .from("admission_lead_sources")
          .select("id, code, name, category")
          .eq("institution_id", institutionId)
          .in("id", primarySourceIds)
      : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
  ]);

  const nameByUserId = new Map<string, string>();
  for (const row of usersRes.data ?? []) {
    const id = String((row as { id?: string }).id ?? "");
    const fullName = String((row as { full_name?: string | null }).full_name ?? "").trim();
    const email = String((row as { email?: string | null }).email ?? "").trim();
    if (id) nameByUserId.set(id, fullName || email || "");
  }

  const sourceById = new Map<string, { code?: string | null; name?: string | null; category?: string | null }>();
  for (const row of sourcesRes.data ?? []) {
    const id = String((row as { id?: string }).id ?? "");
    if (id) sourceById.set(id, row as { code?: string | null; name?: string | null; category?: string | null });
  }

  return items.map((item) => {
    if (!needsNewLeadBodyEnrichment(item) || !item.targetId) return item;
    const lead = leadById.get(String(item.targetId));
    if (!lead) return item;

    const createdBy = typeof lead.created_by === "string" ? lead.created_by : null;
    const createdByName = createdBy ? nameByUserId.get(createdBy) || null : null;
    const primarySourceId =
      typeof lead.primary_source_id === "string" ? lead.primary_source_id : null;
    const primarySource = primarySourceId ? sourceById.get(primarySourceId) : null;
    const sourceCode = lead.source ? String(lead.source) : null;
    const sourceLabel = admissionLeadSourceLabel(sourceCode);
    const attribution = buildLeadContributionAttribution({
      createdBy,
      createdByName,
      externalProvider: lead.external_provider ? String(lead.external_provider) : null,
      externalFormOrCampaign: lead.external_form_or_campaign
        ? String(lead.external_form_or_campaign)
        : null,
      primarySourceName: primarySource?.name ? String(primarySource.name) : null,
      primarySourceCategory: primarySource?.category ? String(primarySource.category) : null,
      primarySourceCode: primarySource?.code ? String(primarySource.code) : null,
      source: sourceCode,
      sourceLabel,
    });
    const displaySource = resolveLeadSourceDisplayLabel({
      externalProvider: lead.external_provider ? String(lead.external_provider) : null,
      primarySourceName: primarySource?.name ? String(primarySource.name) : null,
      primarySourceCategory: primarySource?.category ? String(primarySource.category) : null,
      source: sourceCode,
      sourceLabel,
      fallbackSourceVendorLabel: attribution.sourceVendorLabel,
    });
    const addedByLabel = createdByName?.trim() || displaySource || attribution.addedByLabel;

    return {
      ...item,
      bodyText: formatNewLeadReceivedNotificationBody({
        addedByLabel,
        sourceLabel: displaySource,
      }),
    };
  });
}
