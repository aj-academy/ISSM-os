"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicIconAction, AcademicIconActions } from "@/components/academic/academic-icon-action";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { ACADEMICS_DESK_PAGE_SIZES } from "@/lib/academics/desk-table";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import { restoreAcademicHouseAction } from "@/server/actions/academic-mapping";
import { restoreAcademicSetupMasterAction } from "@/server/actions/academic-masters";
import type { AcademicTab, DeletedAcademicSetupRecord } from "@/types/academic-masters";

const ENTITY_TO_TAB: Record<string, AcademicTab | "HOUSE"> = {
  PROGRAMME: "programmes",
  ACADEMIC_YEAR: "academic-years",
  BATCH: "batches",
  SEMESTER: "semesters",
  SECTION: "sections",
  SUBJECT: "subjects",
  SPECIALIZATION: "specializations",
  HOUSE: "HOUSE",
};

function formatDeletedAt(value: string) {
  return formatDisplayDateTime(value);
}

export function DeletedRecordsPanel({
  records,
  campusName,
}: {
  records: DeletedAcademicSetupRecord[];
  campusName: string;
}) {
  const router = useRouter();
  const toast = useAcademicToast();
  const [restoreTarget, setRestoreTarget] = useState<DeletedAcademicSetupRecord | null>(null);
  const [pending, startTransition] = useTransition();

  const columns = useMemo<IssmDataTableColumn<DeletedAcademicSetupRecord>[]>(
    () => [
      { key: "name", label: "Name", getValue: (row) => row.name },
      { key: "category", label: "Category", getValue: (row) => row.category },
      { key: "campus", label: "Campus", getValue: (row) => row.campusName ?? "—" },
      {
        key: "deletedBy",
        label: "Deleted by",
        getValue: (row) => row.deletedByName ?? "—",
      },
      {
        key: "deletedAt",
        label: "Deleted",
        getValue: (row) => formatDeletedAt(row.deletedAt),
      },
      {
        key: "actions",
        label: "Actions",
        sortable: false,
        getValue: () => "",
        className: "academic-col-actions whitespace-nowrap",
      },
    ],
    [],
  );

  return (
    <div className="space-y-3">
      <p className="m-0 text-[13px] text-[var(--issm-muted)]">
        Soft-deleted Academic Setup records for {campusName}. Restore returns a record to active use
        when parents and uniqueness allow it.
      </p>
      <IssmDataTable
        tableId="academics-setup-deleted-records"
        className="lead-desk-datatable"
        mode="client"
        columnSort={false}
        rows={records}
        columns={columns}
        getRowKey={(row) => `${row.entity}:${row.id}`}
        searchPlaceholder="Search name or category"
        pageSizeOptions={ACADEMICS_DESK_PAGE_SIZES}
        defaultPageSize={50}
        emptyMessage="No deleted Academic Setup records."
        noMatchMessage="No deleted records match this search."
        renderRow={(row) => (
          <>
            <td className="text-[13px] font-medium text-[var(--issm-ink)]">{row.name}</td>
            <td className="text-[13px]">{row.category}</td>
            <td className="text-[13px]">{row.campusName ?? "—"}</td>
            <td className="text-[13px]">{row.deletedByName ?? "—"}</td>
            <td className="text-[13px]">{formatDeletedAt(row.deletedAt)}</td>
            <td className="academic-col-actions">
              <AcademicIconActions>
                <AcademicIconAction
                  label={`Restore ${row.name}`}
                  icon="restore"
                  data-action="RESTORE"
                  data-record-id={row.id}
                  disabled={pending}
                  onClick={() => setRestoreTarget(row)}
                />
              </AcademicIconActions>
            </td>
          </>
        )}
      />
      {restoreTarget ? (
        <AcademicConfirmDialog
          title={`Restore ${restoreTarget.name}?`}
          message="This returns the record to active Academic Setup use. Codes stay fixed."
          confirmLabel="Restore"
          pending={pending}
          onClose={() => {
            if (!pending) setRestoreTarget(null);
          }}
          onConfirm={() => {
            if (pending) return;
            const target = restoreTarget;
            const mapped = ENTITY_TO_TAB[target.entity];
            if (!mapped) {
              toast.error("Unable to restore this record. Please try again.");
              return;
            }
            if (!target.campusId) {
              toast.error("Select a campus before restoring this Academic Setup record.");
              return;
            }
            const formData = new FormData();
            formData.set("id", target.id);
            formData.set("campusId", target.campusId);
            if (mapped !== "HOUSE") {
              formData.set("tab", mapped);
            }
            startTransition(() => {
              void (async () => {
                const result =
                  mapped === "HOUSE"
                    ? await restoreAcademicHouseAction(formData)
                    : await restoreAcademicSetupMasterAction(formData);
                if (result.ok) {
                  toast.success("Record restored successfully.");
                  setRestoreTarget(null);
                  router.refresh();
                } else {
                  toast.error(
                    academicFeedbackMessage(
                      result.message,
                      "Unable to restore this record. Please try again.",
                    ),
                  );
                }
              })();
            });
          }}
        />
      ) : null}
    </div>
  );
}
