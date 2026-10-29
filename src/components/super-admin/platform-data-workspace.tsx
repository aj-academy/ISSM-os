"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react";
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  DataTablePagination,
  DataTableSearch,
  ScopeBadge,
  TableSortHeader,
  type DataScopeKind,
} from "@/components/data-table";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { TableHeaderFilter, type HeaderFilterOption } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import type { PlatformDataListResult } from "@/server/services/global-admin/platform-data";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import { cn } from "@/lib/utils";

export type PlatformDataTab = {
  key: string;
  label: string;
  /** Per-tab scope override; falls back to workspace scope. */
  scopeKind?: DataScopeKind;
  scopeLabel?: string;
};

export type PlatformDataColumn = {
  key: string;
  header: string;
  className?: string;
  /** When set, column header becomes a TableHeaderFilter. */
  filterParam?: string;
  filterOptions?: HeaderFilterOption[];
  /** When set, column header becomes sortable (URL `sort`). */
  sortKey?: string;
  priority?: "primary" | "secondary";
  render?: (row: Record<string, unknown>) => ReactNode;
};

const SENSITIVE_KEY = /secret|password|token|api[_-]?key|credential|private[_-]?key/i;

function formatWhen(value: unknown, timeZone: string | null) {
  if (typeof value !== "string" || !value) return "—";
  return formatInstantInTimeZone(value, timeZone);
}

const TIMESTAMP_KEYS = new Set([
  "created_at",
  "submitted_at",
  "confirmed_at",
  "registration_deadline",
  "offer_date",
  "completed_at",
  "attendance_date",
  "updated_at",
]);

function formatCellValue(key: string, value: unknown, timeZone: string | null): string {
  if (value == null || value === "") return "—";
  if (TIMESTAMP_KEYS.has(key)) return formatWhen(value, timeZone);
  if (key === "storage_path" && typeof value === "string") {
    const parts = value.split(/[/\\]/);
    return parts[parts.length - 1] || "—";
  }
  if (SENSITIVE_KEY.test(key)) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}

function detailEntries(row: Record<string, unknown>, timeZone: string | null) {
  return Object.entries(row)
    .filter(([key]) => !SENSITIVE_KEY.test(key))
    .map(([key, value]) => ({
      key,
      value: formatCellValue(key, value, timeZone),
    }));
}

function defaultRowTitle(row: Record<string, unknown>) {
  const name =
    row.full_name ??
    row.display_name ??
    row.student ??
    row.applicant ??
    row.name ??
    row.title ??
    row.code ??
    row.register_number ??
    row.employee_id ??
    row.email;
  if (typeof name === "string" && name.trim()) return name;
  if (typeof row.id === "string") return `Record ${row.id.slice(0, 8)}…`;
  return "Record details";
}

function defaultRowSubtitle(row: Record<string, unknown>, timeZone: string | null) {
  if (typeof row.status === "string") return row.status;
  if (typeof row.created_at === "string") return formatWhen(row.created_at, timeZone);
  return undefined;
}

function primaryColumns(columns: PlatformDataColumn[]) {
  const marked = columns.filter((column) => column.priority === "primary");
  if (marked.length > 0) return marked.slice(0, 3);
  return columns.slice(0, 3);
}

