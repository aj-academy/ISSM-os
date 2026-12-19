"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AdmissionsSectionCard } from "@/components/admissions/ui";
import {
  AcademicsDeskFilterBar,
  AcademicsDeskInlineField,
  academicsDeskSelectClass,
} from "@/components/academics/desk/academics-desk-filter-bar";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { AttendanceReportRowsDeskTable } from "@/components/attendance/attendance-desk-data-tables";
import { Button } from "@/components/ui/button";
import {
  SoftDeskPageCache,
  buildSoftDeskPageKey,
  softReplaceUrl,
} from "@/lib/academics/soft-desk-page-cache";
import type { AttendanceReportKind } from "@/lib/attendance/report-query";
import { cn } from "@/lib/utils";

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
  /** RSC deferred shortage KPIs — client soft-fetches exact values. */
  metricsIncomplete?: boolean;
  columns: string[];
  rows: string[][];
  emptyMessage: string;
  total: number;
  page: number;
  pageSize?: number;
  pageCount: number;
  exportKind?: AttendanceReportKind;
  noDataCount?: number;
  errorMessage?: string;
  overviewPanel?: React.ReactNode;
  deskAuthKey?: string;
};

const deskFieldInputClass =
  "h-10 w-full border-0 bg-transparent px-2.5 font-sans text-[0.875rem] font-medium text-[var(--issm-ink)] outline-none";

function buildQuery(params: Record<string, string | undefined>) {
  const q = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) q.set(key, value);
  }
  return q.toString();
}

