import Link from "next/link";
import {
  AdmissionsEmptyState,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import { emailCenterFiltersToParams, type EmailCenterFilters } from "@/lib/admissions/email-center/filters";
import type { EmailCenterReportResult } from "@/server/services/admissions/communications/email-center";

export function EmailCenterReportsPanel({
  filters,
  report,
}: {
  filters: EmailCenterFilters;
  report: EmailCenterReportResult;
}) {
  const params = emailCenterFiltersToParams(filters);
  const csvHref = `/admissions/email-center/export?${params.toString()}&format=csv`;
  const xlsxHref = `/admissions/email-center/export?${params.toString()}&format=xlsx`;

  return (
    <div className="space-y-5">
      <AdmissionsSectionCard
        title={report.title}
        description={`${report.dateRangeLabel} · Generated ${report.generatedAtLabel} IST · TZ ${report.timeZone}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              href={csvHref}
              prefetch={false}
              className="rounded-md border border-[var(--issm-line)] px-3 py-1.5 text-sm font-medium text-[var(--issm-ink)] no-underline hover:border-[var(--issm-brand)]"
            >
              Download CSV
            </Link>
            <Link
              href={xlsxHref}
              prefetch={false}
              className="rounded-md border border-[var(--issm-line)] bg-[var(--issm-brand)] px-3 py-1.5 text-sm font-medium text-white no-underline hover:opacity-90"
            >
              Download Excel
            </Link>
          </div>
        }
      >
        <dl className="mb-4 grid gap-2 sm:grid-cols-3">
          {report.summary.map((item) => (
            <div key={item.label} className="rounded-md border border-[var(--issm-line)]/70 px-3 py-2">
              <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">{item.label}</dt>
              <dd className="m-0 mt-0.5 text-sm font-semibold text-[var(--issm-ink)]">{item.value}</dd>
            </div>
          ))}
        </dl>

        {report.rows.length === 0 ? (
          <AdmissionsEmptyState title="No rows for this report" description="Adjust filters or date range." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--issm-line)] text-[10px] uppercase text-[var(--issm-muted)]">
                  {report.columns.map((col) => (
                    <th key={col.key} className="py-2 pr-3 font-semibold">
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, index) => (
                  <tr key={index} className="border-b border-[var(--issm-line)]/70">
                    {report.columns.map((col) => (
                      <td key={col.key} className="py-2 pr-3 text-[var(--issm-ink)]">
                        {row[col.key] ?? ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdmissionsSectionCard>
      <p className="m-0 text-[11px] text-[var(--issm-muted)]">
        Exports use the same institution and role checks as this page. Cell values are escaped against CSV/Excel formula injection.
      </p>
    </div>
  );
}
