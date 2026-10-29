import { VendorDateFilter } from "@/components/vendor-portal/date-filter";
import { VendorKpiGrid } from "@/components/vendor-portal/kpi-grid";
import { VendorExportButton } from "@/components/vendor-portal/export-button";
import { getVendorPortalReports } from "@/server/services/admissions/vendor-portal/reports";

export default async function VendorReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const preset = String(params.preset ?? "LAST_30_DAYS");
  const from = typeof params.from === "string" ? params.from : null;
  const to = typeof params.to === "string" ? params.to : null;
  const report = await getVendorPortalReports({ preset, from, to });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold">Reports</h1>
          <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
            Your organisation only — no other vendors.
          </p>
        </div>
        <VendorExportButton preset={preset} from={from} to={to} />
      </div>

      <VendorDateFilter action="/vendor/reports" preset={preset} from={from} to={to} />
      <VendorKpiGrid kpis={report.kpis} />

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-[#d7e0ea] bg-white p-4">
          <h2 className="m-0 text-sm font-bold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
            Conversion snapshot
          </h2>
          <ul className="mt-3 space-y-2 text-sm">
            <li>Duplicate rate: {report.sections.duplicateRate}%</li>
            <li>Contact rate: {report.sections.contactRate}%</li>
            <li>Qualification rate: {report.sections.qualificationRate}%</li>
            <li>Application conversion: {report.sections.applicationConversion}%</li>
            <li>Admission conversion: {report.sections.admissionConversion}%</li>
          </ul>
        </section>
        <section className="rounded-xl border border-[#d7e0ea] bg-white p-4">
          <h2 className="m-0 text-sm font-bold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
            Month-wise volume
          </h2>
          {report.sections.monthWise.length === 0 ? (
            <p className="mt-3 text-sm text-[var(--issm-muted)]">No data.</p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm">
              {report.sections.monthWise.map((row) => (
                <li key={row.month} className="flex justify-between">
                  <span>{row.month}</span>
                  <span className="font-semibold">{row.count}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
