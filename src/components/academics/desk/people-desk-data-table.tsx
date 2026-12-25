"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { ArrowUpRight, Mail } from "lucide-react";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { AdmissionsStatusBadge } from "@/components/admissions/ui";
import { Button } from "@/components/ui/button";
import {
  AcademicIconAction,
  AcademicIconActions,
} from "@/components/academic/academic-icon-action";
import { ACADEMICS_DESK_PAGE_SIZES } from "@/lib/academics/desk-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  STUDENT_STATUS_LABELS,
  type StudentStatus,
} from "@/types/people";
import { cn } from "@/lib/utils";

type Row = Record<string, unknown>;
type Kind = "students" | "faculty";

function statusTone(status: string): "success" | "neutral" | "warning" | "danger" {
  if (status === "ACTIVE") return "success";
  if (status === "INACTIVE") return "neutral";
  return "warning";
}

function statusLabel(kind: Kind, status: string) {
  if (kind === "students") {
    return STUDENT_STATUS_LABELS[status as StudentStatus] ?? status;
  }
  return status === "ACTIVE" ? "Active" : status === "INACTIVE" ? "Inactive" : status;
}

export type PeopleDeskDataTableProps = {
  kind: Kind;
  rows: Row[];
  total: number;
  page: number;
  pageSize: number;
  search: string;
  status: string;
  pending?: boolean;
  selectedIds: string[];
  allSelected: boolean;
  onToggleAll: (checked: boolean) => void;
  onToggleOne: (id: string, checked: boolean) => void;
  onQueryChange: (query: {
    page: number;
    pageSize: number;
    search: string;
  }) => void;
  onEdit: (row: Row) => void;
  onEditAssignments?: (row: Row) => void;
  onView: (id: string) => void;
  onAcademic?: (id: string) => void;
  onDocuments?: (row: Row) => void;
  onSendInvite?: (row: Row) => void;
  onActivatePlacements?: (row: Row) => void;
  activatingPlacementsId?: string | null;
  onDelete: (row: Row) => void;
  renderInactiveAction?: (row: Row) => ReactNode;
  toolbarEnd?: ReactNode;
  searchPlaceholder?: string;
  className?: string;
};

/**
 * Students / Faculty list on IssmDataTable with Lead Desk chrome
 * (`lead-desk-datatable` black headers, zebra rows, footer pager).
 */
