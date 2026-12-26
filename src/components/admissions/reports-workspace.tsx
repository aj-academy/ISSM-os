"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  AdmissionsDataTable,
  AdmissionsDrawer,
  AdmissionsEmptyState,
  AdmissionsErrorState,
  AdmissionsFilterChips,
  AdmissionsFilterTrigger,
  AdmissionsSectionCard,
} from "@/components/admissions/ui";
import {
  AdmissionsReportsFilterPanel,
  reportsDraftFromFilters,
  type ReportsFilterDraft,
} from "@/components/admissions/reports-filter-panel";
import {
  ADMISSIONS_REPORT_DATE_PRESET_LABELS,
  reportingFiltersToParams,
  resolveCounsellorFilterIds,
  resolveProgrammeFilterIds,
  resolveSourceFilterCodes,
  type AdmissionsReportFilters,
} from "@/lib/admissions/reporting-filters";
import { SOURCE_LEAD_PAGE_SIZES } from "@/lib/admissions/source-lead-report";
import type {
  AdmissionsReportId,
  AdmissionsReportResult,
} from "@/server/services/admissions/reporting";
import { cn } from "@/lib/utils";

const BASE = "/admissions/reports";

const REPORT_LABELS: Record<AdmissionsReportId, string> = {
  FUNNEL: "Admissions Funnel",
  COUNSELLOR: "Counsellor Performance",
  SOURCE: "Lead Source",
  PROGRAMME: "Programme Performance",
  LEAD: "Lead Report",
  SOURCE_LEAD: "Source-wise Leads",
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
    reports: ["COUNSELLOR", "SOURCE", "SOURCE_LEAD", "PROGRAMME", "LEAD"],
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
              {row.count > 0 ? (
                <div
                  className="h-full rounded bg-[var(--issm-navy)]"
                  style={{ width: `${Math.max(2, Math.round((row.count / max) * 100))}%` }}
                  aria-hidden
                />
              ) : (
                <div className="h-full w-0" aria-hidden />
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

async function downloadExport(href: string, fallbackName: string) {
  const response = await fetch(href, { cache: "no-store" });
  if (!response.ok) {
    throw new Error("Export failed");
  }
  const blob = await response.blob();
  const disposition = response.headers.get("Content-Disposition") ?? "";
  const match = disposition.match(/filename="([^"]+)"/);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = match?.[1] ?? fallbackName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function ExportMenu({
  csvHref,
  xlsxHref,
  pdfHref,
  extraItems = [],
  exporting,
  onExport,
}: {
  csvHref: string;
  xlsxHref: string;
  pdfHref: string;
  extraItems?: Array<{ href: string; label: string; filename: string }>;
  exporting: boolean;
  onExport: (href: string, filename: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const pad = 8;
      const menuWidth = menuRef.current?.offsetWidth ?? 200;
      const menuHeight = menuRef.current?.offsetHeight ?? 180;
      const spaceBelow = window.innerHeight - rect.bottom;
      const top =
        spaceBelow < menuHeight + pad
          ? Math.max(pad, rect.top - menuHeight - 4)
          : rect.bottom + 4;
      // Prefer right-align to the trigger, then clamp fully inside the viewport.
      const preferredLeft = rect.right - menuWidth;
      const left = Math.min(
        Math.max(pad, preferredLeft),
        Math.max(pad, window.innerWidth - menuWidth - pad),
      );
      setCoords({ top, left });
    }
    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    place();
    const raf = window.requestAnimationFrame(place);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        size="sm"
        variant="outline"
        className="gap-1.5"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        loading={exporting}
        loadingLabel="Preparing export…"
        onClick={() => setOpen((value) => !value)}
      >
        <Download className="h-3.5 w-3.5" aria-hidden />
        Export
        <ChevronDown className="h-3.5 w-3.5" aria-hidden />
      </Button>
      {open && coords && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              id={menuId}
              role="menu"
              className="fixed z-[90] min-w-[11.5rem] max-w-[calc(100vw-1rem)] rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] py-1 shadow-lg"
              style={{ top: coords.top, left: coords.left }}
            >
              <a
                role="menuitem"
                href={pdfHref}
                className="block px-3 py-2 text-sm text-[var(--issm-ink)] no-underline hover:bg-[var(--issm-bg)]"
                onClick={() => setOpen(false)}
              >
                Download PDF
              </a>
              <button
                type="button"
                role="menuitem"
                className="block w-full px-3 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]"
                onClick={() => {
                  setOpen(false);
                  onExport(xlsxHref, "admissions-report.xlsx");
                }}
              >
                Download Excel (.xlsx)
              </button>
              {extraItems.length > 0
                ? extraItems.map((item) => (
                    <button
                      key={item.href}
                      type="button"
                      role="menuitem"
                      className="block w-full px-3 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]"
                      onClick={() => {
                        setOpen(false);
                        onExport(item.href, item.filename);
                      }}
                    >
                      {item.label}
                    </button>
                  ))
                : (
                    <button
                      type="button"
                      role="menuitem"
                      className="block w-full px-3 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]"
                      onClick={() => {
                        setOpen(false);
                        onExport(csvHref, "admissions-report.csv");
                      }}
                    >
                      Download CSV
                    </button>
                  )}
              <button
                type="button"
                role="menuitem"
                className="block w-full px-3 py-2 text-left text-sm text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]"
                onClick={() => {
                  setOpen(false);
                  window.print();
                }}
              >
                Print
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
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
  sourceOptions = [],
  leadStatusOptions = [],
  callStatusOptions = [],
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
  sourceOptions?: Array<{ code: string; name: string }>;
  leadStatusOptions?: Array<{ value: string; label: string }>;
  callStatusOptions?: Array<{ value: string; label: string }>;
}) {
  const router = useRouter();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [reportQuery, setReportQuery] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [historyRowIndex, setHistoryRowIndex] = useState<number | null>(null);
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

  const programmeIds = resolveProgrammeFilterIds(filters);
  const counsellorIds = resolveCounsellorFilterIds(filters);
  const sourceCodes = resolveSourceFilterCodes(filters);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; clear: Partial<AdmissionsReportFilters> }> =
      [];
    if (filters.datePreset !== "LAST_30_DAYS") {
      chips.push({
        id: "date",
        label:
          reportId === "SOURCE_LEAD"
            ? `Lead created: ${ADMISSIONS_REPORT_DATE_PRESET_LABELS[filters.datePreset]}`
            : `Date: ${ADMISSIONS_REPORT_DATE_PRESET_LABELS[filters.datePreset]}`,
        clear: { datePreset: "LAST_30_DAYS", from: null, to: null },
      });
    }
    if (programmeIds.length > 0) {
      chips.push({
        id: "programme",
        label:
          programmeIds.length === 1
            ? `Programme: ${programmes.find((row) => row.id === programmeIds[0])?.code ?? "Selected"}`
            : `Programmes: ${programmeIds.length}`,
        clear: { programmeId: null, programmeIds: [] },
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
    if (counsellorIds.length > 0) {
      chips.push({
        id: "counsellor",
        label:
          counsellorIds.length === 1
            ? `Counsellor: ${
                counsellors.find((row) => row.id === counsellorIds[0])?.full_name ?? "Selected"
              }`
            : `Counsellors: ${counsellorIds.length}`,
        clear: { counsellorUserId: null, counsellorUserIds: [] },
      });
    }
    if (sourceCodes.length > 0) {
      const firstSourceLabel =
        sourceOptions.find((row) => row.code === sourceCodes[0])?.name ?? sourceCodes[0];
      chips.push({
        id: "source",
        label:
          sourceCodes.length === 1
            ? `Source: ${firstSourceLabel}`
            : `Sources: ${sourceCodes.length}`,
        clear: { source: null, sources: [] },
      });
    }
    if (filters.leadStatus) {
      const leadStatusText =
        leadStatusOptions.find((row) => row.value === filters.leadStatus)?.label ??
        filters.leadStatus;
      chips.push({
        id: "leadStatus",
        label: `Lead status: ${leadStatusText}`,
        clear: { leadStatus: null },
      });
    }
    if (filters.callStatus) {
      const callStatusText =
        callStatusOptions.find((row) => row.value === filters.callStatus)?.label ??
        filters.callStatus;
      chips.push({
        id: "callStatus",
        label: `Call status: ${callStatusText}`,
        clear: { callStatus: null },
      });
    }
    if (filters.contactedState) {
      chips.push({
        id: "contacted",
        label: filters.contactedState === "CONTACTED" ? "Contacted" : "Not contacted",
        clear: { contactedState: null },
      });
    }
    if (filters.callDatePreset !== "ALL") {
      chips.push({
        id: "callDate",
        label: `Call activity: ${ADMISSIONS_REPORT_DATE_PRESET_LABELS[filters.callDatePreset]}`,
        clear: { callDatePreset: "ALL", callFrom: null, callTo: null },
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
  }, [
    filters,
    programmes,
    awardingUniversities,
    counsellors,
    sourceOptions,
    leadStatusOptions,
    callStatusOptions,
    programmeIds,
    counsellorIds,
    sourceCodes,
    reportId,
  ]);

  function hrefFor(next: Partial<AdmissionsReportFilters> & { report?: AdmissionsReportId }) {
    const merged: AdmissionsReportFilters = {
      ...filters,
      ...next,
      programmeIds: next.programmeIds ?? filters.programmeIds,
      counsellorUserIds: next.counsellorUserIds ?? filters.counsellorUserIds,
      sources: next.sources ?? filters.sources,
    };
    if ("programmeId" in next && next.programmeId === null) merged.programmeIds = [];
    if ("counsellorUserId" in next && next.counsellorUserId === null) {
      merged.counsellorUserIds = [];
    }
    if ("source" in next && next.source === null) merged.sources = [];
    if ("sources" in next && Array.isArray(next.sources) && next.sources.length === 0) {
      merged.source = null;
    }
    if (!("page" in next)) merged.page = 1;
    const params = new URLSearchParams();
    params.set("report", next.report ?? reportId);
    for (const [key, value] of Object.entries(reportingFiltersToParams(merged))) {
      params.set(key, value);
    }
    return `${BASE}?${params.toString()}`;
  }

  function exportHref(format: "csv" | "xlsx" | "pdf" | "csv-summary" | "csv-history") {
    const params = new URLSearchParams(reportingFiltersToParams({ ...filters, page: 1 }));
    params.set("report", reportId);
    params.set("format", format);
    if (format === "csv-history") params.set("exportKind", "history");
    if (format === "csv-summary") params.set("exportKind", "summary");
    return `${BASE}/export?${params.toString()}`;
  }

  async function handleExport(href: string, filename: string) {
    setExportError(null);
    setExporting(true);
    try {
      await downloadExport(href, filename);
    } catch {
      setExportError("The export could not be completed. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const summaryStats =
    reportId === "SOURCE_LEAD" ? (report?.summary ?? []) : (report?.summary.slice(0, 4) ?? []);
  const generatedLabel = useMemo(
    () =>
      formatDisplayDateTime(new Date(), { timeZone: "Asia/Kolkata" }),
    [],
  );

  const reportList = (
    <div className="space-y-3">
      <div>
        <label className="sr-only" htmlFor="report-category-search">
          Search reports
        </label>
        <input
          id="report-category-search"
          type="search"
          value={reportQuery}
          onChange={(event) => setReportQuery(event.target.value)}
          placeholder="Search reports…"
          className="h-10 w-full rounded-[var(--issm-radius-control)] border border-[var(--issm-line)] bg-white px-3 text-[13px]"
        />
      </div>
      {filteredNavGroups.map((group) => (
        <div key={group.id}>
          <p className="m-0 mb-1.5 px-1 text-[10px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
            {group.label}
          </p>
          <ul className="m-0 space-y-0.5 p-0">
            {group.reports.map((id) => {
              const active = id === reportId;
              return (
                <li key={id} className="list-none">
                  <Link
                    href={hrefFor({ report: id })}
                    prefetch={false}
                    aria-current={active ? "page" : undefined}
                    onClick={(event) => {
                      setPickerOpen(false);
                      if (active) event.preventDefault();
                    }}
                    className={cn(
                      "block rounded-md px-2.5 py-2 text-[13px] font-medium",
                      active
                        ? "bg-[var(--issm-navy)] text-white"
                        : "text-[var(--issm-ink)] hover:bg-[var(--issm-bg)]",
                    )}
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
        <p className="m-0 text-[12px] text-[var(--issm-muted)]">No matching reports.</p>
      ) : null}
    </div>
  );

  return (
    <div className="space-y-4">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .issm-report-print { box-shadow: none !important; border: none !important; }
          body { background: white !important; }
        }
      `}</style>

      {!configured ? (
        <AdmissionsErrorState
          title="This page is unavailable"
          description="This page cannot be loaded right now. Try again later or contact your administrator."
        />
      ) : null}
      {loadError ? (
        <AdmissionsErrorState
          title="Unable to load report"
          description={loadError}
          onRetry={() => router.refresh()}
        />
      ) : null}
      {exporting ? (
        <IssmLoader variant="inline" label="Preparing the export from all matching records…" />
      ) : null}
      {exportError ? (
        <AdmissionsErrorState title="Export failed" description={exportError} />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav
          aria-label="Report categories"
          className="no-print hidden rounded-xl border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3 lg:block"
        >
          <p className="m-0 mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--issm-muted)]">
            Reports
          </p>
          {reportList}
        </nav>

        <div className="min-w-0 space-y-4">
          <div className="no-print flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="lg:hidden"
              onClick={() => setPickerOpen(true)}
            >
              {REPORT_LABELS[reportId]}
              <ChevronDown className="ml-1 h-3.5 w-3.5" aria-hidden />
            </Button>
            <AdmissionsFilterTrigger
              count={activeFilterChips.length}
              open={filtersOpen}
              onClick={() => setFiltersOpen(true)}
            />
            <ExportMenu
              csvHref={exportHref("csv")}
              xlsxHref={exportHref("xlsx")}
              pdfHref={exportHref("pdf")}
              exporting={exporting}
              onExport={handleExport}
              extraItems={
                reportId === "SOURCE_LEAD"
                  ? [
                      {
                        href: exportHref("csv-summary"),
                        label: "Lead Summary CSV",
                        filename: "admissions-source-wise-lead-summary.csv",
                      },
                      {
                        href: exportHref("csv-history"),
                        label: "Detailed Call History CSV",
                        filename: "admissions-source-wise-call-history.csv",
                      },
                    ]
                  : []
              }
            />
          </div>

          <AdmissionsFilterChips
            className="no-print"
            countLabel={
              activeFilterChips.length > 0 ? `Filters (${activeFilterChips.length})` : undefined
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
                        programmeIds: [],
                        awardingUniversityId: null,
                        counsellorUserId: null,
                  counsellorUserIds: [],
                  source: null,
                  sources: [],
                  assignedState: null,
                  leadStatus: null,
                  callStatus: null,
                  contactedState: null,
                  callDatePreset: "ALL",
                  callFrom: null,
                  callTo: null,
                  page: 1,
                }),
                    )
                : undefined
            }
          />

          <AdmissionsReportsFilterPanel
            open={filtersOpen}
            onClose={() => setFiltersOpen(false)}
            applied={reportsDraftFromFilters(filters)}
            programmes={programmes}
            awardingUniversities={awardingUniversities}
            counsellors={counsellors}
            canViewTeamReports={canViewTeamReports}
            reportId={reportId}
            sourceOptions={sourceOptions}
            leadStatusOptions={leadStatusOptions}
            callStatusOptions={callStatusOptions}
            onReset={() => {
              setFiltersOpen(false);
              router.push(
                hrefFor({
                  datePreset: "LAST_30_DAYS",
                  from: null,
                  to: null,
                  programmeId: null,
                  programmeIds: [],
                  awardingUniversityId: null,
                  counsellorUserId: null,
                  counsellorUserIds: [],
                  source: null,
                  sources: [],
                  assignedState: null,
                  leadStatus: null,
                  callStatus: null,
                  contactedState: null,
                  callDatePreset: "ALL",
                  callFrom: null,
                  callTo: null,
                  page: 1,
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
                  programmeId: draft.programmeIds[0] ?? null,
                  programmeIds: draft.programmeIds,
                  awardingUniversityId: draft.awardingUniversityId || null,
                  counsellorUserId: draft.counsellorUserIds[0] ?? null,
                  counsellorUserIds: draft.counsellorUserIds,
                  source: draft.sources[0] ?? draft.source ?? null,
                  sources: draft.sources,
                  assignedState: draft.assignedState || null,
                  leadStatus: draft.leadStatus || null,
                  callStatus: draft.callStatus || null,
                  contactedState: draft.contactedState || null,
                  callDatePreset: draft.callDatePreset,
                  callFrom: draft.callFrom || null,
                  callTo: draft.callTo || null,
                  page: 1,
                }),
              );
            }}
          />

          {report ? (
            <AdmissionsSectionCard
              title={report.title}
              description={`${report.dateRangeLabel} · As of ${generatedLabel} IST`}
              className="issm-report-print"
            >
              {report.truncated ? (
                <div
                  role="status"
                  className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] text-amber-900"
                >
                  Showing the first 2,000 detail rows for performance. Summary totals are calculated
                  from the complete filtered dataset. Narrow the filters to inspect a complete detail
                  list before exporting.
                </div>
              ) : null}

              {/* Keep legacy string for source-contract tests / print branding */}
              <p className="sr-only">Admissions Reports</p>
              {summaryStats.length > 0 ? (
                <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-4">
                  {summaryStats.map((stat) => (
                    <div
                      key={stat.label}
                      className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2.5"
                    >
                      <p className="m-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                        {stat.label}
                      </p>
                      <p className="m-0 mt-1 break-words text-[length:var(--issm-adm-section)] font-bold tabular-nums text-[var(--issm-ink)]">
                        {stat.value}
                      </p>
                    </div>
                  ))}
                </div>
              ) : null}

              {reportId === "FUNNEL" ? <FunnelBars report={report} /> : null}

              {report.rows.length === 0 ? (
                <AdmissionsEmptyState
                  title="No report data"
                  description="Widen the date range or clear filters."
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
                    {report.rows.map((row, index) => {
                      const rowHistory = report.callHistoryByRow?.[index];
                      return (
                        <tr key={index}>
                          {report.columns.map((column) => {
                            if (
                              reportId === "SOURCE_LEAD" &&
                              column.key === "completeCallHistory" &&
                              Array.isArray(rowHistory)
                            ) {
                              if (rowHistory.length === 0) {
                                return <td key={column.key}>Not Contacted</td>;
                              }
                              return (
                                <td key={column.key}>
                                  <button
                                    type="button"
                                    onClick={() => setHistoryRowIndex(index)}
                                    className="no-print text-left text-[12px] font-medium text-[var(--issm-navy)] underline-offset-2 hover:underline"
                                  >
                                    View history ({rowHistory.length})
                                  </button>
                                  <span className="hidden print:inline">
                                    {row[column.key] ?? "—"}
                                  </span>
                                </td>
                              );
                            }
                            return <td key={column.key}>{row[column.key] ?? "—"}</td>;
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </AdmissionsDataTable>
              )}
              {report.pagination && report.pagination.totalRows > 0 ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--issm-muted)]">
                  <p className="m-0">
                    Page {report.pagination.page} of{" "}
                    {Math.max(1, Math.ceil(report.pagination.totalRows / report.pagination.pageSize))}
                    {" · "}
                    {report.pagination.totalRows} matching leads
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="flex items-center gap-1.5 text-[12px] text-[var(--issm-muted)]">
                      <span>Rows</span>
                      <select
                        aria-label="Rows per page"
                        value={report.pagination.pageSize}
                        onChange={(event) =>
                          router.push(
                            hrefFor({
                              page: 1,
                              pageSize: Number(event.target.value),
                            }),
                          )
                        }
                        className="h-8 rounded-md border border-[var(--issm-line)] bg-[var(--issm-surface)] px-2 text-[12px] text-[var(--issm-ink)]"
                      >
                        {SOURCE_LEAD_PAGE_SIZES.map((size) => (
                          <option key={size} value={size}>
                            {size}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={report.pagination.page <= 1}
                      onClick={() =>
                        router.push(hrefFor({ page: Math.max(1, report.pagination!.page - 1) }))
                      }
                    >
                      Previous
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={
                        report.pagination.page * report.pagination.pageSize >=
                        report.pagination.totalRows
                      }
                      onClick={() => router.push(hrefFor({ page: report.pagination!.page + 1 }))}
                    >
                      Next
                    </Button>
                  </div>
                </div>
              ) : null}
            </AdmissionsSectionCard>
          ) : !loadError && configured ? (
            <AdmissionsEmptyState title="Select a report" description="Choose a report to begin." />
          ) : null}
        </div>
      </div>

      <AdmissionsDrawer
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onBack={() => setPickerOpen(false)}
        title="Select report"
        backLabel="Close report picker"
      >
        <div className="pb-8" aria-label="Report categories">
          {reportList}
        </div>
      </AdmissionsDrawer>

      <AdmissionsDrawer
        open={historyRowIndex !== null}
        onClose={() => setHistoryRowIndex(null)}
        onBack={() => setHistoryRowIndex(null)}
        title={
          historyRowIndex !== null && report?.rows[historyRowIndex]
            ? `Call history: ${String(report.rows[historyRowIndex].name ?? "Lead")}`
            : "Call History"
        }
        backLabel="Close call history"
      >
        {historyRowIndex !== null && report?.callHistoryByRow?.[historyRowIndex] ? (
          <div className="space-y-3 pb-8">
            <div className="rounded-lg border border-[var(--issm-line)] bg-[var(--issm-bg)]/50 px-3 py-2 text-[12px] text-[var(--issm-muted)]">
              <p className="m-0 font-medium text-[var(--issm-ink)]">
                {String(report.rows[historyRowIndex]?.name ?? "—")} ·{" "}
                {String(report.rows[historyRowIndex]?.mobile ?? "—")}
              </p>
              <p className="m-0 mt-0.5">
                Source: {String(report.rows[historyRowIndex]?.source ?? "—")} · Programme:{" "}
                {String(report.rows[historyRowIndex]?.programme ?? "—")}
              </p>
            </div>
            {report.callHistoryByRow[historyRowIndex].length === 0 ? (
              <p className="m-0 text-[13px] text-[var(--issm-muted)]">
                No calls recorded for this lead in the selected window.
              </p>
            ) : (
              <ol className="m-0 space-y-2.5 p-0">
                {report.callHistoryByRow[historyRowIndex].map((item, idx) => (
                  <li
                    key={item.id}
                    className="list-none rounded-lg border border-[var(--issm-line)] bg-[var(--issm-surface)] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                      <span className="font-semibold text-[var(--issm-ink)]">
                        #{report.callHistoryByRow![historyRowIndex].length - idx} · {item.status}
                      </span>
                      <span className="tabular-nums text-[var(--issm-muted)]">{item.calledAt}</span>
                    </div>
                    <p className="m-0 mt-1 text-[11px] text-[var(--issm-muted)]">
                      Counsellor: {item.counsellor}
                    </p>
                    <p className="m-0 mt-1.5 whitespace-pre-wrap text-[13px] text-[var(--issm-ink)]">
                      {item.remarks}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </div>
        ) : null}
      </AdmissionsDrawer>
    </div>
  );
}
