"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AssessmentFilters } from "@/components/academic-assessments/assessment-filters";
import {
  AssessmentAccessNotice,
  AssessmentEmptyState,
  AssessmentErrorState,
} from "@/components/academic-assessments/assessment-states";
import { AssessmentMetricCards } from "@/components/academic-assessments/assessment-summary-cards";
import { DataTablePagination } from "@/components/data-table";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import type { AssessmentScopeOptions } from "@/lib/academic/assessment-form";
import type { AssessmentListFilters } from "@/lib/academic/assessment-ui";
import {
  ASSESSMENT_REPORT_KIND_LABELS,
  FACULTY_ASSESSMENT_REPORT_KINDS,
  ASSESSMENT_REPORT_KINDS,
  assessmentReportHref,
  assessmentReportMetricCards,
  assessmentReportTableColumns,
  assessmentReportTableRows,
  assessmentReportsPath,
  type AssessmentReportFilters,
  type AssessmentReportKind,
  type AssessmentReportRole,
  type AssessmentReportViewModel,
} from "@/lib/academic/assessment-reports";
import type { AssessmentPersistenceState } from "@/lib/academic/assessment-service-contract";

function reportKindsFor(role: AssessmentReportRole): readonly AssessmentReportKind[] {
  return role === "FACULTY" ? FACULTY_ASSESSMENT_REPORT_KINDS : ASSESSMENT_REPORT_KINDS;
}