export function PlatformDataWorkspace({
  tabs,
  columns,
  listResult,
  loadError,
  emptyMessage = "No records match the current filters.",
  staticPanels,
  timeZone = null,
  detailTitle = defaultRowTitle,
  detailSubtitle,
  scopeKind = "campus",
  scopeLabel,
  datasetParam = "dataset",
}: {
  tabs: PlatformDataTab[];
  columns: PlatformDataColumn[];
  listResult: PlatformDataListResult<Record<string, unknown>>;
  loadError?: string;
  emptyMessage?: string;
  timeZone?: string | null;
  staticPanels?: Record<
    string,
    {
      sections: Array<{
        title: string;
        columns: PlatformDataColumn[];
        rows: Record<string, unknown>[];
        emptyMessage?: string;
        scopeKind?: DataScopeKind;
        scopeLabel?: string;
      }>;
    }
  >;
  detailTitle?: (row: Record<string, unknown>) => string;
  detailSubtitle?: (row: Record<string, unknown>) => string | undefined;
  scopeKind?: DataScopeKind;
  scopeLabel?: string;
  /** Query key for the active dataset tab. Accepts legacy `tab` as fallback. */
  datasetParam?: string;
}) {
  const resolveSubtitle =
    detailSubtitle ?? ((row: Record<string, unknown>) => defaultRowSubtitle(row, timeZone));
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);

  const datasetFromUrl =
    searchParams.get(datasetParam) ?? searchParams.get("tab") ?? tabs[0]?.key ?? "";
  const q = searchParams.get("q") ?? "";
  const sort = searchParams.get("sort");
  const pageSize = Number(searchParams.get("pageSize") ?? listResult.pageSize) || listResult.pageSize;

  const activeTabDef = tabs.find((tab) => tab.key === datasetFromUrl) ?? tabs[0];
  const staticPanel = staticPanels?.[activeTabDef?.key ?? ""];
  const isTableTab = !staticPanel;
  const activeScopeKind = activeTabDef?.scopeKind ?? scopeKind;
  const activeScopeLabel =
    activeTabDef?.scopeLabel ??
    scopeLabel ??
    (activeScopeKind === "institution" ? "Institution-wide" : "Selected campus");

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    if (datasetParam !== "tab") next.delete("tab");
    if (!("page" in patch)) next.delete("page");
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  const tableRows = useMemo(() => listResult.items, [listResult.items]);
  const mobileColumns = primaryColumns(columns);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <ScopeBadge kind={activeScopeKind} label={activeScopeLabel} />
        {pending ? (
          <span className="text-xs text-muted-foreground" aria-live="polite">
            Updating…
          </span>
        ) : null}
      </div>

      {loadError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
          data-testid="data-error-state"
        >
          {loadError}
        </div>
      ) : null}

      <div
        className="flex min-w-0 max-w-full gap-1 overflow-x-auto pb-1 max-[1024px]:[contain:inline-size]"
        role="tablist"
        aria-label="Datasets"
      >
        {tabs.map((tab) => {
          const isActive = tab.key === activeTabDef?.key;
          const href = `${pathname}?${datasetParam}=${encodeURIComponent(tab.key)}`;
          return (
            <Link
              key={tab.key}
              href={href}
              role="tab"
              aria-selected={isActive}
              scroll={false}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-[var(--issm-brand-dark)] bg-[var(--issm-brand-dark)] text-white"
                  : "border-[var(--issm-line)] bg-white text-[var(--issm-ink)] hover:bg-secondary/40",
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>

      {isTableTab ? (
        <>
          <DataTableSearch
            key={`search-${activeTabDef?.key}`}
            value={q}
            loading={pending}
            placeholder="Search this dataset…"
            onChange={(value) => updateParams({ q: value, page: "1" })}
          />

          {!loadError && tableRows.length === 0 ? (
            <p
              className="rounded-md border border-dashed border-[var(--issm-line)] px-4 py-8 text-center text-sm text-muted-foreground"
              data-testid="data-empty-state"
            >
              {emptyMessage}
            </p>
          ) : null}

          {tableRows.length > 0 ? (
            <>
              <div className="hidden min-w-0 max-w-full overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white min-[1025px]:block">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="sticky top-0 z-10 bg-white/95 backdrop-blur">
                    <tr className="border-b border-[var(--issm-line)]">
                      {columns.map((column) => (
                        <th
                          key={column.key}
                          className={cn("px-3 py-2.5 font-medium", column.className)}
                        >
                          {column.filterParam && column.filterOptions ? (
                            <TableHeaderFilter
                              label={column.header}
                              value={searchParams.get(column.filterParam) ?? "ALL"}
                              options={column.filterOptions}
                              onChange={(value) =>
                                updateParams({ [column.filterParam!]: value, page: "1" })
                              }
                            />
                          ) : column.sortKey ? (
                            <TableSortHeader
                              label={column.header}
                              sortKey={column.sortKey}
                              activeSort={sort}
                              onSort={(next) => updateParams({ sort: next || "", page: "1" })}
                            />
                          ) : (
                            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                              {column.header}
                            </span>
                          )}
                        </th>
                      ))}
                      <th className="px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {tableRows.map((row) => {
                      const rowKey = String(row.id ?? JSON.stringify(row));
                      return (
                        <tr
                          key={rowKey}
                          className="border-b border-[var(--issm-line)]/70 align-top last:border-0"
                        >
                          {columns.map((column) => (
                            <td key={column.key} className={cn("px-3 py-2.5", column.className)}>
                              {column.render
                                ? column.render(row)
                                : formatCellValue(column.key, row[column.key], timeZone)}
                            </td>
                          ))}
                          <td className="px-3 py-2.5">
                            <SuperAdminIconActions>
                              <SuperAdminIconAction
                                label="View record details"
                                icon="view"
                                data-action="VIEW_PLATFORM_DATA"
                                onClick={() => setSelected(row)}
                              />
                            </SuperAdminIconActions>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <ul className="min-w-0 space-y-3 min-[1025px]:hidden" data-testid="data-mobile-cards">
                {tableRows.map((row) => {
                  const rowKey = String(row.id ?? JSON.stringify(row));
                  return (
                    <li
                      key={`m-${rowKey}`}
                      className="rounded-md border border-[var(--issm-line)] bg-white p-3"
                    >
                      <div className="space-y-1">
                        {mobileColumns.map((column) => (
                          <p key={column.key} className="text-sm">
                            <span className="text-muted-foreground">{column.header}: </span>
                            <span className="font-medium">
                              {column.render
                                ? column.render(row)
                                : formatCellValue(column.key, row[column.key], timeZone)}
                            </span>
                          </p>
                        ))}
                      </div>
                      <div className="mt-3">
                        <Button
                          type="button"
                          size="compact"
                          variant="outline"
                          onClick={() => setSelected(row)}
                        >
                          View
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}

          {!loadError ? (
            <DataTablePagination
              page={listResult.page}
              totalPages={listResult.totalPages}
              total={listResult.total}
              pageSize={pageSize}
              pending={pending}
              onPageChange={(nextPage) => updateParams({ page: String(nextPage) })}
              onPageSizeChange={(size) =>
                updateParams({ pageSize: String(size), page: "1" })
              }
            />
          ) : null}
        </>
      ) : staticPanel ? (
        <div className="space-y-6">
          {staticPanel.sections.map((section) => (
            <section key={section.title} className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold">{section.title}</h3>
                {section.scopeKind ? (
                  <ScopeBadge
                    kind={section.scopeKind}
                    label={
                      section.scopeLabel ??
                      (section.scopeKind === "institution"
                        ? "Institution-wide"
                        : "Selected campus")
                    }
                  />
                ) : null}
              </div>
              {section.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {section.emptyMessage ?? "No records available."}
                </p>
              ) : (
                <div className="min-w-0 max-w-full overflow-x-auto rounded-md border border-[var(--issm-line)] bg-white max-[1024px]:[contain:inline-size]">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                        {section.columns.map((column) => (
                          <th
                            key={column.key}
                            className={cn("px-3 py-2 font-medium", column.className)}
                          >
                            {column.header}
                          </th>
                        ))}
                        <th className="px-3 py-2 font-medium">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {section.rows.map((row) => {
                        const rowKey = String(row.id ?? `${section.title}-${JSON.stringify(row)}`);
                        return (
                          <tr
                            key={rowKey}
                            className="border-b border-[var(--issm-line)]/70 align-top"
                          >
                            {section.columns.map((column) => (
                              <td
                                key={column.key}
                                className={cn("px-3 py-2", column.className)}
                              >
                                {column.render
                                  ? column.render(row)
                                  : formatCellValue(column.key, row[column.key], timeZone)}
                              </td>
                            ))}
                            <td className="px-3 py-2">
                              <SuperAdminIconActions>
                                <SuperAdminIconAction
                                  label="View record details"
                                  icon="view"
                                  data-action="VIEW_PLATFORM_DATA"
                                  onClick={() => setSelected(row)}
                                />
                              </SuperAdminIconActions>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </div>
      ) : null}

      {selected ? (
        <AcademicsLargeModal
          title={detailTitle(selected)}
          subtitle={resolveSubtitle(selected)}
          onClose={() => setSelected(null)}
          footer={
            <Button type="button" size="compact" variant="outline" onClick={() => setSelected(null)}>
              Close
            </Button>
          }
        >
          <dl className="grid gap-2 sm:grid-cols-2">
            {detailEntries(selected, timeZone).map((entry) => (
              <div
                key={entry.key}
                className="rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
              >
                <dt className="text-xs uppercase tracking-wide text-muted-foreground">
                  {entry.key.replace(/_/g, " ")}
                </dt>
                <dd className="break-words">{entry.value}</dd>
              </div>
            ))}
          </dl>
        </AcademicsLargeModal>
      ) : null}
    </div>
  );
}

export { formatWhen as platformDataFormatWhen };
