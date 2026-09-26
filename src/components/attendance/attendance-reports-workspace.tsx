"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { AcademicPagination } from "@/components/academic/academic-pagination";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { AttendanceReportKind } from "@/lib/attendance/report-query";

export type ReportTabId =
  | "overview"
  | "shortage"
  | "subject"
  | "section"
  | "period"
  | "daily"
  | "pending"
  | "corrections"
  | "ops";

type FilterOption = { id: string; label: string; programmeId?: string; batchId?: string; semesterId?: string };

type MetricCard = { label: string; value: string | number };

type Props = {
  basePath: string;
  roleLabel: "Admin" | "Coordinator";
  tabs: Array<{ id: ReportTabId; label: string }>;
  activeTab: ReportTabId;
  fromDate: string;
  toDate: string;
  programmeId?: string;
  batchId?: string;
  semesterId?: string;
  sectionId?: string;
  search?: string;
  filterOptions: {
    programmes: FilterOption[];
    batches: FilterOption[];
    semesters: FilterOption[];
    sections: FilterOption[];
  };
  metrics?: MetricCard[];
  columns: string[];
  rows: string[][];
  emptyMessage: string;
  total: number;
  page: number;
  pageCount: number;
  exportKind?: AttendanceReportKind;
  noDataCount?: number;
  errorMessage?: string;
  overviewPanel?: React.ReactNode;
};

function buildQuery(params: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) q.set(key, value);
  }
  return q.toString();
}