export function PeopleDeskDataTable({
  kind,
  rows,
  total,
  page,
  pageSize,
  search,
  status: _status,
  pending = false,
  selectedIds,
  allSelected,
  onToggleAll,
  onToggleOne,
  onQueryChange,
  onEdit,
  onEditAssignments,
  onView,
  onAcademic,
  onDocuments,
  onSendInvite,
  onActivatePlacements,
  activatingPlacementsId,
  onDelete,
  renderInactiveAction,
  toolbarEnd,
  searchPlaceholder,
  className,
}: PeopleDeskDataTableProps) {
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  const columns = useMemo<IssmDataTableColumn<Row>[]>(
    () => {
      const baseCols: IssmDataTableColumn<Row>[] = [
        {
          key: "id_code",
          label: kind === "students" ? "Register no." : "Employee ID",
          getValue: (row) =>
            String(kind === "students" ? row.register_number ?? "" : row.employee_id ?? ""),
          className: "whitespace-nowrap",
        },
        {
          key: "name",
          label: "Name",
          getValue: (row) => String(row.full_name ?? ""),
        },
      ];
      if (kind === "faculty") {
        baseCols.push({
          key: "role_designation",
          label: "Role / Designation",
          getValue: (row) =>
            String(row.primary_role_label ?? row.designation ?? ""),
        });
      }
      baseCols.push(
        {
          key: "email",
          label: "Official email",
          getValue: (row) => String(row.official_email ?? ""),
        },
        {
          key: "status",
          label: "Status",
          getValue: (row) => String(row.status ?? ""),
          className: "whitespace-nowrap",
        },
        ...(kind === "students"
          ? [
              {
                key: "invitation_status",
                label: "Invitation",
                sortable: false,
                getValue: (row: Row) => String(row.invitation_status ?? "NOT_INVITED"),
                className: "whitespace-nowrap",
              },
              {
                key: "placements",
                label: "Placements",
                sortable: false,
                getValue: (row: Row) =>
                  row.placements_activated ? "Placements Activated" : "Not Activated",
                className: "whitespace-nowrap",
              },
            ]
          : []),
        {
          key: "actions",
          label: "Actions",
          sortable: false,
          getValue: () => "",
          className: "academic-col-actions whitespace-nowrap",
        },
      );
      return baseCols;
    },
    [kind],
  );

  return (
    <div className={cn("lead-desk-datatable space-y-2", className)}>
      <IssmDataTable
        tableId={`academics-${kind}-desk`}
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
        emptyMessage={`No ${kind} have been added yet.`}
        noMatchMessage="No records match this filter."
        searchPlaceholder={
          searchPlaceholder ||
          (kind === "students"
            ? "Register number, name, or email"
            : "Employee ID, name, or email")
        }
        pageSizeOptions={ACADEMICS_DESK_PAGE_SIZES}
        defaultPageSize={pageSize}
        toolbarEnd={toolbarEnd}
        leadingBeforeSno={{
          header: (
            <input
              type="checkbox"
              aria-label="Select all on this page"
              checked={allSelected}
              onChange={(event) => onToggleAll(event.target.checked)}
            />
          ),
          className: "w-[40px]",
          cell: (row) => {
            const id = String(row.id);
            if (kind === "faculty" && row.has_teaching_profile === false) {
              return (
                <span className="inline-block w-4 text-center text-[var(--issm-muted)]" aria-hidden>
                  —
                </span>
              );
            }
            return (
              <input
                type="checkbox"
                aria-label={`Select ${String(row.full_name)}`}
                checked={selectedIds.includes(id)}
                onChange={(event) => onToggleOne(id, event.target.checked)}
              />
            );
          },
        }}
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
        renderRow={(row) => {
          const id = String(row.id);
          const name = String(row.full_name ?? "");
          const code = String(
            kind === "students" ? row.register_number ?? "" : row.employee_id ?? "",
          );
          const email = String(row.official_email ?? "");
          const rowStatus = String(row.status ?? "");
          const isTeachingProfile = kind === "students" || row.has_teaching_profile !== false;
          const primaryRole = String(row.primary_role_label ?? row.designation ?? "Faculty");
          const designationText = row.designation ? String(row.designation).trim() : "";
          const showSecondaryDesignation =
            Boolean(designationText) &&
            designationText !== primaryRole &&
            !primaryRole.includes(designationText);
          return (
            <>
              <td className="whitespace-nowrap font-medium text-[var(--issm-ink)]">{code || "—"}</td>
              <td>
                <div className="font-semibold text-[var(--issm-ink)]">{name || "—"}</div>
                {kind === "faculty" && !isTeachingProfile ? null : (
                  <div className="text-[11px] text-[var(--issm-muted)]">{code || id}</div>
                )}
              </td>
              {kind === "faculty" ? (
                <td>
                  <div className="text-[var(--issm-ink)]">{primaryRole}</div>
                  {showSecondaryDesignation ? (
                    <div className="mt-0.5 text-[11px] text-[var(--issm-muted)]">
                      {designationText}
                    </div>
                  ) : null}
                </td>
              ) : null}
              <td className="max-w-[240px] truncate text-[var(--issm-muted)]">{email || "—"}</td>
              <td>
                <AdmissionsStatusBadge
                  label={statusLabel(kind, rowStatus)}
                  tone={statusTone(rowStatus)}
                />
              </td>
              {kind === "students" ? (
                <>
                  <td className="whitespace-nowrap">
                    {(() => {
                      const inv = String(row.invitation_status ?? "NOT_INVITED");
                      const label =
                        inv === "ACTIVATED"
                          ? "Activated"
                          : inv === "INVITED"
                            ? "Invited"
                            : inv === "COOLDOWN"
                              ? "Recently Sent"
                              : inv === "FAILED"
                                ? "Failed"
                                : "Not Invited";
                      const tone =
                        inv === "ACTIVATED"
                          ? "success"
                          : inv === "INVITED" || inv === "COOLDOWN"
                            ? "info"
                            : inv === "FAILED"
                              ? "danger"
                              : "neutral";
                      return <AdmissionsStatusBadge label={label} tone={tone} />;
                    })()}
                  </td>
                  <td className="whitespace-nowrap">
                    {row.placements_activated ? (
                      <AdmissionsStatusBadge label="Placements Activated" tone="success" />
                    ) : rowStatus === "ACTIVE" && onActivatePlacements ? (
                      <Button
                        type="button"
                        size="compact"
                        variant="outline"
                        disabled={activatingPlacementsId === id}
                        onClick={() => onActivatePlacements(row)}
                        data-action="MOVE_TO_PLACEMENTS"
                        data-record-id={id}
                      >
                        <ArrowUpRight className="mr-1 h-3.5 w-3.5" aria-hidden />
                        {activatingPlacementsId === id ? "Activating…" : "Move to Placements"}
                      </Button>
                    ) : (
                      <span className="text-[12px] text-[var(--issm-muted)]">—</span>
                    )}
                  </td>
                </>
              ) : null}
              <td className="academic-col-actions">
                <AcademicIconActions>
                  {kind === "students" &&
                  rowStatus === "ACTIVE" &&
                  String(row.invitation_status ?? "") !== "ACTIVATED" &&
                  onSendInvite ? (
                    <button
                      type="button"
                      title={`Send invite to ${name}`}
                      aria-label={`Send invite to ${name}`}
                      data-action="SEND_INVITE"
                      data-record-id={id}
                      onClick={() => onSendInvite(row)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-[var(--issm-line)] bg-white text-[var(--issm-ink)] hover:bg-slate-50"
                    >
                      <Mail className="h-3.5 w-3.5" aria-hidden />
                    </button>
                  ) : null}
                  {isTeachingProfile ? (
                    <AcademicIconAction
                      label={`Edit ${name}`}
                      icon="edit"
                      data-action="EDIT"
                      data-record-id={id}
                      onClick={() => onEdit(row)}
                    />
                  ) : null}
                  <AcademicIconAction
                    label={`View ${name}`}
                    icon="view"
                    data-action="VIEW"
                    data-record-id={id}
                    onClick={() => onView(id)}
                  />
                  {kind === "faculty" && isTeachingProfile && onEditAssignments ? (
                    <AcademicIconAction
                      label={`Edit assignments for ${name}`}
                      icon="academic"
                      data-action="EDIT_ASSIGNMENTS"
                      data-record-id={id}
                      onClick={() => onEditAssignments(row)}
                    />
                  ) : null}
                  {kind === "students" && onAcademic ? (
                    <AcademicIconAction
                      label={`Academic record for ${name}`}
                      icon="academic"
                      data-action="ACADEMIC"
                      data-record-id={id}
                      onClick={() => onAcademic(id)}
                    />
                  ) : null}
                  {kind === "students" && onDocuments ? (
                    <AcademicIconAction
                      label={`Documents for ${name}`}
                      icon="documents"
                      data-action="DOCUMENTS"
                      data-record-id={id}
                      onClick={() => onDocuments(row)}
                    />
                  ) : null}
                  {isTeachingProfile ? (
                    rowStatus === "ACTIVE" ? (
                      <AcademicIconAction
                        label={`Delete ${name}`}
                        icon="delete"
                        data-action="DELETE"
                        data-record-id={id}
                        onClick={() => onDelete(row)}
                      />
                    ) : renderInactiveAction ? (
                      renderInactiveAction(row)
                    ) : null
                  ) : null}
                </AcademicIconActions>
              </td>
            </>
          );
        }}
      />
    </div>
  );
}
