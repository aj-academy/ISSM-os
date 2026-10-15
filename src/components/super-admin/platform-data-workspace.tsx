"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState, useTransition, type ReactNode } from "react"; // ReactNode used in PlatformDataColumn.render
import { AcademicsLargeModal } from "@/components/academic/academic-dialog";
import {
  SuperAdminIconAction,
  SuperAdminIconActions,
} from "@/components/super-admin/super-admin-icon-action";
import { Button } from "@/components/ui/button";
import type { PlatformDataListResult } from "@/server/services/global-admin/platform-data";
import { formatInstantInTimeZone } from "@/lib/placement/institution-datetime";
import { cn } from "@/lib/utils";

export type PlatformDataTab = {
  key: string;
  label: string;
};

export type PlatformDataColumn = {
  key: string;
  header: string;
  className?: string;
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

export function PlatformDataWorkspace({
  tabs,
  columns,
  listResult,
  loadError,
  statusOptions,
  emptyMessage = "No records match the current filters.",
  staticPanels,
  timeZone = null,
  detailTitle = defaultRowTitle,
  detailSubtitle,
}: {
  tabs: PlatformDataTab[];
  columns: PlatformDataColumn[];
  listResult: PlatformDataListResult<Record<string, unknown>>;
  loadError?: string;
  statusOptions?: { value: string; label: string }[];
  emptyMessage?: string;
  /** Read-only multi-section tables for non-paginated tabs */
  timeZone?: string | null;
  staticPanels?: Record<
    string,
    {
      sections: Array<{
        title: string;
        columns: PlatformDataColumn[];
        rows: Record<string, unknown>[];
        emptyMessage?: string;
      }>;
    }
  >;
  detailTitle?: (row: Record<string, unknown>) => string;
  detailSubtitle?: (row: Record<string, unknown>) => string | undefined;
}) {
  const resolveSubtitle = detailSubtitle ?? ((row: Record<string, unknown>) => defaultRowSubtitle(row, timeZone));
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);

  const activeTab = searchParams.get("tab") ?? tabs[0]?.key ?? "";
  const q = searchParams.get("q") ?? "";
  const status = searchParams.get("status") ?? "ALL";

  const activeTabDef = tabs.find((tab) => tab.key === activeTab) ?? tabs[0];
  const staticPanel = staticPanels?.[activeTabDef?.key ?? ""];
  const isTableTab = !staticPanel;

  function updateParams(patch: Record<string, string>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (!value || value === "ALL") next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    startTransition(() => {
      router.replace(`${pathname}?${next.toString()}`);
    });
  }

  const tableRows = useMemo(() => listResult.items, [listResult.items]);

  return (
    <div className="space-y-4">
      {loadError ? <p className="text-sm text-destructive">{loadError}</p> : null}

      <div
        className="flex flex-wrap gap-1 border-b border-[var(--issm-line)] pb-1"
        role="tablist"
        aria-label="Data sections"
      >
        {tabs.map((tab) => {
          const isActive = tab.key === activeTabDef?.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm transition-colors",
                isActive
                  ? "bg-secondary font-medium text-foreground"
                  : "text-muted-foreground hover:bg-secondary/50",
              )}
              onClick={() => updateParams({ tab: tab.key, page: "1" })}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {isTableTab ? (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Search</span>
              <input
                key={`q-${activeTabDef?.key}`}
                defaultValue={q}
                placeholder="Search records…"
                className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                onBlur={(event) => updateParams({ q: event.target.value.trim() })}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    updateParams({ q: (event.target as HTMLInputElement).value.trim() });
                  }
                }}
              />
            </label>
            {statusOptions && statusOptions.length > 0 ? (
              <label className="text-sm">
                <span className="mb-1 block text-muted-foreground">Status</span>
                <select
                  value={status}
                  onChange={(event) => updateParams({ status: event.target.value })}
                  className="h-9 w-full rounded-md border border-[var(--issm-line)] bg-white px-3 text-sm"
                >
                  <option value="ALL">All statuses</option>
                  {statusOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {!loadError && tableRows.length === 0 ? (
            <p className="text-sm text-muted-foreground">{emptyMessage}</p>
          ) : null}

          {tableRows.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                    {columns.map((column) => (
                      <th key={column.key} className={cn("py-2 pr-3 font-medium", column.className)}>
                        {column.header}
                      </th>
                    ))}
                    <th className="py-2 font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((row) => {
                    const rowKey = String(row.id ?? JSON.stringify(row));
                    return (
                      <tr
                        key={rowKey}
                        className="border-b border-[var(--issm-line)]/70 align-top"
                      >
                        {columns.map((column) => (
                          <td key={column.key} className={cn("py-2 pr-3", column.className)}>
                            {column.render
                              ? column.render(row)
                              : formatCellValue(column.key, row[column.key], timeZone)}
                          </td>
                        ))}
                        <td className="py-2">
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
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <p className="text-muted-foreground">
              Page {listResult.page} of {listResult.totalPages} · {listResult.total} record(s)
              {pending ? " · Updating…" : ""}
            </p>
            <div className="flex gap-2">
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending || listResult.page <= 1}
                onClick={() => updateParams({ page: String(listResult.page - 1) })}
              >
                Previous
              </Button>
              <Button
                type="button"
                size="compact"
                variant="outline"
                disabled={pending || listResult.page >= listResult.totalPages}
                onClick={() => updateParams({ page: String(listResult.page + 1) })}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      ) : staticPanel ? (
        <div className="space-y-6">
          {staticPanel.sections.map((section) => (
            <section key={section.title} className="space-y-2">
              <h3 className="text-sm font-semibold">{section.title}</h3>
              {section.rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {section.emptyMessage ?? "No records available."}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-[var(--issm-line)] text-muted-foreground">
                        {section.columns.map((column) => (
                          <th
                            key={column.key}
                            className={cn("py-2 pr-3 font-medium", column.className)}
                          >
                            {column.header}
                          </th>
                        ))}
                        <th className="py-2 font-medium">Actions</th>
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
                                className={cn("py-2 pr-3", column.className)}
                              >
                                {column.render
                                  ? column.render(row)
                                  : formatCellValue(column.key, row[column.key], timeZone)}
                              </td>
                            ))}
                            <td className="py-2">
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
