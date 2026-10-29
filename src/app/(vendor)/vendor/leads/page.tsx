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
          className="inline-flex h-11 items-center rounded-md bg-[var(--issm-navy)] px-4 text-sm font-semibold text-white no-underline"
        >
          Submit Lead
        </Link>
      </div>

      <VendorDateFilter action="/vendor/leads" preset={preset} from={from} to={to} />

      <form method="get" className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:flex lg:flex-wrap">
        <input type="hidden" name="preset" value={preset} />
        <input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Search receipt or reference"
          className="h-11 min-w-0 w-full rounded-md border border-[#d7e0ea] bg-white px-3 text-sm sm:h-9"
        />
        <select
          name="status"
          defaultValue={status ?? ""}
          className="h-11 min-w-0 w-full rounded-md border border-[#d7e0ea] bg-white px-2 text-sm sm:h-9"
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
          className="h-11 min-w-0 w-full rounded-md border border-[#d7e0ea] bg-white px-3 text-sm sm:h-9"
        />
        <button
          type="submit"
          className="inline-flex h-11 items-center justify-center rounded-md border border-[#d7e0ea] bg-white px-3 text-xs font-semibold sm:h-9"
        >
          Filter
        </button>
      </form>

      {data.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#d7e0ea] bg-white px-3 py-8 text-center text-sm text-[var(--issm-muted)]">
          No leads found for this filter.
        </p>
      ) : (
        <>
          <ul className="m-0 min-w-0 list-none space-y-2 p-0 min-[1025px]:hidden">
            {data.items.map((row) => (
              <li key={row.id} className="min-w-0 rounded-xl border border-[#d7e0ea] bg-white p-3">
                <Link href={`/vendor/leads/${row.id}`} className="text-sm font-semibold no-underline">
                  {row.candidateName}
                </Link>
                <p className="m-0 mt-0.5 text-[11px] text-[var(--issm-muted)]">{row.receiptCode}</p>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Programme</dt>
                    <dd className="m-0 truncate">{row.programmeLabel ?? "—"}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Status</dt>
                    <dd className="m-0">{VENDOR_PORTAL_SAFE_STATUS_LABELS[row.vendorStatus]}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Application</dt>
                    <dd className="m-0 truncate">{row.applicationStatus ?? "—"}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[10px] font-semibold uppercase text-[var(--issm-muted)]">Admission</dt>
                    <dd className="m-0 truncate">{row.admissionStatus ?? "—"}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
          <div className="hidden min-w-0 max-w-full overflow-x-auto rounded-xl border border-[#d7e0ea] bg-white min-[1025px]:block">
        <table className="min-w-[720px] w-full text-left text-sm">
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
        </>
      )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="text-[var(--issm-muted)]">
          Page {data.page} of {totalPages} · {data.total} total
        </span>
        <div className="flex gap-2">
          {page > 1 ? (
            <Link
              href={`/vendor/leads?page=${page - 1}&preset=${preset}`}
              className="inline-flex h-11 items-center rounded-md border border-[#d7e0ea] bg-white px-3 no-underline"
            >
              Previous
            </Link>
          ) : null}
          {page < totalPages ? (
            <Link
              href={`/vendor/leads?page=${page + 1}&preset=${preset}`}
              className="inline-flex h-11 items-center rounded-md border border-[#d7e0ea] bg-white px-3 no-underline"
            >
              Next
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
