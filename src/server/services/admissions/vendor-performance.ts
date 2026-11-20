import "server-only";

import { pct } from "@/lib/admissions/vendor-portal-status";
import {
  assertCanManageAdmissionsLeadOps,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  filterVisibleRows,
  loadActorScopeContext,
  selectWithOptionalScope,
} from "@/server/identity/service-scope";
import { resolveVendorPortalDateRange } from "@/server/services/admissions/vendor-portal/date-range";

export type VendorPerformanceRow = {
  vendorId: string;
  vendorCode: string;
  vendorName: string;
  totalLeads: number;
  uniqueLeads: number;
  duplicates: number;
  contacted: number;
  qualified: number;
  applications: number;
  selected: number;
  admissions: number;
  leadToApplicationPct: number;
  leadToAdmissionPct: number;
  duplicatePct: number;
  invalidPct: number;
  contactablePct: number;
  qualificationPct: number;
};

export async function getInternalVendorPerformanceReport(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  vendorIds?: string[] | null;
}) {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadOps(ctx.canManageLeadOps);
  const institutionId = ctx.session.user.institution_id;
  const range = resolveVendorPortalDateRange(input);
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);

  const vendorsRes = await selectWithOptionalScope((cols) => {
    let vendorsQuery = service
      .from("admission_vendors")
      .select(cols)
      .eq("institution_id", institutionId)
      .order("name", { ascending: true });
    if (input.vendorIds && input.vendorIds.length > 0) {
      vendorsQuery = vendorsQuery.in("id", input.vendorIds);
    }
    return vendorsQuery;
  }, "id, code, name, status");
  if (vendorsRes.error) throw vendorsRes.error;
  const vendors = await filterVisibleRows(
    (vendorsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );

  const rows: VendorPerformanceRow[] = [];

  for (const vendor of vendors) {
    const vendorId = String(vendor.id);
    const eventsRes = await selectWithOptionalScope((cols) => {
      let eventsQuery = service
        .from("admission_integration_intake_events")
        .select(cols)
        .eq("institution_id", institutionId)
        .eq("vendor_id", vendorId)
        .limit(5000);
      if (range.from) eventsQuery = eventsQuery.gte("received_at", range.from);
      if (range.to) eventsQuery = eventsQuery.lte("received_at", range.to);
      return eventsQuery;
    }, "id, result, needs_review, lead_id, existing_lead_id");
    const events = await filterVisibleRows(
      (eventsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
      scopeCtx,
      service,
    );

    const totalLeads = events.length;
    const duplicates = events.filter((e) => e.result === "DUPLICATE").length;
    const invalid = events.filter((e) => e.result === "INVALID").length;
    const uniqueLeadIds = [
      ...new Set(
        events
          .map((e) => (e.lead_id as string | null) ?? (e.existing_lead_id as string | null))
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    let contacted = 0;
    let qualified = 0;
    let applications = 0;
    let selected = 0;
    let admissions = 0;

    if (uniqueLeadIds.length > 0) {
      const leadsRes = await selectWithOptionalScope(
        (cols) =>
          service
            .from("admission_leads")
            .select(cols)
            .eq("institution_id", institutionId)
            .in("id", uniqueLeadIds),
        "id, status, converted_application_id",
      );
      const leads = await filterVisibleRows(
        (leadsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
        scopeCtx,
        service,
      );
      const appIds = leads
        .map((l) => l.converted_application_id as string | null)
        .filter((id): id is string => Boolean(id));
      for (const lead of leads) {
        if (lead.status === "CONTACTED" || lead.status === "FOLLOW_UP") contacted += 1;
        if (lead.status === "QUALIFIED" || lead.status === "CONVERTED") qualified += 1;
      }
      if (appIds.length > 0) {
        const appsRes = await selectWithOptionalScope(
          (cols) =>
            service
              .from("admission_applications")
              .select(cols)
              .eq("institution_id", institutionId)
              .in("id", appIds),
          "id",
        );
        const visibleAppIds = (
          await filterVisibleRows(
            (appsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
            scopeCtx,
            service,
          )
        ).map((row) => String(row.id));
        applications = visibleAppIds.length;
        if (visibleAppIds.length > 0) {
          const decisionsRes = await selectWithOptionalScope(
            (cols) =>
              service
                .from("admission_selection_decisions")
                .select(cols)
                .eq("institution_id", institutionId)
                .in("application_id", visibleAppIds),
            "application_id, decision",
          );
          const decisions = await filterVisibleRows(
            (decisionsRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
            scopeCtx,
            service,
          );
          selected = decisions.filter((d) => {
            const status = String(d.decision ?? "").toUpperCase();
            return status === "SELECTED";
          }).length;
          const confirmRes = await selectWithOptionalScope(
            (cols) =>
              service
                .from("admission_confirmations")
                .select(cols)
                .eq("institution_id", institutionId)
                .in("application_id", visibleAppIds)
                .eq("status", "CONFIRMED"),
            "id",
          );
          const confirmations = await filterVisibleRows(
            (confirmRes.data ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
            scopeCtx,
            service,
          );
          admissions = confirmations.length;
        }
      }
    }

    rows.push({
      vendorId,
      vendorCode: String(vendor.code),
      vendorName: String(vendor.name),
      totalLeads,
      uniqueLeads: uniqueLeadIds.length,
      duplicates,
      contacted,
      qualified,
      applications,
      selected,
      admissions,
      leadToApplicationPct: pct(applications, totalLeads),
      leadToAdmissionPct: pct(admissions, totalLeads),
      duplicatePct: pct(duplicates, totalLeads),
      invalidPct: pct(invalid, totalLeads),
      contactablePct: pct(contacted, totalLeads),
      qualificationPct: pct(qualified, totalLeads),
    });
  }

  return { range, rows };
}

export function vendorPerformanceToCsv(rows: VendorPerformanceRow[]): string {
  const header = [
    "Vendor",
    "Code",
    "Total Leads",
    "Unique Leads",
    "Duplicates",
    "Contacted",
    "Qualified",
    "Applications",
    "Selected",
    "Admissions",
    "Lead to Application %",
    "Lead to Admission %",
    "Duplicate %",
    "Invalid %",
    "Contactable %",
    "Qualification %",
  ].join(",");
  const lines = rows.map((r) =>
    [
      r.vendorName,
      r.vendorCode,
      r.totalLeads,
      r.uniqueLeads,
      r.duplicates,
      r.contacted,
      r.qualified,
      r.applications,
      r.selected,
      r.admissions,
      r.leadToApplicationPct,
      r.leadToAdmissionPct,
      r.duplicatePct,
      r.invalidPct,
      r.contactablePct,
      r.qualificationPct,
    ].join(","),
  );
  return [header, ...lines].join("\n");
}
