"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IssmLoader } from "@/components/ux/issm-loader";
import {
  IMPORT_ROW_FILTERS,
  IMPORT_ROW_PAGE_SIZES,
  IMPORT_ROW_STATUS_LABELS,
  parseImportRowPageSize,
  visibleRowWindow,
  type ImportPreviewRow,
  type ImportRowFilter,
  type ImportRowPageSize,
  type ImportRowsPage,
} from "@/lib/imports/import-rows";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState } from "react";

const FILTER_LABELS: Record<ImportRowFilter, string> = {
  ALL: "All",
  VALID: "Valid",
  INVALID: "Invalid",
  CONFLICT: "Conflict",
  IMPORTED: "Imported",
  FAILED: "Failed",
};

const STATUS_CLASSES: Record<string, string> = {
  VALID: "border-sky-200 bg-sky-50 text-sky-900",
  IMPORTED: "border-emerald-200 bg-emerald-50 text-emerald-900",
  INVALID: "border-red-200 bg-red-50 text-red-900",
  FAILED: "border-red-200 bg-red-50 text-red-900",
  SKIPPED_DUPLICATE: "border-amber-200 bg-amber-50 text-amber-900",
};

/** Above this many rows only the visible ones are mounted, at a fixed height. */
const WINDOW_THRESHOLD = 100;
const ROW_HEIGHT = 56;
const VIEWPORT_HEIGHT = 600;

type RowQuery = { page: number; pageSize: ImportRowPageSize; filter: ImportRowFilter; search: string };

const INITIAL_QUERY: RowQuery = { page: 1, pageSize: 25, filter: "ALL", search: "" };

