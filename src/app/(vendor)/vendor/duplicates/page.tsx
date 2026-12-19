import Link from "next/link";
import { VendorDateFilter } from "@/components/vendor-portal/date-filter";
import { vendorDuplicateReasonLabel } from "@/lib/admissions/vendor-portal-status";
import { listVendorPortalDuplicates } from "@/server/services/admissions/vendor-portal/list-leads";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";


export default async function VendorDuplicatesPage({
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

  const data = await listVendorPortalDuplicates({
    page,
    pageSize: 20,
    preset,
    from,
    to,
    search,
  });

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="m-0 text-2xl font-bold">Duplicates</h1>
        <p className="m-0 mt-1 text-sm text-[var(--issm-muted)]">
          Submissions that matched an existing enquiry. Your attribution is still recorded.
        </p>
      </div>

      <VendorDateFilter action="/vendor/duplicates" preset={preset} from={from} to={to} />

      <form method="get" className="flex flex-wrap gap-2">
        <input type="hidden" name="preset" value={preset} />
        <input
          name="search"
          defaultValue={search ?? ""}
          placeholder="Search receipt or reference"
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
              <th className="px-3 py-3">Date</th>
              <th className="px-3 py-3">Name</th>
              <th className="px-3 py-3">Mobile</th>
              <th className="px-3 py-3">Programme</th>
              <th className="px-3 py-3">Submission method</th>
              <th className="px-3 py-3">Duplicate reason</th>
              <th className="px-3 py-3">Receipt</th>
            </tr>
          </thead>
          <tbody>
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-[var(--issm-muted)]">
                  No duplicates in this period.
                </td>
              </tr>
            ) : (
              data.items.map((row) => (
                <tr key={row.id} className="border-b border-[#f0f4f8]">
                  <td className="px-3 py-3">{formatDisplayDateTime(row.submittedAt)}</td>
                  <td className="px-3 py-3">{row.candidateName}</td>
                  <td className="px-3 py-3">{row.maskedMobile ?? "—"}</td>
                  <td className="px-3 py-3">{row.programmeLabel ?? "—"}</td>
                  <td className="px-3 py-3">{row.submissionMethod ?? "SINGLE"}</td>
                  <td className="px-3 py-3">
                    {vendorDuplicateReasonLabel({
                      errorCategory: row.errorCategory,
                      errorSummary: row.errorSummary,
                    })}
                  </td>
                  <td className="px-3 py-3">
                    {row.receiptCode ? (
                      <Link href={`/vendor/leads/${row.id}`} className="font-semibold no-underline">
                        {row.receiptCode}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </td>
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
              href={`/vendor/duplicates?page=${page - 1}&preset=${preset}`}
              className="rounded-md border border-[#d7e0ea] bg-white px-3 py-1.5 no-underline"
            >
              Previous
            </Link>
          ) : null}
          {page < totalPages ? (
            <Link
              href={`/vendor/duplicates?page=${page + 1}&preset=${preset}`}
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
