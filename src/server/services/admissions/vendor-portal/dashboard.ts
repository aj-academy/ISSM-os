import "server-only";

import { pct } from "@/lib/admissions/vendor-portal-status";
import {
  deriveVendorPortalSafeStatus,
} from "@/lib/admissions/vendor-portal-status";
import {
  requireVendorPortalUser,
  type VendorPortalContext,
} from "@/server/authz/vendor-portal";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { resolveVendorPortalDateRange } from "@/server/services/admissions/vendor-portal/date-range";
import { listVendorPortalLeads } from "@/server/services/admissions/vendor-portal/list-leads";
import type { VendorPortalKpis, VendorPortalLeadListItem } from "@/types/vendor-portal";

export async function getVendorPortalDashboard(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  ctx?: VendorPortalContext;
}) {
  const portal = input.ctx ?? (await requireVendorPortalUser());
  const range = resolveVendorPortalDateRange(input);
  const service = createServiceRoleClient();

  let query = service
    .from("admission_integration_intake_events")
    .select(
      "id, result, needs_review, lead_id, existing_lead_id, received_at, processed_at, receipt_code, form_or_campaign, normalized_payload, original_payload",
    )
    .eq("institution_id", portal.institutionId)
    .eq("vendor_id", portal.vendor.id)
    .order("received_at", { ascending: false })
    .limit(2000);

  if (range.from) query = query.gte("received_at", range.from);
  if (range.to) query = query.lte("received_at", range.to);

  const { data: events, error } = await query;
  if (error) throw error;

  const recent = await listVendorPortalLeads({
    page: 1,
    pageSize: 8,
    preset: range.preset,
    from: input.from,
    to: input.to,
    ctx: portal,
  });

  const leadIds = (events ?? [])
    .flatMap((e) => [e.lead_id as string | null, e.existing_lead_id as string | null])
    .filter((id): id is string => Boolean(id));

  const uniqueLeadIds = [...new Set(leadIds)];
  const leadStatusById = new Map<string, string>();
  const convertedAppByLead = new Map<string, string>();
  if (uniqueLeadIds.length > 0) {
    const { data: leads } = await service
      .from("admission_leads")
      .select("id, status, converted_application_id")
      .eq("institution_id", portal.institutionId)
      .in("id", uniqueLeadIds);
    for (const lead of leads ?? []) {
      leadStatusById.set(String(lead.id), String(lead.status));
      if (lead.converted_application_id) {
        convertedAppByLead.set(String(lead.id), String(lead.converted_application_id));
      }
    }
  }

  const appIds = [...convertedAppByLead.values()];
  const appStatusById = new Map<string, string>();
  const confirmedApps = new Set<string>();
  if (appIds.length > 0) {
    const { data: apps } = await service
      .from("admission_applications")
      .select("id, status")
      .eq("institution_id", portal.institutionId)
      .in("id", appIds);
    for (const app of apps ?? []) {
      appStatusById.set(String(app.id), String(app.status));
    }
    const { data: confirmations } = await service
      .from("admission_confirmations")
      .select("application_id, status")
      .eq("institution_id", portal.institutionId)
      .in("application_id", appIds)
      .eq("status", "CONFIRMED");
    for (const row of confirmations ?? []) {
      confirmedApps.add(String(row.application_id));
    }
  }

  let accepted = 0;
  let duplicates = 0;
  let needsReview = 0;
  let contacted = 0;
  let qualified = 0;
  let applications = 0;
  let admissions = 0;
  const programmeCounts = new Map<string, number>();

  for (const event of events ?? []) {
    const leadId =
      (event.lead_id as string | null) ?? (event.existing_lead_id as string | null);
    const leadStatus = leadId ? leadStatusById.get(leadId) ?? null : null;
    const appId = leadId ? convertedAppByLead.get(leadId) : undefined;
    const appStatus = appId ? appStatusById.get(appId) ?? null : null;
    const confirmationStatus = appId && confirmedApps.has(appId) ? "CONFIRMED" : null;

    const status = deriveVendorPortalSafeStatus({
      intakeResult: (event.result as string) ?? null,
      needsReview: event.needs_review === true,
      leadStatus,
      applicationStatus: appStatus,
      confirmationStatus,
      hasApplication: Boolean(appId),
    });

    if (event.result === "CREATED" || event.result === "SUCCESS_BATCH") accepted += 1;
    if (event.result === "DUPLICATE" || status === "DUPLICATE") duplicates += 1;
    if (event.needs_review === true || event.result === "AMBIGUOUS_DUPLICATE") needsReview += 1;
    if (status === "CONTACTED") contacted += 1;
    if (status === "QUALIFIED" || status === "APPLICATION_STARTED" || status === "APPLICATION_SUBMITTED" || status === "SELECTED" || status === "ADMITTED") {
      if (leadStatus === "QUALIFIED" || leadStatus === "CONVERTED" || status === "QUALIFIED") {
        qualified += 1;
      }
    }
    if (appId) applications += 1;
    if (confirmationStatus === "CONFIRMED") admissions += 1;

    const payload =
      (event.normalized_payload as Record<string, unknown> | null) ??
      (event.original_payload as Record<string, unknown> | null);
    const programme =
      (typeof payload?.programmeCode === "string" && payload.programmeCode) ||
      (typeof payload?.programme_code === "string" && payload.programme_code) ||
      "Unspecified";
    programmeCounts.set(programme, (programmeCounts.get(programme) ?? 0) + 1);
  }

  // Recompute contacted/qualified from lead statuses for accuracy
  contacted = 0;
  qualified = 0;
  for (const status of leadStatusById.values()) {
    if (status === "CONTACTED" || status === "FOLLOW_UP") contacted += 1;
    if (status === "QUALIFIED" || status === "CONVERTED") qualified += 1;
  }

  const totalLeads = events?.length ?? 0;
  const kpis: VendorPortalKpis = {
    totalLeads,
    accepted,
    duplicates,
    needsReview,
    contacted,
    qualified,
    applications,
    admissions,
    leadToApplicationPct: pct(applications, totalLeads),
    leadToAdmissionPct: pct(admissions, totalLeads),
  };

  const programmeBreakdown = [...programmeCounts.entries()]
    .map(([programme, count]) => ({ programme, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 12);

  const recentStatusChanges: VendorPortalLeadListItem[] = recent.items.slice(0, 8);

  return {
    vendor: portal.vendor,
    range,
    kpis,
    recentSubmissions: recent.items,
    recentStatusChanges,
    programmeBreakdown,
  };
}
