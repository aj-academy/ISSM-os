import "server-only";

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

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const { count: leadsThisMonth, error: monthError } = await service
    .from("admission_integration_intake_events")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", portal.institutionId)
    .eq("vendor_id", portal.vendor.id)
    .gte("received_at", monthStart.toISOString())
    .lte("received_at", now.toISOString());
  if (monthError) throw monthError;

  const recent = await listVendorPortalLeads({
    page: 1,
    pageSize: 8,
    preset: range.preset,
    from: input.from,
    to: input.to,
    excludeDuplicates: true,
    ctx: portal,
  });

  const leadIds = (events ?? [])
    .flatMap((e) => [e.lead_id as string | null, e.existing_lead_id as string | null])
    .filter((id): id is string => Boolean(id));

  const uniqueLeadIds = [...new Set(leadIds)];
  const convertedAppByLead = new Map<string, string>();
  if (uniqueLeadIds.length > 0) {
    const { data: leads } = await service
      .from("admission_leads")
      .select("id, converted_application_id")
      .eq("institution_id", portal.institutionId)
      .in("id", uniqueLeadIds);
    for (const lead of leads ?? []) {
      if (lead.converted_application_id) {
        convertedAppByLead.set(String(lead.id), String(lead.converted_application_id));
      }
    }
  }

  const appIds = [...convertedAppByLead.values()];
  const confirmedApps = new Set<string>();
  if (appIds.length > 0) {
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

  let admissionsConfirmed = 0;

  for (const event of events ?? []) {
    const leadId =
      (event.lead_id as string | null) ?? (event.existing_lead_id as string | null);
    const appId = leadId ? convertedAppByLead.get(leadId) : undefined;
    if (appId && confirmedApps.has(appId)) admissionsConfirmed += 1;
  }

  const totalLeads = events?.length ?? 0;
  const duplicates = (events ?? []).filter((e) => e.result === "DUPLICATE").length;

  const kpis: VendorPortalKpis = {
    totalLeads,
    duplicates,
    admissionsConfirmed,
    leadsThisMonth: leadsThisMonth ?? 0,
    accepted: 0,
    needsReview: 0,
    contacted: 0,
    qualified: 0,
    applications: 0,
    admissions: admissionsConfirmed,
    leadToApplicationPct: 0,
    leadToAdmissionPct: 0,
  };

  const recentStatusChanges: VendorPortalLeadListItem[] = recent.items.slice(0, 8);

  return {
    vendor: portal.vendor,
    range,
    kpis,
    recentSubmissions: recent.items,
    recentStatusChanges,
    programmeBreakdown: [] as Array<{ programme: string; count: number }>,
  };
}
