import Link from "next/link";
import { VendorDateFilter } from "@/components/vendor-portal/date-filter";
import { VendorKpiGrid } from "@/components/vendor-portal/kpi-grid";
import {
  toVendorFacingMilestone,
  vendorFacingMilestoneLabel,
} from "@/lib/admissions/vendor-portal-status";
import { getVendorPortalDashboard } from "@/server/services/admissions/vendor-portal/dashboard";

export default async function VendorDashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const preset = String(params.preset ?? "LAST_30_DAYS");
  const from = typeof params.from === "string" ? params.from : null;
  const to = typeof params.to === "string" ? params.to : null;
  const data = await getVendorPortalDashboard({ preset, from, to });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold">Dashboard</h1>
          <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
            Lead submissions and admissions confirmed for {data.vendor.name}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/vendor/leads/new"
            className="inline-flex h-11 items-center rounded-md bg-[var(--issm-navy)] px-4 text-sm font-semibold text-white no-underline"
          >
            Add Lead
          </Link>
          <Link
            href="/vendor/import"
            className="inline-flex h-11 items-center rounded-md border border-[#d7e0ea] bg-white px-4 text-sm font-semibold text-[var(--issm-navy)] no-underline"
          >
            Bulk Upload
          </Link>
        </div>
      </div>

      <VendorDateFilter action="/vendor/dashboard" preset={preset} from={from} to={to} />
      <VendorKpiGrid kpis={data.kpis} />

      <section className="rounded-xl border border-[#d7e0ea] bg-white p-4">
        <h2 className="m-0 text-sm font-bold uppercase tracking-[0.08em] text-[var(--issm-muted)]">
          Recent submissions
        </h2>
        {data.recentSubmissions.length === 0 ? (
          <p className="mt-4 text-sm text-[var(--issm-muted)]">No submissions in this period.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {data.recentSubmissions.map((row) => (
              <li key={row.id} className="flex min-w-0 items-center justify-between gap-2 text-sm">
                <Link href={`/vendor/leads/${row.id}`} className="min-w-0 truncate font-semibold no-underline">
                  {row.candidateName}
                </Link>
                <span className="shrink-0 text-xs text-[var(--issm-muted)]">
                  {vendorFacingMilestoneLabel(toVendorFacingMilestone(row.vendorStatus))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