export function ImportRowsTable({
  jobId,
  firstPage,
  counts,
  version,
}: {
  jobId: string;
  firstPage: ImportRowsPage | null;
  counts: Record<ImportRowFilter, number>;
  /** Increase to reload the current page, for example after rows were imported. */
  version: number;
}) {
  const [query, setQuery] = useState(INITIAL_QUERY);
  const [searchText, setSearchText] = useState("");
  const [attempt, setAttempt] = useState(0);
  const requestKey = JSON.stringify([query, version, attempt]);
  const [loaded, setLoaded] = useState<{ key: string; page: ImportRowsPage | null; error?: string }>({
    key: firstPage ? JSON.stringify([INITIAL_QUERY, version, 0]) : "",
    page: firstPage,
  });
  const loadedKeyRef = useRef(loaded.key);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (loadedKeyRef.current === requestKey) return;
    const abort = new AbortController();
    const finish = (next: { page?: ImportRowsPage; error?: string }) => {
      if (abort.signal.aborted) return;
      loadedKeyRef.current = requestKey;
      setLoaded((prev) => ({ key: requestKey, page: next.page ?? prev.page, error: next.error }));
    };
    const params = new URLSearchParams({
      page: String(query.page),
      pageSize: String(query.pageSize),
      filter: query.filter,
      search: query.search,
    });
    fetch(`/api/academics/admin/imports/${jobId}/rows?${params}`, {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (res) => {
        const body = (await res.json()) as ImportRowsPage & { ok?: boolean; message?: string };
        if (!res.ok || !body.ok) finish({ error: body.message ?? "Import rows could not be loaded." });
        else finish({ page: body });
      })
      .catch(() => finish({ error: "Import rows could not be loaded." }));
    return () => abort.abort();
  }, [jobId, query, requestKey]);

  useEffect(
    () => () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    },
    [],
  );

  function update(patch: Partial<RowQuery>) {
    setQuery((prev) => ({ ...prev, page: 1, ...patch }));
    setScrollTop(0);
    scrollRef.current?.scrollTo({ top: 0 });
  }

  const loading = loaded.key !== requestKey;
  const rows = loaded.page?.rows ?? [];
  const total = loaded.page?.total ?? 0;
  const pageSize = query.pageSize === "ALL" ? Math.max(1, total) : query.pageSize;
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  const firstShown = total === 0 ? 0 : (query.page - 1) * pageSize + 1;
  const windowed = rows.length > WINDOW_THRESHOLD;
  const range = windowed
    ? visibleRowWindow({
        scrollTop,
        viewportHeight: VIEWPORT_HEIGHT,
        rowHeight: ROW_HEIGHT,
        total: rows.length,
      })
    : { start: 0, end: rows.length };

  return (
    <section className="space-y-3" aria-label="Import rows">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filter rows by status">
          {IMPORT_ROW_FILTERS.map((filter) => (
            <Button
              key={filter}
              type="button"
              size="compact"
              variant={query.filter === filter ? "default" : "outline"}
              aria-pressed={query.filter === filter}
              onClick={() => update({ filter })}
            >
              {FILTER_LABELS[filter]} ({counts[filter]})
            </Button>
          ))}
        </div>
        <Input
          type="search"
          className="ml-auto w-full sm:w-72"
          placeholder="Search name, register number or email"
          aria-label="Search import rows"
          value={searchText}
          onChange={(event) => {
            const value = event.target.value;
            setSearchText(value);
            if (searchTimer.current) clearTimeout(searchTimer.current);
            searchTimer.current = setTimeout(() => update({ search: value.trim() }), 300);
          }}
        />
        <label className="flex items-center gap-2 text-[12px] text-[var(--issm-muted)]">
          Rows per page
          <select
            className="h-[var(--issm-adm-control-h)] rounded-[var(--issm-radius-control)] border border-input bg-white px-2 text-[length:var(--issm-adm-body)] text-[var(--issm-ink)]"
            value={String(query.pageSize)}
            onChange={(event) => update({ pageSize: parseImportRowPageSize(event.target.value) })}
          >
            {IMPORT_ROW_PAGE_SIZES.map((size) => (
              <option key={size} value={String(size)}>
                {size === "ALL" ? "All" : size}
              </option>
            ))}
          </select>
        </label>
      </div>

      {loaded.error && !loading ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-destructive" role="alert">
          {loaded.error}
          <Button type="button" size="compact" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : null}

      <div
        ref={scrollRef}
        className="overflow-auto rounded-md border border-[var(--issm-line)]"
        style={{ maxHeight: VIEWPORT_HEIGHT }}
        onScroll={windowed ? (event) => setScrollTop(event.currentTarget.scrollTop) : undefined}
        tabIndex={0}
        aria-busy={loading}
      >
        <table className="w-full min-w-[960px] text-left text-[13px]" aria-rowcount={total + 1}>
          <thead className="sticky top-0 z-10 bg-[#f7f8fb] text-[12px] text-[var(--issm-muted)]">
            <tr>
              <th scope="col" className="w-20 px-3 py-2">Excel row</th>
              <th scope="col" className="px-3 py-2">Register / ID</th>
              <th scope="col" className="px-3 py-2">Name</th>
              <th scope="col" className="px-3 py-2">Email</th>
              <th scope="col" className="px-3 py-2">Class</th>
              <th scope="col" className="w-24 px-3 py-2">Status</th>
              <th scope="col" className="w-[30%] px-3 py-2">Details</th>
            </tr>
          </thead>
          <tbody>
            {range.start > 0 ? <SpacerRow height={range.start * ROW_HEIGHT} /> : null}
            {rows.slice(range.start, range.end).map((row, index) => (
              <PreviewRow
                key={row.id}
                row={row}
                fixedHeight={windowed}
                rowIndex={firstShown + range.start + index + 1}
              />
            ))}
            {range.end < rows.length ? (
              <SpacerRow height={(rows.length - range.end) * ROW_HEIGHT} />
            ) : null}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center text-[var(--issm-muted)]">
                  {loading ? <IssmLoader label="Loading rows" /> : "No rows match this view."}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--issm-muted)]">
        <span role="status">
          {total === 0
            ? "0 rows"
            : `Showing ${firstShown} to ${firstShown + rows.length - 1} of ${total} rows`}
        </span>
        {loading && rows.length > 0 ? <IssmLoader label="Updating" /> : null}
        {lastPage > 1 ? (
          <div className="ml-auto flex items-center gap-2">
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={loading || query.page <= 1}
              onClick={() => update({ page: query.page - 1 })}
            >
              Previous
            </Button>
            <span>
              Page {query.page} of {lastPage}
            </span>
            <Button
              type="button"
              size="compact"
              variant="outline"
              disabled={loading || query.page >= lastPage}
              onClick={() => update({ page: query.page + 1 })}
            >
              Next
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function SpacerRow({ height }: { height: number }) {
  return (
    <tr aria-hidden>
      <td colSpan={7} style={{ height, padding: 0 }} />
    </tr>
  );
}

function PreviewRow({
  row,
  fixedHeight,
  rowIndex,
}: {
  row: ImportPreviewRow;
  fixedHeight: boolean;
  rowIndex: number;
}) {
  const details = row.errors.join(" ");
  const clip = fixedHeight ? "line-clamp-2" : "";
  return (
    <tr
      className="border-t border-[var(--issm-line)] align-middle"
      style={fixedHeight ? { height: ROW_HEIGHT } : undefined}
      aria-rowindex={rowIndex}
    >
      <td className="px-3 py-1.5 tabular-nums">{row.rowNumber}</td>
      <td className="px-3 py-1.5">{row.identifier || "—"}</td>
      <td className="px-3 py-1.5">
        <span className={clip} title={row.name}>{row.name || "—"}</span>
      </td>
      <td className="px-3 py-1.5">
        <span className={fixedHeight ? "line-clamp-1 break-all" : "break-all"} title={row.email}>
          {row.email || "—"}
        </span>
        {row.emailWarning ? (
          <span
            className={cn("block text-[11px] text-amber-800", fixedHeight && "line-clamp-1")}
            title={row.emailWarning}
          >
            {row.emailWarning}
          </span>
        ) : null}
      </td>
      <td className="px-3 py-1.5">
        <span className={clip} title={row.placement}>{row.placement || "—"}</span>
      </td>
      <td className="px-3 py-1.5">
        <span
          className={cn(
            "inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium",
            STATUS_CLASSES[row.status] ?? "border-[var(--issm-line)]",
          )}
        >
          {IMPORT_ROW_STATUS_LABELS[row.status] ?? row.status}
        </span>
      </td>
      <td className="px-3 py-1.5">
        <span className={clip} title={details}>{details || "—"}</span>
      </td>
    </tr>
  );
}
