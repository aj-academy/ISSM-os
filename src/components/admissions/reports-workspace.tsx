"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsFilterBar,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import {
  ADMISSIONS_REPORT_DATE_PRESETS,
  ADMISSIONS_REPORT_DATE_PRESET_LABELS,
  type AdmissionsReportFilters,
} from "@/lib/admissions/reporting-filters";
import type {
  AdmissionsReportId,
  AdmissionsReportResult,
} from "@/server/services/admissions/reporting";

const BASE = "/admissions/reports";

const REPORT_LABELS: Record<AdmissionsReportId, string> = {
  FUNNEL: "1. Funnel",
  COUNSELLOR: "2. Counsellor Performance",
  SOURCE: "3. Primary Lead Source Performance",
  PROGRAMME: "4. Programme Performance",
  LEAD: "5. Lead Report",
  APPLICATION: "6. Application Pipeline",
  INTERVIEW: "7. Interview Report",
  SELECTION: "8. Selection Report",
  OFFER: "9. Offer Report",
  CONFIRMED: "10. Confirmed Admissions",
  FOLLOWUP: "11. Follow-up Report",
  CALL: "12. Call Activity",
  TASK: "13. Task Report",
  IMPORT: "14. Import Performance",
};

type ProgrammeOption = { id: string; code: string; name: string };
type CounsellorOption = { id: string; full_name: string };

