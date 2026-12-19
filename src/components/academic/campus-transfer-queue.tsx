"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CampusTransferSetupModal,
  type CampusTransferSetupLoadResult,
} from "@/components/academic/campus-transfer-setup-modal";
import {
  AcademicIconAction,
  AcademicIconActions,
  AcademicIconLink,
} from "@/components/academic/academic-icon-action";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { formatDisplayDate } from "@/lib/datetime/display-format";
import type { ReadyCampusTransferRow } from "@/server/services/campuses/transfer";

function formatCampusDate(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  if (!match) return value.trim() || "—";
  return formatDisplayDate(match[1], { fallback: value });
}

function display(value: string) {
  const text = value.trim();
  return text || "—";
}

export function CampusTransferQueue({
  rows,
  loadSetup,
}: {
  rows: ReadyCampusTransferRow[];
  loadSetup: (transferId: string) => Promise<CampusTransferSetupLoadResult>;
}) {
  const router = useRouter();
  const [transferId, setTransferId] = useState<string | null>(null);

  const columns = useMemo<IssmDataTableColumn<ReadyCampusTransferRow>[]>(
    () => [
      { key: "studentName", label: "Student Name", getValue: (row) => row.studentName },
      {
        key: "registerNumber",
        label: "Register/Admission Number",
        getValue: (row) => row.registerNumber,
      },
      { key: "programmeName", label: "Programme", getValue: (row) => row.programmeName },
      { key: "fromCampusName", label: "From Campus", getValue: (row) => row.fromCampusName },
      { key: "toCampusName", label: "To Campus", getValue: (row) => row.toCampusName },
      {
        key: "effectiveOn",
        label: "Effective Date",
        getValue: (row) => formatCampusDate(row.effectiveOn),
      },
      { key: "reason", label: "Reason", getValue: (row) => row.reason },
      {
        key: "status",
        label: "Status",
        getValue: (row) => (row.status === "COMPLETED" ? "Completed" : "Ready for allocation"),
      },
      { key: "actions", label: "Action", sortable: false, getValue: () => "" },
    ],
    [],
  );

  return (
    <>
      <IssmDataTable
        tableId="academics-campus-transfer-queue"
        className="lead-desk-datatable"
        columnSort={false}
        rows={rows}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search student, programme, campus…"
        emptyMessage="No campus transfers are recorded for this campus."
        tableClassName="min-w-[960px]"
        renderRow={(row) => (
          <>
            <td className="px-3 py-2 font-medium text-[var(--issm-ink)]">
              {display(row.studentName)}
            </td>
            <td className="px-3 py-2">{display(row.registerNumber)}</td>
            <td className="px-3 py-2">{display(row.programmeName)}</td>
            <td className="px-3 py-2">{display(row.fromCampusName)}</td>
            <td className="px-3 py-2">{display(row.toCampusName)}</td>
            <td className="px-3 py-2">{formatCampusDate(row.effectiveOn)}</td>
            <td className="max-w-[240px] px-3 py-2">{display(row.reason)}</td>
            <td className="px-3 py-2">
              {row.status === "COMPLETED" ? (
                <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-900">
                  Completed
                </span>
              ) : (
                <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                  Ready for allocation
                </span>
              )}
            </td>
            <td className="academic-col-actions">
              <AcademicIconActions>
                {row.status === "COMPLETED" ? (
                  <AcademicIconLink
                    label={`View details for ${row.studentName ?? "student"}`}
                    icon="view"
                    href={`/academics/admin/students/${row.studentProfileId}`}
                    data-action="VIEW"
                    data-record-id={row.id}
                  />
                ) : (
                  <AcademicIconAction
                    label={`Set up ${row.studentName ?? "student"} in new campus`}
                    icon="setup"
                    data-action="SETUP"
                    data-record-id={row.id}
                    onClick={() => setTransferId(row.id)}
                  />
                )}
              </AcademicIconActions>
            </td>
          </>
        )}
      />
      {transferId ? (
        <CampusTransferSetupModal
          key={transferId}
          transferId={transferId}
          loadSetup={loadSetup}
          onClose={() => setTransferId(null)}
          onCompleted={() => {
            setTransferId(null);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}