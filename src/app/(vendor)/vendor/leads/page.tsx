import Link from "next/link";
import { VendorDateFilter } from "@/components/vendor-portal/date-filter";
import { listVendorPortalLeads } from "@/server/services/admissions/vendor-portal/list-leads";
import { VENDOR_PORTAL_SAFE_STATUS_LABELS, VENDOR_PORTAL_SAFE_STATUSES } from "@/types/vendor-portal";

export default async function VendorLeadsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const page = Number(params.page ?? 1) || 1;
  const preset = String(params.preset ?? "LAST_30_DAYS");
  const from = typeof params.from === "string" ? params.from : null;
  const to = typeof params.to === "string" ? params.to : null;
  const search = typeof params.search === "string" ? params.search : null;
  const status = typeof params.status === "string" ? params.status : null;
  const programme = typeof params.programme === "string" ? params.programme : null;

  const data = await listVendorPortalLeads({
    page,
    pageSize: 20,
    preset,
    from,
    to,
    search,
    status,
    programme,
  });

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold">My Leads</h1>
          <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
            Submissions attributed to your organisation.
          </p>
        </div>
        <Link
          href="/vendor/leads/new"
          className="rounded-md bg-[var(--issm-navy)] px-4 py-2 text-sm font-semibold text-white no-underline"
        >
          Submit Lead
        </Link>
      </div>

      <VendorDateFilter action="/vendor/leads" preset={preset} from={from} to={to} />

      <form method="get" className="flex flex-wrap gap-2">
        <input type="hidden" name="preset" value={preset} />
        <input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Search receipt or reference"
          className="h-9 rounded-md border border-[#d7e0ea] bg-white px-3 text-sm"
        />
        <select
          name="status"
          defaultValue={status ?? ""}
          className="h-9 rounded-md border border-[#d7e0ea] bg-white px-2 text-sm"
        >
          <option value="">All statuses</option>
          {VENDOR_PORTAL_SAFE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {VENDOR_PORTAL_SAFE_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
        <input
          name="programme"
          defaultValue={programme ?? ""}
          placeholder="Programme"
          className="h-9 rounded-md border border-[#d7e0ea] bg-white px-3 text-sm"
        />
        <button
          type="submit"
          className="h-9 rounded-md border border-[#d7e0ea] bg-white px-3 text-xs font-semibold"
        >
          Filter
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-[#d7e0ea] bg-white">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-[#e6edf5] text-xs uppercase tracking-[0.06em] text-[var(--issm-muted)]">
            <tr>
              <th className="px-3 py-3">Candidate</th>
              <th className="px-3 py-3">Reference</th>
              <th className="px-3 py-3">Submitted</th>
              <th className="px-3 py-3">Programme</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Application</th>
              <th className="px-3 py-3">Admission</th>
              <th className="px-3 py-3">Updated</th>
            </tr>
          </thead>
          <tbody>
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-[var(--issm-muted)]">
                  No leads found for this filter.
                </td>
              </tr>
            ) : (
              data.items.map((row) => (
                <tr key={row.id} className="border-b border-[#f0f4f8]">
                  <td className="px-3 py-3">
                    <Link href={`/vendor/leads/${row.id}`} className="font-semibold no-underline">
                      {row.candidateName}
                    </Link>
                    <div className="text-[11px] text-[var(--issm-muted)]">{row.receiptCode}</div>
                  </td>
                  <td className="px-3 py-3">{row.vendorReference ?? "—"}</td>
                  <td className="px-3 py-3">{new Date(row.submittedAt).toLocaleString()}</td>
                  <td className="px-3 py-3">{row.programmeLabel ?? "—"}</td>
                  <td className="px-3 py-3">
                    {VENDOR_PORTAL_SAFE_STATUS_LABELS[row.vendorStatus]}
                  </td>
                  <td className="px-3 py-3">{row.applicationStatus ?? "—"}</td>
                  <td className="px-3 py-3">{row.admissionStatus ?? "—"}</td>
                  <td className="px-3 py-3">{new Date(row.updatedAt).toLocaleString()}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--issm-muted)]">
          Page {data.page} of {totalPages} · {data.total} total
        </span>
        <div className="flex gap-2">
          {page > 1 ? (
            <Link
              href={`/vendor/leads?page=${page - 1}&preset=${preset}`}
              className="rounded-md border border-[#d7e0ea] bg-white px-3 py-1.5 no-underline"
            >
              Previous
            </Link>
          ) : null}
          {page < totalPages ? (
            <Link
              href={`/vendor/leads?page=${page + 1}&preset=${preset}`}
              className="rounded-md border border-[#d7e0ea] bg-white px-3 py-1.5 no-underline"
            >
              Next
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