function isPlainLeftClick(event: React.MouseEvent<HTMLAnchorElement>) {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

function ReportTabs({
  role,
  report,
  onSelectKind,
}: {
  role: AssessmentReportRole;
  report: AssessmentReportViewModel;
  onSelectKind?: (kind: AssessmentReportKind) => void;
}) {
  return (
    <nav aria-label="Assessment report kinds">
      <ul className="flex flex-wrap gap-1 border-b border-[var(--issm-line)]">
        {reportKindsFor(role).map((kind) => {
          const current = report.kind === kind;
          const href = assessmentReportHref(role, report.filters, { kind, page: 1 });
          return (
            <li key={kind}>
              <Link
                href={href}
                aria-current={current ? "page" : undefined}
                data-report-kind={kind}
                onClick={(event) => {
                  if (!onSelectKind || !isPlainLeftClick(event)) return;
                  event.preventDefault();
                  softReplaceUrl(href);
                  onSelectKind(kind);
                }}
                className={`inline-flex items-center border-b-2 px-3 py-2 text-[13px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  current
                    ? "border-[var(--issm-ink)] text-[var(--issm-ink)]"
                    : "border-transparent text-[var(--issm-muted)] hover:text-[var(--issm-ink)]"
                }`}
              >
                {ASSESSMENT_REPORT_KIND_LABELS[kind]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function AssessmentReportsWorkspace({
  role,
  configured,
  loadError,
  accessNotice = null,
  persistence,
  report,
  scopeOptions,
  timeZone,
  filterError = null,
  deskAuthKey = "session",
}: {
  role: AssessmentReportRole;
  configured: boolean;
  loadError: string | null;
  accessNotice?: string | null;
  persistence: AssessmentPersistenceState;
  report: AssessmentReportViewModel;
  scopeOptions: AssessmentScopeOptions;
  timeZone: string | null;
  filterError?: string | null;
  deskAuthKey?: string;
}) {
  const backHref = assessmentReportsPath(role).replace(/\/reports$/, "");
  const [liveReport, setLiveReport] = useState(report);
  const [liveFilterError, setLiveFilterError] = useState(filterError);
  const [liveLoadError, setLiveLoadError] = useState(loadError);
  const [liveAccessNotice, setLiveAccessNotice] = useState(accessNotice);
  const [livePersistence, setLivePersistence] = useState(persistence);
  const [softPending, setSoftPending] = useState(false);

  type CachedReportPayload = {
    report: AssessmentReportViewModel;
    filterError: string | null;
    loadError: string | null;
    accessNotice: string | null;
    persistence: AssessmentPersistenceState;
  };
  const pageCacheRef = useRef(
    new SoftDeskPageCache<CachedReportPayload>({ ttlMs: 120_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);

  const [serverSnap, setServerSnap] = useState({
    report,
    filterError,
    loadError,
    accessNotice,
    persistence,
  });
  if (
    report !== serverSnap.report ||
    filterError !== serverSnap.filterError ||
    loadError !== serverSnap.loadError ||
    accessNotice !== serverSnap.accessNotice ||
    persistence !== serverSnap.persistence
  ) {
    setServerSnap({ report, filterError, loadError, accessNotice, persistence });
    setLiveReport(report);
    setLiveFilterError(filterError);
    setLiveLoadError(loadError);
    setLiveAccessNotice(accessNotice);
    setLivePersistence(persistence);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `academics-assessment-reports-${role.toLowerCase()}` },
      serverSnap.report.filters as unknown as Record<string, string | number | boolean | null | undefined>,
    );
    cache.set(key, {
      rows: [
        {
          report: serverSnap.report,
          filterError: serverSnap.filterError,
          loadError: serverSnap.loadError,
          accessNotice: serverSnap.accessNotice,
          persistence: serverSnap.persistence,
        },
      ],
      total: serverSnap.report.items.length,
      totalExact: true,
    });
  }, [deskAuthKey, role, serverSnap]);

  const columns = assessmentReportTableColumns(liveReport.kind);
  const allRows = assessmentReportTableRows(liveReport, timeZone);
  const reportPageSize = DEFAULT_PAGE_SIZE;
  const reportPageCount = Math.max(1, Math.ceil(allRows.length / reportPageSize));
  const [livePage, setLivePage] = useState(() =>
    Math.min(
      Math.max(1, liveReport.filters.page),
      Math.max(1, Math.ceil(allRows.length / DEFAULT_PAGE_SIZE)),
    ),
  );
  const [pageSnap, setPageSnap] = useState({
    kind: liveReport.kind,
    filterPage: liveReport.filters.page,
    rowCount: allRows.length,
  });
  if (
    pageSnap.kind !== liveReport.kind ||
    pageSnap.filterPage !== liveReport.filters.page ||
    pageSnap.rowCount !== allRows.length
  ) {
    setPageSnap({
      kind: liveReport.kind,
      filterPage: liveReport.filters.page,
      rowCount: allRows.length,
    });
    setLivePage(Math.min(Math.max(1, liveReport.filters.page), reportPageCount));
  }
  const safeReportPage = Math.min(livePage, reportPageCount);
  const rows = allRows.slice(
    (safeReportPage - 1) * reportPageSize,
    safeReportPage * reportPageSize,
  );

  function softReportPage(nextPage: number) {
    const page = Math.min(Math.max(1, nextPage), reportPageCount);
    setLivePage(page);
    softReplaceUrl(assessmentReportHref(role, liveReport.filters, { page }));
  }

  async function softLoadReport(nextFilters: AssessmentReportFilters) {
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `academics-assessment-reports-${role.toLowerCase()}` },
      nextFilters as unknown as Record<string, string | number | boolean | null | undefined>,
    );
    const cached = pageCacheRef.current.get(key);
    if (cached?.rows[0]) {
      setLiveReport(cached.rows[0].report);
      setLiveFilterError(cached.rows[0].filterError);
      setLiveLoadError(cached.rows[0].loadError);
      setLiveAccessNotice(cached.rows[0].accessNotice);
      setLivePersistence(cached.rows[0].persistence);
      setLivePage(1);
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setSoftPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/assessments/reports/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ role, ...nextFilters }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          report?: AssessmentReportViewModel;
          filterError?: string | null;
          loadError?: string | null;
          accessNotice?: string | null;
          persistence?: AssessmentPersistenceState;
        };
        if (!res.ok || json.ok === false || !json.report) {
          throw new Error(json.message || "Assessment reports could not be loaded.");
        }
        return {
          rows: [
            {
              report: json.report,
              filterError: json.filterError ?? null,
              loadError: json.loadError ?? null,
              accessNotice: json.accessNotice ?? null,
              persistence: json.persistence ?? livePersistence,
            },
          ],
          total: json.report.items.length,
          totalExact: true,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry?.rows[0]) return;
      setLiveReport(entry.rows[0].report);
      setLiveFilterError(entry.rows[0].filterError);
      setLiveLoadError(entry.rows[0].loadError);
      setLiveAccessNotice(entry.rows[0].accessNotice);
      setLivePersistence(entry.rows[0].persistence);
      setLivePage(1);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      setLiveLoadError("Assessment reports could not be loaded.");
    } finally {
      if (gen === fetchGenRef.current) setSoftPending(false);
    }
  }

  function handleSoftFilterApply(next: AssessmentListFilters) {
    return softLoadReport({
      ...next,
      kind: liveReport.kind,
      page: 1,
    });
  }

  function handleSelectKind(kind: AssessmentReportKind) {
    void softLoadReport({
      ...liveReport.filters,
      kind,
      page: 1,
    });
  }

  const metrics = assessmentReportMetricCards(liveReport.metrics, role);
  const scopeFields =
    role === "FACULTY"
      ? (["subjectId", "sectionId"] as const)
      : role === "FACULTY_COORDINATOR"
        ? (["programmeId", "batchId", "semesterId", "sectionId", "subjectId"] as const)
        : undefined;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <AcademicBackLink href={backHref} label="Back to Assessments" />
        {liveReport.canExport ? (
          <Button asChild size="compact" variant="outline" disabled={livePersistence !== "READY" || allRows.length === 0}>
            <span
              data-export="csv"
              data-export-ready={livePersistence === "READY" && allRows.length > 0 ? "true" : "false"}
              title={
                livePersistence !== "READY"
                  ? "CSV export is available once Assessment persistence is wired."
                  : allRows.length === 0
                    ? "Nothing to export for these filters."
                    : "Download CSV"
              }
            >
              Export CSV
            </span>
          </Button>
        ) : null}
      </div>
      <p className="text-[13px] text-[var(--issm-muted)]">
        Operational Assessment reports for your academic scope. Marks and results are not included.
      </p>
      {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
      {liveLoadError ? (
        <AssessmentErrorState
          message={liveLoadError}
          action={
            <Button asChild size="compact" variant="outline">
              <Link href={assessmentReportHref(role, liveReport.filters)}>Try again</Link>
            </Button>
          }
        />
      ) : liveAccessNotice ? (
        <AssessmentAccessNotice message={liveAccessNotice} />
      ) : (
        <>
          <AssessmentMetricCards cards={metrics} />
          <ReportTabs role={role} report={liveReport} onSelectKind={handleSelectKind} />
          <AssessmentFilters
            key={assessmentReportHref(role, liveReport.filters)}
            basePath={assessmentReportsPath(role)}
            filters={liveReport.filters}
            options={scopeOptions}
            scopeFields={scopeFields}
            preservedParams={{ kind: liveReport.kind }}
            onSoftApply={handleSoftFilterApply}
          />
          {softPending ? (
            <p className="text-[12px] text-[var(--issm-muted)]" role="status">
              Updating assessment report…
            </p>
          ) : null}
          {liveFilterError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {liveFilterError}
            </p>
          ) : null}
          {livePersistence === "UNAVAILABLE" && liveReport.items.length === 0 && liveReport.groups.length === 0 ? (
            <AssessmentEmptyState message="Assessment reports will appear once Assessment records are available." />
          ) : allRows.length === 0 ? (
            <AssessmentEmptyState
              message="No assessments match this report."
              filtered
            />
          ) : (
            <div className="space-y-2">
              <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                <table className="academic-table min-w-[640px]" data-report-table={liveReport.kind}>
                  <caption className="sr-only">
                    {ASSESSMENT_REPORT_KIND_LABELS[liveReport.kind]} assessment report
                  </caption>
                  <thead>
                    <tr>
                      {columns.map((column) => (
                        <th key={column} scope="col">
                          {column}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={`${liveReport.kind}-${index}`}>
                        {row.map((cell, cellIndex) => (
                          <td key={`${index}-${cellIndex}`}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <DataTablePagination
                page={safeReportPage}
                totalPages={reportPageCount}
                total={allRows.length}
                pageSize={reportPageSize}
                onPageChange={softReportPage}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
