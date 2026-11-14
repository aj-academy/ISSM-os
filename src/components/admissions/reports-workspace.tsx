"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  AdmissionsDataTable,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsFilterChips,
  AdmissionsFilterTrigger,
  AdmissionsPageHeader,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import {
  AdmissionsReportsFilterPanel,
  reportsDraftFromFilters,
  type ReportsFilterDraft,
} from "@/components/admissions/reports-filter-panel";
import {
  ADMISSIONS_REPORT_DATE_PRESET_LABELS,
  type AdmissionsReportFilters,
} from "@/lib/admissions/reporting-filters";
import type {
  AdmissionsReportId,
  AdmissionsReportResult,
} from "@/server/services/admissions/reporting";

const BASE = "/admissions/reports";

const REPORT_LABELS: Record<AdmissionsReportId, string> = {
  FUNNEL: "Admissions Funnel",
  COUNSELLOR: "Counsellor Performance",
  SOURCE: "Lead Source",
  PROGRAMME: "Programme Performance",
  LEAD: "Lead Report",
  APPLICATION: "Application Pipeline",
  INTERVIEW: "Interviews",
  SELECTION: "Selection",
  OFFER: "Offers",
  CONFIRMED: "Confirmed Admissions",
  FOLLOWUP: "Follow-ups",
  CALL: "Call Activity",
  TASK: "Tasks",
  IMPORT: "Import Performance",
};

const REPORT_BLURBS: Record<AdmissionsReportId, string> = {
  FUNNEL: "Pipeline progression from enquiry to confirmed admission.",
  COUNSELLOR: "Counsellor workload and conversion outcomes.",
  SOURCE: "Primary source attribution and conversion.",
  PROGRAMME: "Programme interest and conversion outcomes.",
  LEAD: "Lead inventory for the selected period.",
  APPLICATION: "Application pipeline by status.",
  INTERVIEW: "Interview scheduling and outcomes.",
  SELECTION: "Selection decisions and outcomes.",
  OFFER: "Offer issuance and acceptance.",
  CONFIRMED: "Confirmed admissions and seat outcomes.",
  FOLLOWUP: "Follow-up volume and completion.",
  CALL: "Logged call activity and outcomes.",
  TASK: "CRM task completion.",
  IMPORT: "Bulk import batch performance.",
};

type ReportGroup = {
  id: string;
  label: string;
  reports: AdmissionsReportId[];
};

const REPORT_GROUPS: ReportGroup[] = [
  {
    id: "pipeline",
    label: "Pipeline",
    reports: ["FUNNEL", "APPLICATION", "INTERVIEW", "SELECTION", "OFFER", "CONFIRMED"],
  },
  {
    id: "performance",
    label: "Performance",
    reports: ["COUNSELLOR", "SOURCE", "PROGRAMME", "LEAD"],
  },
  {
    id: "activity",
    label: "Activity",
    reports: ["FOLLOWUP", "CALL", "TASK"],
  },
  {
    id: "operations",
    label: "Operations",
    reports: ["IMPORT"],
  },
];

type ProgrammeOption = { id: string; code: string; name: string };
type CounsellorOption = { id: string; full_name: string };