export function AttendanceReportsWorkspace({
  basePath,
  tabs,
  activeTab,
  fromDate,
  toDate,
  programmeId,
  batchId,
  semesterId,
  sectionId,
  search,
  filterOptions,
  metrics,
  columns,
  rows,
  emptyMessage,
  total,
  page,
  pageCount,
  exportKind,
  noDataCount,
  errorMessage,
  overviewPanel,
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [localFrom, setLocalFrom] = useState(fromDate);
  const [localTo, setLocalTo] = useState(toDate);
  const [localProgramme, setLocalProgramme] = useState(programmeId ?? "");
  const [localBatch, setLocalBatch] = useState(batchId ?? "");
  const [localSemester, setLocalSemester] = useState(semesterId ?? "");
  const [localSection, setLocalSection] = useState(sectionId ?? "");
  const [localSearch, setLocalSearch] = useState(search ?? "");

  const batches = useMemo(
    () =>
      filterOptions.batches.filter(
        (row) => !localProgramme || row.programmeId === localProgramme,
      ),
    [filterOptions.batches, localProgramme],
  );
  const semesters = useMemo(
    () =>
      filterOptions.semesters.filter(
        (row) => !localProgramme || row.programmeId === localProgramme,
      ),
    [filterOptions.semesters, localProgramme],
  );
  const sections = useMemo(
    () =>
      filterOptions.sections.filter((row) => {
        if (localBatch && row.batchId !== localBatch) return false;
        if (localSemester && row.semesterId !== localSemester) return false;
        return true;
      }),
    [filterOptions.sections, localBatch, localSemester],
  );

  function hrefFor(overrides: Record<string, string | undefined>) {
    return `${basePath}?${buildQuery({
      tab: activeTab,
      from: localFrom,
      to: localTo,
      programmeId: localProgramme || undefined,
      batchId: localBatch || undefined,
      semesterId: localSemester || undefined,
      sectionId: localSection || undefined,
      q: localSearch || undefined,
      page: "1",
      ...overrides,
    })}`;
  }

  function applyFilters(event: React.FormEvent) {
    event.preventDefault();
    startTransition(() => {
      router.push(hrefFor({ page: "1" }));
    });
  }

  const exportHref = exportKind
    ? `/api/attendance/export?${buildQuery({
        kind: exportKind,
        from: fromDate,
        to: toDate,
        programmeId,
        batchId,
        semesterId,
        sectionId,
        q: search,
      })}`
    : null;

  const showSectionFilter =
    activeTab === "section" ||
    activeTab === "shortage" ||
    activeTab === "subject" ||
    activeTab === "period" ||
    activeTab === "daily" ||
    activeTab === "pending";

  return (
    <div className="space-y-3">
      <div
        className="inline-flex flex-wrap rounded-md border border-[var(--issm-line)] bg-white p-0.5"
        role="tablist"
        aria-label="Attendance reports"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            href={`${basePath}?${buildQuery({
              tab: tab.id,
              from: fromDate,
              to: toDate,
              programmeId,
              batchId,
              semesterId,
              sectionId,
              q: search,
            })}`}
            role="tab"
            aria-selected={activeTab === tab.id}
            className={cn(
              "rounded-[5px] px-3 py-1.5 text-[13px] font-semibold",
              activeTab === tab.id
                ? "bg-[var(--issm-ink)] text-white"
                : "text-[var(--issm-muted)] hover:bg-accent hover:text-[var(--issm-ink)]",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      {activeTab !== "ops" ? (
        <form
          onSubmit={applyFilters}
          className="flex flex-wrap items-end gap-2 rounded-md border border-[var(--issm-line)] bg-white p-2"
        >
          <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
            From
            <input
              type="date"
              value={localFrom}
              onChange={(e) => setLocalFrom(e.target.value)}
              className="block h-8 rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
            />
          </label>
          <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
            To
            <input
              type="date"
              value={localTo}
              onChange={(e) => setLocalTo(e.target.value)}
              className="block h-8 rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
            />
          </label>
          <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
            Programme
            <select
              value={localProgramme}
              onChange={(e) => {
                setLocalProgramme(e.target.value);
                setLocalBatch("");
                setLocalSemester("");
                setLocalSection("");
              }}
              className="block h-8 min-w-[140px] rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
            >
              <option value="">All</option>
              {filterOptions.programmes.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.label}
                </option>
              ))}
            </select>
          </label>
          {showSectionFilter ? (
            <>
              <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
                Batch
                <select
                  value={localBatch}
                  onChange={(e) => {
                    setLocalBatch(e.target.value);
                    setLocalSection("");
                  }}
                  className="block h-8 min-w-[120px] rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
                >
                  <option value="">All</option>
                  {batches.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
                Semester
                <select
                  value={localSemester}
                  onChange={(e) => {
                    setLocalSemester(e.target.value);
                    setLocalSection("");
                  }}
                  className="block h-8 min-w-[120px] rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
                >
                  <option value="">All</option>
                  {semesters.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
                Section
                <select
                  value={localSection}
                  onChange={(e) => setLocalSection(e.target.value)}
                  className="block h-8 min-w-[120px] rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
                >
                  <option value="">All</option>
                  {sections.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          ) : null}
          {activeTab !== "overview" && activeTab !== "period" && activeTab !== "pending" ? (
            <label className="space-y-1 text-[12px] text-[var(--issm-muted)]">
              Search
              <input
                type="search"
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                placeholder="Name or register no."
                className="block h-8 min-w-[160px] rounded-md border border-[var(--issm-line)] px-2 text-[13px]"
              />
            </label>
          ) : null}
          <Button type="submit" size="sm" disabled={pending} className="h-8">
            Apply
          </Button>
          {exportHref ? (
            <Button asChild size="sm" variant="outline" className="h-8">
              <a href={exportHref}>Export CSV</a>
            </Button>
          ) : null}
        </form>
      ) : null}

      {errorMessage ? <p className="text-[13px] text-destructive">{errorMessage}</p> : null}

      {metrics && metrics.length > 0 ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {metrics.map((metric) => (
            <div
              key={metric.label}
              className="rounded-md border border-[var(--issm-line)] bg-white px-3 py-2"
            >
              <p className="text-[12px] text-[var(--issm-muted)]">{metric.label}</p>
              <p className="text-[16px] font-semibold">{metric.value}</p>
            </div>
          ))}
        </div>
      ) : null}

      {typeof noDataCount === "number" && noDataCount > 0 ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          {noDataCount} student{noDataCount === 1 ? "" : "s"} with no attendance data (excluded from
          shortage).
        </p>
      ) : null}

      {overviewPanel}

      {activeTab !== "ops" && activeTab !== "overview" ? (
        <div className="space-y-2">
          {rows.length === 0 ? (
            <p className="py-4 text-[13px] text-[var(--issm-muted)]">{emptyMessage}</p>
          ) : (
            <>
              <div className="academic-table-wrap scrollbar-hidden">
                <table className="academic-table min-w-[720px]">
                  <thead>
                    <tr>
                      {columns.map((col) => (
                        <th key={col}>{col}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => (
                      <tr key={`${index}:${row[0]}`}>
                        {row.map((cell, cellIndex) => (
                          <td key={`${index}:${cellIndex}`}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <AcademicPagination
                total={total}
                page={page}
                pageCount={pageCount}
                previousHref={hrefFor({ page: String(Math.max(1, page - 1)) })}
                nextHref={hrefFor({ page: String(Math.min(pageCount, page + 1)) })}
              />
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
