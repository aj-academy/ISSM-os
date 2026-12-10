"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { ACADEMICS_DESK_PAGE_SIZES } from "@/lib/academics/desk-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { cn } from "@/lib/utils";

type Row = Record<string, string | number | null>;

export function SetupDeskDataTable({
  tableId,
  rows,
  total,
  page,
  pageSize,
  search,
  pending = false,
  headers,
  renderCells,
  renderActions,
  onQueryChange,
  emptyMessage = "No records yet.",
  noMatchMessage = "No records match this filter.",
  toolbarEnd,
  className,
}: {
  tableId: string;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  pending?: boolean;
  /** Column headers excluding Actions (Actions added automatically). */
  headers: string[];
  renderCells: (row: Row) => ReactNode[];
  renderActions: (row: Row) => ReactNode;
  onQueryChange: (query: { page: number; pageSize: number; search: string }) => void;
  emptyMessage?: string;
  noMatchMessage?: string;
  toolbarEnd?: ReactNode;
  className?: string;
}) {
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  const columns = useMemo<IssmDataTableColumn<Row>[]>(() => {
    const dataCols: IssmDataTableColumn<Row>[] = headers.map((label, index) => ({
      key: `col-${index}`,
      label,
      sortable: false,
      getValue: (row) => {
        const cells = renderCells(row);
        const cell = cells[index];
        return typeof cell === "string" || typeof cell === "number" ? String(cell) : "";
      },
    }));
    dataCols.push({
      key: "actions",
      label: "Actions",
      sortable: false,
      getValue: () => "",
      className: "academic-col-actions whitespace-nowrap",
    });
    return dataCols;
  }, [headers, renderCells]);

  return (
    <div className={cn("lead-desk-datatable space-y-2", className)}>
      <IssmDataTable
        tableId={tableId}
        mode="server"
        columnSort={false}
        preserveDataOnLoading
        rows={rows}
        columns={columns}
        getRowKey={(row) => String(row.id)}
        serverTotal={total}
        serverPage={page}
        serverPageSize={pageSize}
        serverSearch={search}
        loading={pending}
        hasActiveSearch={Boolean(search.trim())}
        emptyMessage={emptyMessage}
        noMatchMessage={noMatchMessage}
        searchPlaceholder="Search code or name"
        pageSizeOptions={ACADEMICS_DESK_PAGE_SIZES}
        defaultPageSize={pageSize}
        toolbarEnd={toolbarEnd}
        onServerQueryChange={(query) => {
          if (searchTimer.current) clearTimeout(searchTimer.current);
          const searchChanged = query.search !== search;
          if (searchChanged) {
            searchTimer.current = setTimeout(() => {
              onQueryChange({
                page: 1,
                pageSize: query.pageSize,
                search: query.search,
              });
            }, 300);
            return;
          }
          onQueryChange({
            page: query.page,
            pageSize: query.pageSize,
            search: query.search,
          });
        }}
        renderRow={(row) => (
          <>
            {renderCells(row).map((cell, index) => (
              <td key={`${String(row.id)}-${index}`} className="text-[13px]">
                {cell}
              </td>
            ))}
            <td className="academic-col-actions">{renderActions(row)}</td>
          </>
        )}
      />
    </div>
  );
}