function FunnelBars({ report }: { report: AdmissionsReportResult }) {
  const counts = report.rows
    .map((row) => ({
      label: String(row.label ?? "—"),
      count: typeof row.count === "number" ? row.count : Number(row.count) || 0,
    }))
    .filter((row) => row.label !== "—");
  const max = Math.max(1, ...counts.map((row) => row.count));
  if (counts.length === 0) return null;

  return (
    <div className="mb-4 space-y-2 rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/40 px-3 py-3">
      <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
        Stage volume
      </p>
      <ul className="m-0 space-y-2 p-0">
        {counts.map((row) => (
          <li key={row.label} className="list-none">
            <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px]">
              <span className="font-medium text-[var(--issm-ink)]">{row.label}</span>
              <span className="tabular-nums text-[var(--issm-muted)]">{row.count}</span>
            </div>
            <div className="h-2 overflow-hidden rounded bg-[var(--issm-line)]/60">
              <div
                className="h-full rounded bg-[var(--issm-navy)]"
                style={{ width: `${Math.max(2, Math.round((row.count / max) * 100))}%` }}
                aria-hidden
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AdmissionsReportsWorkspace({
  reportId,
  reportIds,
  report,
  filters,
  programmes,
  awardingUniversities = [],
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
  awardingUniversities?: ProgrammeOption[];
  counsellors: CounsellorOption[];
  canViewTeamReports: boolean;
  configured: boolean;
  loadError?: string;
}) {
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reportQuery, setReportQuery] = useState("");
  const available = new Set(reportIds);
  const groups = REPORT_GROUPS.map((group) => ({
    ...group,
    reports: group.reports.filter((id) => available.has(id)),
  })).filter((group) => group.reports.length > 0);

  const filteredNavGroups = useMemo(() => {
    const q = reportQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((group) => ({
        ...group,
        reports: group.reports.filter(
          (id) =>
            REPORT_LABELS[id].toLowerCase().includes(q) ||
            group.label.toLowerCase().includes(q),
        ),
      }))
      .filter((group) => group.reports.length > 0);
  }, [groups, reportQuery]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; clear: Partial<AdmissionsReportFilters> }> =
      [];
    if (filters.datePreset !== "LAST_30_DAYS") {
      chips.push({
        id: "date",
        label: `Date: ${ADMISSIONS_REPORT_DATE_PRESET_LABELS[filters.datePreset]}`,
        clear: { datePreset: "LAST_30_DAYS", from: null, to: null },
      });
    }
    if (filters.programmeId) {
      const programme = programmes.find((row) => row.id === filters.programmeId);
      chips.push({
        id: "programme",
        label: `Programme: ${programme?.code ?? "Selected"}`,
        clear: { programmeId: null },
      });
    }
    if (filters.awardingUniversityId) {
      const university = awardingUniversities.find(
        (row) => row.id === filters.awardingUniversityId,
      );
      chips.push({
        id: "university",
        label: `University: ${university?.code ?? "Selected"}`,
        clear: { awardingUniversityId: null },
      });
    }
    if (filters.counsellorUserId) {
      const counsellor = counsellors.find((row) => row.id === filters.counsellorUserId);
      chips.push({
        id: "counsellor",
        label: `Employee: ${counsellor?.full_name ?? "Selected"}`,
        clear: { counsellorUserId: null },
      });
    }
    if (filters.source) {
      chips.push({
        id: "source",
        label: `Source: ${filters.source}`,
        clear: { source: null },
      });
    }
    if (filters.assignedState) {
      chips.push({
        id: "assigned",
        label: filters.assignedState === "ASSIGNED" ? "Assigned" : "Unassigned",
        clear: { assignedState: null },
      });
    }
    return chips;
  }, [filters, programmes, awardingUniversities, counsellors]);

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
    if (merged.awardingUniversityId) {
      params.set("awardingUniversityId", merged.awardingUniversityId);
    }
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
    if (filters.awardingUniversityId) {
      params.set("awardingUniversityId", filters.awardingUniversityId);
    }
    if (filters.counsellorUserId) params.set("counsellorUserId", filters.counsellorUserId);
    if (filters.source) params.set("source", filters.source);
    if (filters.leadStatus) params.set("leadStatus", filters.leadStatus);
    if (filters.applicationStatus) params.set("applicationStatus", filters.applicationStatus);
    if (filters.assignedState) params.set("assignedState", filters.assignedState);
    return `${BASE}/export?${params.toString()}`;
  }

  const summaryStats = report?.summary.slice(0, 4) ?? [];

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .issm-report-print { box-shadow: none !important; border: none !important; }
        }
      `}</style>

      <AdmissionsPageHeader
        className="no-print"
        title="Admissions Reports"
        description="Review pipeline performance, activity, outcomes and admissions conversion."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => window.print()}>
              Print
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={exportHref("xlsx")}>Export XLSX</Link>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link href={exportHref("csv")}>Export CSV</Link>
            </Button>
          </div>
        }
      />

      {!configured ? (
        <AdmissionsErrorState
          title="Database is not configured"
          description="Connect Supabase before viewing reports."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load report"
          description="The selected report could not be loaded. Check filters and try again."
          onRetry={() => router.refresh()}
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[13.5rem_minmax(0,1fr)]">
        <nav
          aria-label="Report categories"
          className="no-print rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-2.5"
        >
          <div className="mb-2">
            <label className="sr-only" htmlFor="report-category-search">
              Search reports
            </label>
            <input
              id="report-category-search"
              type="search"
              value={reportQuery}
              onChange={(event) => setReportQuery(event.target.value)}
              placeholder="Search reports…"
              className="h-9 w-full rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white px-2.5 text-[13px]"
            />
          </div>
          <div className="space-y-3">
            {filteredNavGroups.map((group) => (
              <div key={group.id}>
                <p className="m-0 mb-1.5 px-1.5 text-[10px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  {group.label}
                </p>
                <ul className="m-0 space-y-0.5 p-0">
                  {group.reports.map((id) => {
                    const active = id === reportId;
                    return (
                      <li key={id} className="list-none">
                        <Link
                          href={hrefFor({ report: id })}
                          aria-current={active ? "page" : undefined}
                          className={
                            active
                              ? "block rounded-md bg-[var(--issm-navy)] px-2.5 py-1.5 text-[12px] font-semibold text-white"
                              : "block rounded-md px-2.5 py-1.5 text-[12px] font-medium text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]"
                          }
                        >
                          {REPORT_LABELS[id]}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {filteredNavGroups.length === 0 ? (
              <p className="m-0 px-1.5 text-[12px] text-[var(--issm-muted)]">No matching reports.</p>
            ) : null}
          </div>
        </nav>

        <div className="min-w-0 space-y-4">
          <AdmissionsSectionCard inset className="no-print">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="m-0 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
                  Report toolbar
                </p>
                <p className="m-0 mt-0.5 text-[13px] font-semibold text-[var(--issm-ink)]">
                  {REPORT_LABELS[reportId]} ·{" "}
                  {ADMISSIONS_REPORT_DATE_PRESET_LABELS[filters.datePreset]}
                  {canViewTeamReports && filters.counsellorUserId
                    ? ` · ${
                        counsellors.find((row) => row.id === filters.counsellorUserId)
                          ?.full_name ?? "Employee"
                      }`
                    : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <AdmissionsFilterTrigger
                  count={activeFilterChips.length}
                  open={filtersOpen}
                  onClick={() => setFiltersOpen(true)}
                />
                <Button asChild size="sm" variant="outline">
                  <Link href={exportHref("xlsx")}>Export</Link>
                </Button>
              </div>
            </div>
            <AdmissionsFilterChips
              className="mt-3"
              countLabel={
                activeFilterChips.length > 0
                  ? `Filters (${activeFilterChips.length})`
                  : undefined
              }
              chips={activeFilterChips.map((chip) => ({
                id: chip.id,
                label: chip.label,
                onRemove: () => router.push(hrefFor(chip.clear)),
              }))}
              onReset={
                activeFilterChips.length > 0
                  ? () =>
                      router.push(
                        hrefFor({
                          datePreset: "LAST_30_DAYS",
                          from: null,
                          to: null,
                          programmeId: null,
                          awardingUniversityId: null,
                          counsellorUserId: null,
                          source: null,
                          assignedState: null,
                        }),
                      )
                  : undefined
              }
            />
          </AdmissionsSectionCard>

          <AdmissionsReportsFilterPanel
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            applied={reportsDraftFromFilters(filters)}
            programmes={programmes}
            awardingUniversities={awardingUniversities}
            counsellors={counsellors}
            canViewTeamReports={canViewTeamReports}
            reportId={reportId}
            onReset={() => {
              setFiltersOpen(false);
              router.push(
                hrefFor({
                  datePreset: "LAST_30_DAYS",
                  from: null,
                  to: null,
                  programmeId: null,
                  awardingUniversityId: null,
                  counsellorUserId: null,
                  source: null,
                  assignedState: null,
                }),
              );
            }}
            onApply={(draft: ReportsFilterDraft) => {
              setFiltersOpen(false);
              router.push(
                hrefFor({
                  datePreset: draft.datePreset,
                  from: draft.from || null,
                  to: draft.to || null,
                  programmeId: draft.programmeId || null,
                  awardingUniversityId: draft.awardingUniversityId || null,
                  counsellorUserId: draft.counsellorUserId || null,
                  source: draft.source || null,
                  assignedState: draft.assignedState || null,
                }),
              );
            }}
          />

          {report ? (
            <AdmissionsSectionCard
              title={report.title}
              description={`${REPORT_BLURBS[reportId]} · ${report.dateRangeLabel}${
                report.truncated ? " · showing the first rows only (refine filters for a complete export)" : ""
              }`}
              className="issm-report-print"
            >
              {summaryStats.length > 0 ? (
                <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {summaryStats.map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2.5"
                    >
                      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                        {stat.label}
                      </p>
                      <p className="m-0 mt-1 text-[length:var(--issm-adm-section)] font-bold tabular-nums text-[var(--issm-ink)]">
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}

              {reportId === "FUNNEL" ? <FunnelBars report={report} /> : null}

              {report.rows.length === 0 ? (
                <AdmissionsEmptyState
                  title="No report data for selected filters"
                  description="Try widening the date range or clearing filters."
                  className="py-6"
                />
              ) : (
                <AdmissionsDataTable stickyHeader={report.rows.length > 12}>
                  <thead>
                    <tr>
                      {report.columns.map((column) => (
                        <th key={column.key}>{column.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((row, index) => (
                      <tr key={index}>
                        {report.columns.map((column) => (
                          <td key={column.key}>{row[column.key] ?? "—"}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </AdmissionsDataTable>
              )}
            </AdmissionsSectionCard>
          ) : !loadError && configured ? (
            <AdmissionsEmptyState
              title="Select a report"
              description="Choose a report from the categories on the left."
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
