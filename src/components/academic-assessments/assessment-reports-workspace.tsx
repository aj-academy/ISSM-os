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
import { DEFAULT_PAGE_SIZE } from "@/lib/pagination";
import { Button } from "@/components/ui/button";
import type { AssessmentScopeOptions } from "@/lib/academic/assessment-form";
import {
  ASSESSMENT_REPORT_KIND_LABELS,
  FACULTY_ASSESSMENT_REPORT_KINDS,
  ASSESSMENT_REPORT_KINDS,
  assessmentReportHref,
  assessmentReportMetricCards,
  assessmentReportTableColumns,
  assessmentReportTableRows,
  assessmentReportsPath,
  type AssessmentReportKind,
  type AssessmentReportRole,
  type AssessmentReportViewModel,
} from "@/lib/academic/assessment-reports";
import type { AssessmentPersistenceState } from "@/lib/academic/assessment-service-contract";

function reportKindsFor(role: AssessmentReportRole): readonly AssessmentReportKind[] {
  return role === "FACULTY" ? FACULTY_ASSESSMENT_REPORT_KINDS : ASSESSMENT_REPORT_KINDS;
}

function ReportTabs({
  role,
  report,
}: {
  role: AssessmentReportRole;
  report: AssessmentReportViewModel;
}) {
  return (
    <nav aria-label="Assessment report kinds">
      <ul className="flex flex-wrap gap-1 border-b border-[var(--issm-line)]">
        {reportKindsFor(role).map((kind) => {
          const current = report.kind === kind;
          return (
            <li key={kind}>
              <Link
                href={assessmentReportHref(role, report.filters, { kind, page: 1 })}
                aria-current={current ? "page" : undefined}
                data-report-kind={kind}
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
}) {
  const backHref = assessmentReportsPath(role).replace(/\/reports$/, "");
  const columns = assessmentReportTableColumns(report.kind);
  const allRows = assessmentReportTableRows(report, timeZone);
  const reportPage = Math.max(1, report.filters.page);
  const reportPageSize = DEFAULT_PAGE_SIZE;
  const reportPageCount = Math.max(1, Math.ceil(allRows.length / reportPageSize));
  const safeReportPage = Math.min(reportPage, reportPageCount);
  const rows = allRows.slice(
    (safeReportPage - 1) * reportPageSize,
    safeReportPage * reportPageSize,
  );
  const metrics = assessmentReportMetricCards(report.metrics, role);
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
        {report.canExport ? (
          <Button asChild size="compact" variant="outline" disabled={persistence !== "READY" || allRows.length === 0}>
            <span
              data-export="csv"
              data-export-ready={persistence === "READY" && allRows.length > 0 ? "true" : "false"}
              title={
                persistence !== "READY"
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
      {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
      {loadError ? (
        <AssessmentErrorState
          message={loadError}
          action={
            <Button asChild size="compact" variant="outline">
              <Link href={assessmentReportHref(role, report.filters)}>Try again</Link>
            </Button>
          }
        />
      ) : accessNotice ? (
        <AssessmentAccessNotice message={accessNotice} />
      ) : (
        <>
          <AssessmentMetricCards cards={metrics} />
          <ReportTabs role={role} report={report} />
          <AssessmentFilters
            key={assessmentReportHref(role, report.filters)}
            basePath={assessmentReportsPath(role)}
            filters={report.filters}
            options={scopeOptions}
            scopeFields={scopeFields}
            preservedParams={{ kind: report.kind }}
          />
          {filterError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {filterError}
            </p>
          ) : null}
          {persistence === "UNAVAILABLE" && report.items.length === 0 && report.groups.length === 0 ? (
            <AssessmentEmptyState message="Assessment reports will appear once Assessment records are available." />
          ) : allRows.length === 0 ? (
            <AssessmentEmptyState
              message="No assessments match this report."
              filtered
            />
          ) : (
            <div className="space-y-2">
              <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                <table className="academic-table min-w-[640px]" data-report-table={report.kind}>
                  <caption className="sr-only">
                    {ASSESSMENT_REPORT_KIND_LABELS[report.kind]} assessment report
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
                      <tr key={`${report.kind}-${index}`}>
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
                previousHref={assessmentReportHref(role, report.filters, {
                  page: Math.max(1, safeReportPage - 1),
                })}
                nextHref={assessmentReportHref(role, report.filters, {
                  page: safeReportPage + 1,
                })}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
