import "server-only";

import {
  requireVendorPortalUser,
  type VendorPortalContext,
} from "@/server/authz/vendor-portal";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  filterVisibleRows,
  loadActorScopeContext,
  selectWithOptionalScope,
} from "@/server/identity/service-scope";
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
  const scopeCtx = await loadActorScopeContext(portal.session.user.id, service);

  const eventRes = await selectWithOptionalScope((cols) => {
    let query = service
      .from("admission_integration_intake_events")
      .select(cols)
      .eq("institution_id", portal.institutionId)
      .eq("vendor_id", portal.vendor.id)
      .order("received_at", { ascending: false })
      .limit(2000);
    if (range.from) query = query.gte("received_at", range.from);
    if (range.to) query = query.lte("received_at", range.to);
    return query;
  }, "id, result, needs_review, lead_id, existing_lead_id, received_at, processed_at, receipt_code, form_or_campaign, normalized_payload, original_payload");
  if (eventRes.error) throw eventRes.error;
  const visibleEvents = await filterVisibleRows(
    (eventRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );

  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthRes = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_integration_intake_events")
        .select(cols)
        .eq("institution_id", portal.institutionId)
        .eq("vendor_id", portal.vendor.id)
        .gte("received_at", monthStart.toISOString())
        .lte("received_at", now.toISOString())
        .limit(5000),
    "id",
  );
  if (monthRes.error) throw monthRes.error;
  const visibleMonthEvents = await filterVisibleRows(
    (monthRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );
  const leadsThisMonth = visibleMonthEvents.length;

  const recent = await listVendorPortalLeads({
    page: 1,
    pageSize: 8,
    preset: range.preset,
    from: input.from,
    to: input.to,
    excludeDuplicates: true,
    ctx: portal,
  });

  const leadIds = visibleEvents
    .flatMap((e) => [e.lead_id as string | null, e.existing_lead_id as string | null])
    .filter((id): id is string => Boolean(id));

  const uniqueLeadIds = [...new Set(leadIds)];
  const convertedAppByLead = new Map<string, string>();
  if (uniqueLeadIds.length > 0) {
    const leadsRes = await selectWithOptionalScope(
      (cols) =>
        service
          .from("admission_leads")
          .select(cols)
          .eq("institution_id", portal.institutionId)
          .in("id", uniqueLeadIds),
      "id, converted_application_id",
    );
    const visibleLeads = await filterVisibleRows(
      (leadsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
      scopeCtx,
      service,
    );
    for (const lead of visibleLeads) {
      if (lead.converted_application_id) {
        convertedAppByLead.set(String(lead.id), String(lead.converted_application_id));
      }
    }
  }

  const appIds = [...convertedAppByLead.values()];
  const confirmedApps = new Set<string>();
  if (appIds.length > 0) {
    const confirmRes = await selectWithOptionalScope(
      (cols) =>
        service
          .from("admission_confirmations")
          .select(cols)
          .eq("institution_id", portal.institutionId)
          .in("application_id", appIds)
          .eq("status", "CONFIRMED"),
      "application_id, status",
    );
    const visibleConfirmations = await filterVisibleRows(
      (confirmRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
      scopeCtx,
      service,
    );
    for (const row of visibleConfirmations) {
      confirmedApps.add(String(row.application_id));
    }
  }

  let admissionsConfirmed = 0;

  for (const event of visibleEvents) {
    const leadId =
      (event.lead_id as string | null) ?? (event.existing_lead_id as string | null);
    const appId = leadId ? convertedAppByLead.get(leadId) : undefined;
    if (appId && confirmedApps.has(appId)) admissionsConfirmed += 1;
  }

  const totalLeads = visibleEvents.length;
  const duplicates = visibleEvents.filter((e) => e.result === "DUPLICATE").length;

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
