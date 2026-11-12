import { VendorDateFilter } from "@/components/vendor-portal/date-filter";
import { VendorPerformanceExport } from "@/components/admissions/vendor-performance-export";
import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import {
  assertCanManageAdmissionsLeadOps,
  requireAdmissionsUser,
} from "@/server/authz/admissions";
import { getInternalVendorPerformanceReport } from "@/server/services/admissions/vendor-performance";
import { listAdmissionVendors } from "@/server/services/admissions/vendors";

export const dynamic = "force-dynamic";

export default async function AdmissionsVendorPerformancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadOps(ctx.canManageLeadOps);

  const params = await searchParams;
  const preset = String(params.preset ?? "LAST_30_DAYS");
  const from = typeof params.from === "string" ? params.from : null;
  const to = typeof params.to === "string" ? params.to : null;
  const vendorParam = typeof params.vendorIds === "string" ? params.vendorIds : "";
  const vendorIds = vendorParam
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

  const vendors = await listAdmissionVendors();
  const report = await getInternalVendorPerformanceReport({
    preset,
    from,
    to,
    vendorIds: vendorIds.length ? vendorIds : null,
  });

  return (
    <>
      <ShellPageChrome
        pageTitle="Vendor Performance"
      />
      <div className="space-y-4 px-1 pb-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <VendorDateFilter
            action="/admissions/reports/vendors"
            preset={preset}
            from={from}
            to={to}
          />
          <VendorPerformanceExport
            preset={preset}
            from={from}
            to={to}
            vendorIds={vendorIds.join(",")}
          />
        </div>

        <form method="get" className="flex flex-wrap gap-2">
          <input type="hidden" name="preset" value={preset} />
          <select
            name="vendorIds"
            defaultValue={vendorIds[0] ?? ""}
            className="h-9 rounded-md border border-[#d7e0ea] bg-white px-2 text-sm"
          >
            <option value="">All vendors</option>
            {vendors.map((vendor) => (
              <option key={vendor.id} value={vendor.id}>
                {vendor.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="h-9 rounded-md border border-[#d7e0ea] bg-white px-3 text-xs font-semibold"
          >
            Apply vendor filter
          </button>
        </form>

        <div className="overflow-x-auto rounded-xl border border-[#d7e0ea] bg-white">
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-[#e6edf5] text-xs uppercase tracking-[0.06em] text-[var(--issm-muted)]">
              <tr>
                <th className="px-3 py-3">Vendor</th>
                <th className="px-3 py-3">Total</th>
                <th className="px-3 py-3">Unique</th>
                <th className="px-3 py-3">Duplicates</th>
                <th className="px-3 py-3">Contacted</th>
                <th className="px-3 py-3">Qualified</th>
                <th className="px-3 py-3">Applications</th>
                <th className="px-3 py-3">Selected</th>
                <th className="px-3 py-3">Admissions</th>
                <th className="px-3 py-3">App %</th>
                <th className="px-3 py-3">Admit %</th>
                <th className="px-3 py-3">Dup %</th>
              </tr>
            </thead>
            <tbody>
              {report.rows.map((row) => (
                <tr key={row.vendorId} className="border-b border-[#f0f4f8]">
                  <td className="px-3 py-3 font-semibold">
                    {row.vendorName}
                    <div className="text-[11px] font-normal text-[var(--issm-muted)]">
                      {row.vendorCode}
                    </div>
                  </td>
                  <td className="px-3 py-3">{row.totalLeads}</td>
                  <td className="px-3 py-3">{row.uniqueLeads}</td>
                  <td className="px-3 py-3">{row.duplicates}</td>
                  <td className="px-3 py-3">{row.contacted}</td>
                  <td className="px-3 py-3">{row.qualified}</td>
                  <td className="px-3 py-3">{row.applications}</td>
                  <td className="px-3 py-3">{row.selected}</td>
                  <td className="px-3 py-3">{row.admissions}</td>
                  <td className="px-3 py-3">{row.leadToApplicationPct}%</td>
                  <td className="px-3 py-3">{row.leadToAdmissionPct}%</td>
                  <td className="px-3 py-3">{row.duplicatePct}%</td>
                </tr>
              ))}
              {report.rows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="px-3 py-8 text-center text-[var(--issm-muted)]">
                    No vendor data for this period.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
