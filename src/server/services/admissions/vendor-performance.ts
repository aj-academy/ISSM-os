import "server-only";

import { pct } from "@/lib/admissions/vendor-portal-status";
import {
  assertCanManageAdmissionsLeadOps,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { createServiceRoleClient } from "@/server/db/service-role-client";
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

  let vendorsQuery = service
    .from("admission_vendors")
    .select("id, code, name, status")
    .eq("institution_id", institutionId)
    .order("name", { ascending: true });
  if (input.vendorIds && input.vendorIds.length > 0) {
    vendorsQuery = vendorsQuery.in("id", input.vendorIds);
  }
  const { data: vendors, error: vendorsError } = await vendorsQuery;
  if (vendorsError) throw vendorsError;

  const rows: VendorPerformanceRow[] = [];

  for (const vendor of vendors ?? []) {
    const vendorId = String(vendor.id);
    let eventsQuery = service
      .from("admission_integration_intake_events")
      .select("id, result, needs_review, lead_id, existing_lead_id")
      .eq("institution_id", institutionId)
      .eq("vendor_id", vendorId)
      .limit(5000);
    if (range.from) eventsQuery = eventsQuery.gte("received_at", range.from);
    if (range.to) eventsQuery = eventsQuery.lte("received_at", range.to);
    const { data: events } = await eventsQuery;

    const totalLeads = events?.length ?? 0;
    const duplicates = (events ?? []).filter((e) => e.result === "DUPLICATE").length;
    const invalid = (events ?? []).filter((e) => e.result === "INVALID").length;
    const uniqueLeadIds = [
      ...new Set(
        (events ?? [])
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
      const { data: leads } = await service
        .from("admission_leads")
        .select("id, status, converted_application_id")
        .eq("institution_id", institutionId)
        .in("id", uniqueLeadIds);
      const appIds = (leads ?? [])
        .map((l) => l.converted_application_id as string | null)
        .filter((id): id is string => Boolean(id));
      applications = appIds.length;
      for (const lead of leads ?? []) {
        if (lead.status === "CONTACTED" || lead.status === "FOLLOW_UP") contacted += 1;
        if (lead.status === "QUALIFIED" || lead.status === "CONVERTED") qualified += 1;
      }
      if (appIds.length > 0) {
        const { data: decisions } = await service
          .from("admission_selection_decisions")
          .select("application_id, decision")
          .eq("institution_id", institutionId)
          .in("application_id", appIds);
        selected = (decisions ?? []).filter((d) => {
          const status = String(d.decision ?? "").toUpperCase();
          return status === "SELECTED";
        }).length;
        const { count } = await service
          .from("admission_confirmations")
          .select("id", { count: "exact", head: true })
          .eq("institution_id", institutionId)
          .in("application_id", appIds)
          .eq("status", "CONFIRMED");
        admissions = count ?? 0;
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