export function AdmissionsReportsWorkspace({
  reportId,
  reportIds,
  report,
  filters,
  programmes,
  counsellors,
  canViewTeamReports,
  configured,
  loadError,
}: {
  reportId: AdmissionsReportId;
  reportIds: AdmissionsReportId[];
  report: AdmissionsReportResult | null;
  filters: AdmissionsReportFilters;
  programmes: ProgrammeOption[];
  counsellors: CounsellorOption[];
  canViewTeamReports: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const router = useRouter();

  function hrefFor(next: Partial<AdmissionsReportFilters> & { report?: AdmissionsReportId }) {
    const merged = { ...filters, ...next };
    const params = new URLSearchParams();
    params.set("report", next.report ?? reportId);
    params.set("datePreset", merged.datePreset);
    if (merged.datePreset === "CUSTOM") {
      if (merged.from) params.set("from", merged.from);
      if (merged.to) params.set("to", merged.to);
    }
    if (merged.programmeId) params.set("programmeId", merged.programmeId);
    if (merged.counsellorUserId) params.set("counsellorUserId", merged.counsellorUserId);
    if (merged.source) params.set("source", merged.source);
    if (merged.leadStatus) params.set("leadStatus", merged.leadStatus);
    if (merged.applicationStatus) params.set("applicationStatus", merged.applicationStatus);
    if (merged.assignedState) params.set("assignedState", merged.assignedState);
    return `${BASE}?${params.toString()}`;
  }

  function exportHref(format: "csv" | "xlsx") {
    const params = new URLSearchParams();
    params.set("report", reportId);
    params.set("format", format);
    params.set("datePreset", filters.datePreset);
    if (filters.datePreset === "CUSTOM") {
      if (filters.from) params.set("from", filters.from);
      if (filters.to) params.set("to", filters.to);
    }
    if (filters.programmeId) params.set("programmeId", filters.programmeId);
    if (filters.counsellorUserId) params.set("counsellorUserId", filters.counsellorUserId);
    if (filters.source) params.set("source", filters.source);
    if (filters.leadStatus) params.set("leadStatus", filters.leadStatus);
    if (filters.applicationStatus) params.set("applicationStatus", filters.applicationStatus);
    if (filters.assignedState) params.set("assignedState", filters.assignedState);
    return `${BASE}/export?${params.toString()}`;
  }

  return (
    <div className="space-y-5">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .issm-report-print { box-shadow: none !important; border: none !important; }
        }
      `}</style>

      <AdmissionsPageHeader
        className="no-print"
        title="Reports"
        description={
          canViewTeamReports
            ? "Institution MIS · funnel, CRM, selection, offers, and confirmations"
            : "Your admissions performance reports"
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
              Print / Save as PDF
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={exportHref("csv")}>Export CSV</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={exportHref("xlsx")}>Export XLSX</Link>
            </Button>
          </div>
        }
      />

      {!configured ? (
        <AdmissionsEmptyState
          title="Database is not configured"
          description="Connect the development Supabase project before viewing reports."
        />
      ) : null}
      {loadError ? (
        <AdmissionsEmptyState title="Unable to load report" description={loadError} />
      ) : null}

      <AdmissionsFilterBar className="no-print flex-col items-stretch gap-3 md:flex-row md:items-end">
        <div className="flex flex-1 flex-wrap gap-2">
          {reportIds.map((id) => (
            <Button
              key={id}
              asChild
              size="sm"
              variant={id === reportId ? "default" : "outline"}
            >
              <Link href={hrefFor({ report: id })}>{REPORT_LABELS[id]}</Link>
            </Button>
          ))}
        </div>
      </AdmissionsFilterBar>

      <AdmissionsSectionCard title="Filters" className="no-print">
        <form
          className="grid gap-3 md:grid-cols-3 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            router.push(
              hrefFor({
                datePreset: String(
                  formData.get("datePreset") ?? "LAST_30_DAYS",
                ) as AdmissionsReportFilters["datePreset"],
                from: String(formData.get("from") ?? "") || null,
                to: String(formData.get("to") ?? "") || null,
                programmeId: String(formData.get("programmeId") ?? "") || null,
                counsellorUserId: String(formData.get("counsellorUserId") ?? "") || null,
                source: String(formData.get("source") ?? "") || null,
                assignedState: (() => {
                  const raw = String(formData.get("assignedState") ?? "");
                  return raw === "ASSIGNED" || raw === "UNASSIGNED" ? raw : null;
                })(),
              }),
            );
          }}
        >
          <div className="space-y-1">
            <label htmlFor="datePreset" className="text-xs font-semibold uppercase">
              Date range
            </label>
            <select
              id="datePreset"
              name="datePreset"
              defaultValue={filters.datePreset}
              className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
            >
              {ADMISSIONS_REPORT_DATE_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {ADMISSIONS_REPORT_DATE_PRESET_LABELS[preset]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="from" className="text-xs font-semibold uppercase">
              From (custom)
            </label>
            <Input id="from" name="from" type="date" defaultValue={filters.from ?? ""} />
          </div>
          <div className="space-y-1">
            <label htmlFor="to" className="text-xs font-semibold uppercase">
              To (custom)
            </label>
            <Input id="to" name="to" type="date" defaultValue={filters.to ?? ""} />
          </div>
          <div className="space-y-1">
            <label htmlFor="programmeId" className="text-xs font-semibold uppercase">
              Programme
            </label>
            <select
              id="programmeId"
              name="programmeId"
              defaultValue={filters.programmeId ?? ""}
              className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
            >
              <option value="">All</option>
              {programmes.map((programme) => (
                <option key={programme.id} value={programme.id}>
                  {programme.code} — {programme.name}
                </option>
              ))}
            </select>
          </div>
          {canViewTeamReports ? (
            <div className="space-y-1">
              <label htmlFor="counsellorUserId" className="text-xs font-semibold uppercase">
                Counsellor
              </label>
              <select
                id="counsellorUserId"
                name="counsellorUserId"
                defaultValue={filters.counsellorUserId ?? ""}
                className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              >
                <option value="">All</option>
                {counsellors.map((counsellor) => (
                  <option key={counsellor.id} value={counsellor.id}>
                    {counsellor.full_name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1">
            <label htmlFor="source" className="text-xs font-semibold uppercase">
              Source
            </label>
            <Input id="source" name="source" defaultValue={filters.source ?? ""} placeholder="e.g. WEBSITE" />
          </div>
          {reportId === "LEAD" ? (
            <div className="space-y-1">
              <label htmlFor="assignedState" className="text-xs font-semibold uppercase">
                Assigned / Unassigned
              </label>
              <select
                id="assignedState"
                name="assignedState"
                defaultValue={filters.assignedState ?? ""}
                className="h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm"
              >
                <option value="">All</option>
                <option value="ASSIGNED">Assigned</option>
                <option value="UNASSIGNED">Unassigned</option>
              </select>
            </div>
          ) : null}
          <div className="flex items-end gap-2">
            <Button type="submit">Apply filters</Button>
            <Button asChild type="button" variant="outline">
              <Link
                href={hrefFor({
                  datePreset: "LAST_30_DAYS",
                  from: null,
                  to: null,
                  programmeId: null,
                  counsellorUserId: null,
                  source: null,
                  assignedState: null,
                })}
              >
                Reset
              </Link>
            </Button>
          </div>
        </form>
      </AdmissionsSectionCard>

      {report ? (
        <AdmissionsSectionCard
          title={report.title}
          description={`${report.dateRangeLabel}${report.truncated ? " · showing the first rows only (refine filters for a complete export)" : ""}`}
          className="issm-report-print"
        >
          {report.summary.length > 0 ? (
            <div className="mb-4 flex flex-wrap gap-3">
              {report.summary.map((stat) => (
                <div
                  key={stat.label}
                  className="rounded border border-[var(--issm-line)] bg-[var(--issm-bg)] px-3 py-2 text-sm"
                >
                  <p className="m-0 text-[10px] font-semibold uppercase text-[var(--issm-muted)]">
                    {stat.label}
                  </p>
                  <p className="m-0 font-bold tabular-nums text-[var(--issm-ink)]">{stat.value}</p>
                </div>
              ))}
            </div>
          ) : null}

          {report.rows.length === 0 ? (
            <AdmissionsEmptyState
              title="No data for the selected filters"
              description="Try widening the date range or clearing filters."
            />
          ) : (
            <AdmissionsDataTable>
              <thead className="border-b border-[var(--issm-line)] text-[11px] uppercase tracking-wide text-[var(--issm-muted)]">
                <tr>
                  {report.columns.map((column) => (
                    <th key={column.key} className="px-2 py-2 font-semibold">
                      {column.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row, index) => (
                  <tr key={index} className="border-b border-[var(--issm-line)]">
                    {report.columns.map((column) => (
                      <td key={column.key} className="px-2 py-3">
                        {row[column.key] ?? "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </AdmissionsDataTable>
          )}
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}