export function AttendanceReportsWorkspace({
  basePath,
  roleLabel,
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
  metricsIncomplete = false,
  columns,
  rows,
  emptyMessage,
  total,
  page,
  pageSize = 25,
  pageCount: _pageCount,
  exportKind,
  noDataCount,
  errorMessage,
  overviewPanel,
  deskAuthKey = "session",
}: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [liveTab, setLiveTab] = useState<ReportTabId>(activeTab);
  const [liveFilters, setLiveFilters] = useState({
    fromDate,
    toDate,
    programmeId: programmeId ?? "",
    batchId: batchId ?? "",
    semesterId: semesterId ?? "",
    sectionId: sectionId ?? "",
    search: search ?? "",
  });
  const [localFrom, setLocalFrom] = useState(fromDate);
  const [localTo, setLocalTo] = useState(toDate);
  const [localProgramme, setLocalProgramme] = useState(programmeId ?? "");
  const [localBatch, setLocalBatch] = useState(batchId ?? "");
  const [localSemester, setLocalSemester] = useState(semesterId ?? "");
  const [localSection, setLocalSection] = useState(sectionId ?? "");
  const [localSearch, setLocalSearch] = useState(search ?? "");
  const [liveColumns, setLiveColumns] = useState(columns);
  const [liveRows, setLiveRows] = useState(rows);
  const [liveTotal, setLiveTotal] = useState(total);
  const [livePage, setLivePage] = useState(page);
  const [livePageSize, setLivePageSize] = useState(pageSize);
  const [liveMetrics, setLiveMetrics] = useState(metrics);
  const [liveEmpty, setLiveEmpty] = useState(emptyMessage);
  const [liveExportKind, setLiveExportKind] = useState(exportKind);
  const [jsonPending, setJsonPending] = useState(false);
  const pageCacheRef = useRef(
    new SoftDeskPageCache<string[]>({ ttlMs: 120_000, maxEntries: 32 }),
  );
  const hydratedSnapRef = useRef<unknown>(null);
  useEffect(() => {
    const cache = pageCacheRef.current;
    return () => {
      cache.dispose();
    };
  }, []);

  useEffect(() => {
    if (liveTab !== "overview" || !metricsIncomplete) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch("/api/academics/attendance/reports/page", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role: roleLabel === "Coordinator" ? "COORDINATOR" : "ADMIN",
            tab: "overview",
            from: liveFilters.fromDate,
            to: liveFilters.toDate,
            programmeId: liveFilters.programmeId || undefined,
            batchId: liveFilters.batchId || undefined,
            semesterId: liveFilters.semesterId || undefined,
            sectionId: liveFilters.sectionId || undefined,
            includeShortage: true,
          }),
        });
        const json = (await response.json()) as {
          ok?: boolean;
          metrics?: MetricCard[];
        };
        if (cancelled) return;
        if (response.ok && json.ok !== false && Array.isArray(json.metrics)) {
          setLiveMetrics(json.metrics);
        }
        // On failure keep ellipsis placeholders — never coerce shortage KPIs to zero.
      } catch {
        /* keep incomplete markers */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    liveTab,
    metricsIncomplete,
    roleLabel,
    liveFilters.fromDate,
    liveFilters.toDate,
    liveFilters.programmeId,
    liveFilters.batchId,
    liveFilters.semesterId,
    liveFilters.sectionId,
  ]);
  const columnsByKeyRef = useRef(new Map<string, string[]>());
  const abortRef = useRef<AbortController | null>(null);
  const fetchGenRef = useRef(0);
  const [serverSnap, setServerSnap] = useState({
    activeTab,
    columns,
    rows,
    total,
    page,
    pageSize,
    metrics,
    emptyMessage,
    exportKind,
    fromDate,
    toDate,
    programmeId: programmeId ?? "",
    batchId: batchId ?? "",
    semesterId: semesterId ?? "",
    sectionId: sectionId ?? "",
    search: search ?? "",
  });
  if (
    activeTab !== serverSnap.activeTab ||
    columns !== serverSnap.columns ||
    rows !== serverSnap.rows ||
    total !== serverSnap.total ||
    page !== serverSnap.page ||
    pageSize !== serverSnap.pageSize ||
    metrics !== serverSnap.metrics ||
    emptyMessage !== serverSnap.emptyMessage ||
    exportKind !== serverSnap.exportKind ||
    fromDate !== serverSnap.fromDate ||
    toDate !== serverSnap.toDate ||
    (programmeId ?? "") !== serverSnap.programmeId ||
    (batchId ?? "") !== serverSnap.batchId ||
    (semesterId ?? "") !== serverSnap.semesterId ||
    (sectionId ?? "") !== serverSnap.sectionId ||
    (search ?? "") !== serverSnap.search
  ) {
    setServerSnap({
      activeTab,
      columns,
      rows,
      total,
      page,
      pageSize,
      metrics,
      emptyMessage,
      exportKind,
      fromDate,
      toDate,
      programmeId: programmeId ?? "",
      batchId: batchId ?? "",
      semesterId: semesterId ?? "",
      sectionId: sectionId ?? "",
      search: search ?? "",
    });
    setLiveTab(activeTab);
    setLiveFilters({
      fromDate,
      toDate,
      programmeId: programmeId ?? "",
      batchId: batchId ?? "",
      semesterId: semesterId ?? "",
      sectionId: sectionId ?? "",
      search: search ?? "",
    });
    setLiveColumns(columns);
    setLiveRows(rows);
    setLiveTotal(total);
    setLivePage(page);
    setLivePageSize(pageSize);
    setLiveMetrics(metrics);
    setLiveEmpty(emptyMessage);
    setLiveExportKind(exportKind);
  }
  useEffect(() => {
    const cache = pageCacheRef.current;
    cache.bindAuthKey(deskAuthKey);
    if (hydratedSnapRef.current !== null && hydratedSnapRef.current !== serverSnap) {
      cache.clear();
      columnsByKeyRef.current.clear();
    }
    hydratedSnapRef.current = serverSnap;
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `attendance-report:${serverSnap.activeTab}` },
      {
        page: serverSnap.page,
        pageSize: serverSnap.pageSize,
        from: serverSnap.fromDate,
        to: serverSnap.toDate,
        programmeId: serverSnap.programmeId || undefined,
        batchId: serverSnap.batchId || undefined,
        semesterId: serverSnap.semesterId || undefined,
        sectionId: serverSnap.sectionId || undefined,
        q: serverSnap.search || undefined,
      },
    );
    columnsByKeyRef.current.set(key, serverSnap.columns);
    cache.set(key, {
      rows: serverSnap.rows,
      total: serverSnap.total,
      totalExact: true,
    });
  }, [deskAuthKey, serverSnap]);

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
    const nextPageSize = overrides.pageSize ?? String(livePageSize);
    return `${basePath}?${buildQuery({
      tab: overrides.tab ?? liveTab,
      from: overrides.from ?? liveFilters.fromDate,
      to: overrides.to ?? liveFilters.toDate,
      programmeId: (overrides.programmeId ?? liveFilters.programmeId) || undefined,
      batchId: (overrides.batchId ?? liveFilters.batchId) || undefined,
      semesterId: (overrides.semesterId ?? liveFilters.semesterId) || undefined,
      sectionId: (overrides.sectionId ?? liveFilters.sectionId) || undefined,
      q: (overrides.q ?? liveFilters.search) || undefined,
      pageSize: nextPageSize !== "25" ? nextPageSize : undefined,
      page: "1",
      ...overrides,
    })}`;
  }

  function applyFilters() {
    // Soft filter apply — keyed by filter tuple in SoftDeskPageCache (no full wipe).
    void loadReportPage(1, livePageSize, {
      tab: liveTab,
      from: localFrom,
      to: localTo,
      programmeId: localProgramme || undefined,
      batchId: localBatch || undefined,
      semesterId: localSemester || undefined,
      sectionId: localSection || undefined,
      q: localSearch || undefined,
    });
  }

  async function loadReportPage(
    nextPage: number,
    nextPageSize: number,
    filterOverride?: {
      tab?: ReportTabId;
      from?: string;
      to?: string;
      programmeId?: string;
      batchId?: string;
      semesterId?: string;
      sectionId?: string;
      q?: string;
    },
  ) {
    const targetTab = filterOverride?.tab ?? liveTab;
    const from = filterOverride?.from ?? liveFilters.fromDate;
    const to = filterOverride?.to ?? liveFilters.toDate;
    const programme =
      filterOverride && "programmeId" in filterOverride
        ? filterOverride.programmeId
        : liveFilters.programmeId || undefined;
    const batch =
      filterOverride && "batchId" in filterOverride
        ? filterOverride.batchId
        : liveFilters.batchId || undefined;
    const semester =
      filterOverride && "semesterId" in filterOverride
        ? filterOverride.semesterId
        : liveFilters.semesterId || undefined;
    const section =
      filterOverride && "sectionId" in filterOverride
        ? filterOverride.sectionId
        : liveFilters.sectionId || undefined;
    const q =
      filterOverride && "q" in filterOverride
        ? filterOverride.q
        : liveFilters.search || undefined;
    softReplaceUrl(
      hrefFor({
        tab: targetTab,
        page: String(nextPage),
        pageSize: String(nextPageSize),
        from,
        to,
        programmeId: programme,
        batchId: batch,
        semesterId: semester,
        sectionId: section,
        q,
      }),
    );
    const key = buildSoftDeskPageKey(
      { authKey: deskAuthKey, resource: `attendance-report:${targetTab}` },
      {
        page: nextPage,
        pageSize: nextPageSize,
        from,
        to,
        programmeId: programme,
        batchId: batch,
        semesterId: semester,
        sectionId: section,
        q,
      },
    );
    const cached = pageCacheRef.current.get(key);
    if (cached) {
      setLiveTab(targetTab);
      const cachedCols = columnsByKeyRef.current.get(key);
      if (cachedCols) setLiveColumns(cachedCols);
      setLiveFilters({
        fromDate: from,
        toDate: to,
        programmeId: programme ?? "",
        batchId: batch ?? "",
        semesterId: semester ?? "",
        sectionId: section ?? "",
        search: q ?? "",
      });
      setLiveRows(cached.rows);
      setLiveTotal(cached.total);
      setLivePage(nextPage);
      setLivePageSize(nextPageSize);
      return;
    }
    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    const gen = ++fetchGenRef.current;
    setJsonPending(true);
    try {
      const entry = await pageCacheRef.current.load(key, async () => {
        const res = await fetch("/api/academics/attendance/reports/page", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role: roleLabel === "Coordinator" ? "COORDINATOR" : "ADMIN",
            tab: targetTab,
            from,
            to,
            programmeId: programme,
            batchId: batch,
            semesterId: semester,
            sectionId: section,
            q,
            page: nextPage,
            pageSize: nextPageSize,
            includeShortage: targetTab === "overview",
          }),
          signal: abort.signal,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          ok?: boolean;
          message?: string;
          columns?: string[];
          rows?: string[][];
          total?: number;
          metrics?: MetricCard[];
          emptyMessage?: string;
          exportKind?: AttendanceReportKind;
        };
        if (!res.ok || json.ok === false) {
          throw new Error(json.message || "Attendance report could not be loaded.");
        }
        if (json.columns) {
          columnsByKeyRef.current.set(key, json.columns);
          setLiveColumns(json.columns);
        }
        if (json.metrics) setLiveMetrics(json.metrics);
        if (json.emptyMessage) setLiveEmpty(json.emptyMessage);
        setLiveExportKind(json.exportKind);
        return {
          rows: json.rows ?? [],
          total: Number(json.total ?? 0),
          totalExact: true,
        };
      });
      if (gen !== fetchGenRef.current || abort.signal.aborted || !entry) return;
      setLiveTab(targetTab);
      setLiveFilters({
        fromDate: from,
        toDate: to,
        programmeId: programme ?? "",
        batchId: batch ?? "",
        semesterId: semester ?? "",
        sectionId: section ?? "",
        search: q ?? "",
      });
      setLiveRows(entry.rows);
      setLiveTotal(entry.total);
      setLivePage(nextPage);
      setLivePageSize(nextPageSize);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (gen !== fetchGenRef.current) return;
      startTransition(() => {
        router.push(
          hrefFor({
            tab: targetTab,
            page: String(nextPage),
            pageSize: String(nextPageSize),
            from,
            to,
            programmeId: programme,
            batchId: batch,
            semesterId: semester,
            sectionId: section,
            q,
          }),
        );
      });
    } finally {
      if (gen === fetchGenRef.current) setJsonPending(false);
    }
  }

  const exportHref = liveExportKind
    ? `/api/attendance/export?${buildQuery({
        kind: liveExportKind,
        from: liveFilters.fromDate,
        to: liveFilters.toDate,
        programmeId: liveFilters.programmeId || undefined,
        batchId: liveFilters.batchId || undefined,
        semesterId: liveFilters.semesterId || undefined,
        sectionId: liveFilters.sectionId || undefined,
        q: liveFilters.search || undefined,
      })}`
    : null;

  const showSectionFilter =
    liveTab === "section" ||
    liveTab === "shortage" ||
    liveTab === "subject" ||
    liveTab === "period" ||
    liveTab === "daily" ||
    liveTab === "pending";

  const kpiItems = useMemo(
    () =>
      (liveMetrics ?? []).map((metric, index) => ({
        key: metric.label,
        label: metric.label,
        value: metric.value,
        active: index === 0,
      })),
    [liveMetrics],
  );

  const activeTabLabel = tabs.find((tab) => tab.id === liveTab)?.label ?? "Report";

  return (
    <div className="space-y-3">
      <div
        className="inline-flex flex-wrap rounded-md border border-[var(--issm-line)] bg-white p-0.5"
        role="tablist"
        aria-label="Attendance reports"
      >
        {tabs.map((tab) => {
          const canSoftSwitch =
            tab.id !== "ops" &&
            tab.id !== "overview" &&
            liveTab !== "ops" &&
            liveTab !== "overview";
          return (
            <Link
              key={tab.id}
              href={`${basePath}?${buildQuery({
                tab: tab.id,
                from: liveFilters.fromDate,
                to: liveFilters.toDate,
                programmeId: liveFilters.programmeId || undefined,
                batchId: liveFilters.batchId || undefined,
                semesterId: liveFilters.semesterId || undefined,
                sectionId: liveFilters.sectionId || undefined,
                q: liveFilters.search || undefined,
                ...(livePageSize !== 25 ? { pageSize: String(livePageSize) } : {}),
              })}`}
              role="tab"
              aria-selected={liveTab === tab.id}
              onClick={(event) => {
                if (!canSoftSwitch) return;
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                ) {
                  return;
                }
                event.preventDefault();
                void loadReportPage(1, livePageSize, {
                  tab: tab.id,
                  from: liveFilters.fromDate,
                  to: liveFilters.toDate,
                  programmeId: liveFilters.programmeId || undefined,
                  batchId: liveFilters.batchId || undefined,
                  semesterId: liveFilters.semesterId || undefined,
                  sectionId: liveFilters.sectionId || undefined,
                  q: liveFilters.search || undefined,
                });
              }}
              className={cn(
                "rounded-[5px] px-3 py-1.5 text-[13px] font-semibold",
                liveTab === tab.id
                  ? "bg-[var(--issm-ink)] text-white"
                  : "text-[var(--issm-muted)] hover:bg-accent hover:text-[var(--issm-ink)]",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      {liveTab !== "ops" ? (
        <form
          data-issm-confirm="save"
          onSubmit={(event) => {
            event.preventDefault();
            applyFilters();
          }}
        >
          <AcademicsDeskFilterBar
            busy={pending}
            onGo={applyFilters}
            filtersSlot={
              exportHref ? (
                <Button asChild size="compact" variant="outline" className="h-10 rounded-[2px]">
                  <a href={exportHref}>Export CSV</a>
                </Button>
              ) : null
            }
            fields={
              <>
                <AcademicsDeskInlineField label="From" className="sm:max-w-[12rem]">
                  <input
                    type="date"
                    value={localFrom}
                    onChange={(e) => setLocalFrom(e.target.value)}
                    className={deskFieldInputClass}
                    aria-label="From date"
                  />
                </AcademicsDeskInlineField>
                <AcademicsDeskInlineField label="To" className="sm:max-w-[12rem]">
                  <input
                    type="date"
                    value={localTo}
                    onChange={(e) => setLocalTo(e.target.value)}
                    className={deskFieldInputClass}
                    aria-label="To date"
                  />
                </AcademicsDeskInlineField>
                <AcademicsDeskInlineField label="Programme" className="sm:min-w-[10rem] sm:flex-1">
                  <select
                    value={localProgramme}
                    onChange={(e) => {
                      setLocalProgramme(e.target.value);
                      setLocalBatch("");
                      setLocalSemester("");
                      setLocalSection("");
                    }}
                    className={academicsDeskSelectClass}
                    aria-label="Programme"
                  >
                    <option value="">All</option>
                    {filterOptions.programmes.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label}
                      </option>
                    ))}
                  </select>
                </AcademicsDeskInlineField>
                {showSectionFilter ? (
                  <>
                    <AcademicsDeskInlineField label="Batch" className="sm:max-w-[10rem]">
                      <select
                        value={localBatch}
                        onChange={(e) => {
                          setLocalBatch(e.target.value);
                          setLocalSection("");
                        }}
                        className={academicsDeskSelectClass}
                        aria-label="Batch"
                      >
                        <option value="">All</option>
                        {batches.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.label}
                          </option>
                        ))}
                      </select>
                    </AcademicsDeskInlineField>
                    <AcademicsDeskInlineField label="Semester" className="sm:max-w-[10rem]">
                      <select
                        value={localSemester}
                        onChange={(e) => {
                          setLocalSemester(e.target.value);
                          setLocalSection("");
                        }}
                        className={academicsDeskSelectClass}
                        aria-label="Semester"
                      >
                        <option value="">All</option>
                        {semesters.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.label}
                          </option>
                        ))}
                      </select>
                    </AcademicsDeskInlineField>
                    <AcademicsDeskInlineField label="Section" className="sm:max-w-[10rem]">
                      <select
                        value={localSection}
                        onChange={(e) => setLocalSection(e.target.value)}
                        className={academicsDeskSelectClass}
                        aria-label="Section"
                      >
                        <option value="">All</option>
                        {sections.map((row) => (
                          <option key={row.id} value={row.id}>
                            {row.label}
                          </option>
                        ))}
                      </select>
                    </AcademicsDeskInlineField>
                  </>
                ) : null}
                {liveTab !== "overview" && liveTab !== "period" && liveTab !== "pending" ? (
                  <AcademicsDeskInlineField label="Search" className="sm:min-w-[12rem] sm:flex-1">
                    <input
                      type="search"
                      value={localSearch}
                      onChange={(e) => setLocalSearch(e.target.value)}
                      placeholder="Name or register no."
                      className={deskFieldInputClass}
                      aria-label="Search"
                    />
                  </AcademicsDeskInlineField>
                ) : null}
              </>
            }
          />
        </form>
      ) : null}

      {errorMessage ? <p className="text-[13px] text-destructive">{errorMessage}</p> : null}

      {liveTab === "overview" || liveTab === "ops" ? (
        overviewPanel ? (
          <AdmissionsSectionCard
            title={liveTab === "ops" ? "Operations" : "Overview"}
            className={pending ? "opacity-60" : undefined}
          >
            <div className="space-y-3">
              {metrics && metrics.length > 0 ? (
                <AcademicsDeskKpiChips items={kpiItems} ariaLabel="Attendance overview metrics" />
              ) : null}
              {overviewPanel}
            </div>
          </AdmissionsSectionCard>
        ) : metrics && metrics.length > 0 ? (
          <AdmissionsSectionCard title="Overview">
            <AcademicsDeskKpiChips items={kpiItems} ariaLabel="Attendance overview metrics" />
          </AdmissionsSectionCard>
        ) : null
      ) : null}

      {typeof noDataCount === "number" && noDataCount > 0 ? (
        <p className="text-[12px] text-[var(--issm-muted)]">
          {noDataCount} student{noDataCount === 1 ? "" : "s"} with no attendance data (excluded from
          shortage).
        </p>
      ) : null}

      {liveTab !== "ops" && liveTab !== "overview" ? (
        <AdmissionsSectionCard
          title={activeTabLabel}
          className={pending || jsonPending ? "opacity-60" : undefined}
        >
          <div className="space-y-3">
            {liveMetrics && liveMetrics.length > 0 ? (
              <AcademicsDeskKpiChips items={kpiItems} ariaLabel="Attendance report metrics" />
            ) : null}
            {liveRows.length === 0 ? (
              <p className="py-4 text-[13px] text-[var(--issm-muted)]">{liveEmpty}</p>
            ) : (
              <AttendanceReportRowsDeskTable
                tableId={`attendance-report-${liveTab}`}
                columns={liveColumns}
                rows={liveRows}
                total={liveTotal}
                page={livePage}
                pageSize={livePageSize}
                search={liveFilters.search}
                pending={pending || jsonPending}
                emptyMessage={liveEmpty}
                onPageChange={({ page: nextPage, pageSize: nextPageSize }) => {
                  void loadReportPage(nextPage, nextPageSize);
                }}
              />
            )}
          </div>
        </AdmissionsSectionCard>
      ) : null}
    </div>
  );
}