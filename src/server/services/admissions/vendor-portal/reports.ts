import "server-only";

import { pct } from "@/lib/admissions/vendor-portal-status";
import {
  requireVendorPortalUser,
  type VendorPortalContext,
} from "@/server/authz/vendor-portal";
import { getVendorPortalDashboard } from "@/server/services/admissions/vendor-portal/dashboard";
import { listVendorPortalLeads } from "@/server/services/admissions/vendor-portal/list-leads";

export async function getVendorPortalReports(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  programme?: string | null;
  status?: string | null;
  ctx?: VendorPortalContext;
}) {
  // Both dashboard and list-leads enforce actor REAL/TEST scope visibility via portal.session.user.id.
  const portal = input.ctx ?? (await requireVendorPortalUser());
  const dashboard = await getVendorPortalDashboard({
    preset: input.preset,
    from: input.from,
    to: input.to,
    ctx: portal,
  });

  const list = await listVendorPortalLeads({
    page: 1,
    pageSize: 50,
    preset: input.preset,
    from: input.from,
    to: input.to,
    programme: input.programme,
    status: input.status,
    ctx: portal,
  });

  const kpis = dashboard.kpis;
  const monthBuckets = new Map<string, number>();
  for (const item of list.items) {
    const month = item.submittedAt.slice(0, 7);
    monthBuckets.set(month, (monthBuckets.get(month) ?? 0) + 1);
  }

  return {
    vendor: portal.vendor,
    range: dashboard.range,
    sections: {
      leadVolume: kpis.totalLeads,
      acceptedLeads: kpis.accepted,
      duplicateRate: pct(kpis.duplicates, kpis.totalLeads),
      contactRate: pct(kpis.contacted, kpis.totalLeads),
      qualificationRate: pct(kpis.qualified, kpis.totalLeads),
      applicationConversion: kpis.leadToApplicationPct,
      admissionConversion: kpis.leadToAdmissionPct,
      programmeWise: dashboard.programmeBreakdown,
      monthWise: [...monthBuckets.entries()]
        .map(([month, count]) => ({ month, count }))
        .sort((a, b) => a.month.localeCompare(b.month)),
    },
    kpis,
  };
}

export async function exportVendorPortalLeadsCsv(input: {
  preset?: string | null;
  from?: string | null;
  to?: string | null;
  status?: string | null;
  programme?: string | null;
  ctx?: VendorPortalContext;
}) {
  // Both dashboard and list-leads enforce actor REAL/TEST scope visibility via portal.session.user.id.
  const portal = input.ctx ?? (await requireVendorPortalUser());
  const pageSize = 50;
  let page = 1;
  const rows: string[] = [
    [
      "Receipt",
      "Candidate",
      "Vendor Reference",
      "Submitted At",
      "Programme",
      "Status",
      "Application Status",
      "Admission Status",
      "Last Updated",
    ].join(","),
  ];

  // Bounded export — max 20 pages (1000 rows)
  while (page <= 20) {
    const batch = await listVendorPortalLeads({
      page,
      pageSize,
      preset: input.preset,
      from: input.from,
      to: input.to,
      status: input.status,
      programme: input.programme,
      ctx: portal,
    });
    for (const item of batch.items) {
      rows.push(
        [
          csv(item.receiptCode),
          csv(item.candidateName),
          csv(item.vendorReference),
          csv(item.submittedAt),
          csv(item.programmeLabel),
          csv(item.vendorStatus),
          csv(item.applicationStatus),
          csv(item.admissionStatus),
          csv(item.updatedAt),
        ].join(","),
      );
    }
    if (batch.items.length < pageSize) break;
    page += 1;
  }

  return {
    filename: `vendor-leads-${portal.vendor.code}-${new Date().toISOString().slice(0, 10)}.csv`,
    content: rows.join("\n"),
  };
}

function csv(value: string | null | undefined) {
  const raw = value ?? "";
  if (/[",\n]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}
