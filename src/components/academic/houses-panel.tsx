"use client";

import { useMemo, useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AcademicIconAction, AcademicIconActions } from "@/components/academic/academic-icon-action";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { HouseStudentsDialog } from "@/components/academic/house-students-dialog";
import { AdmissionsStatusBadge } from "@/components/admissions/ui";
import { IssmDataTable } from "@/components/datatable/issm-data-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ACADEMICS_DESK_PAGE_SIZES } from "@/lib/academics/desk-table";
import type { IssmDataTableColumn } from "@/lib/datatable/initialize-datatable";
import {
  createAcademicHouseAction,
  deleteAcademicHouseAction,
  setAcademicHouseStatusAction,
  updateAcademicHouseAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";
import type { AcademicHouseRecord } from "@/types/academic-campus-setup";

export function HousesPanel({
  houses,
  campusName,
  openCreateSignal = 0,
}: {
  houses: AcademicHouseRecord[];
  campusName: string;
  openCreateSignal?: number;
}) {
  const [viewing, setViewing] = useState<AcademicHouseRecord | null>(null);
  const [editing, setEditing] = useState<AcademicHouseRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const router = useRouter();
  const [statusTarget, setStatusTarget] = useState<AcademicHouseRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AcademicHouseRecord | null>(null);
  const [rosterHouse, setRosterHouse] = useState<AcademicHouseRecord | null>(null);
  const [syncedCreateSignal, setSyncedCreateSignal] = useState(openCreateSignal);
  if (openCreateSignal !== syncedCreateSignal) {
    setSyncedCreateSignal(openCreateSignal);
    if (openCreateSignal > 0) setCreating(true);
  }
  const columns = useMemo<IssmDataTableColumn<AcademicHouseRecord>[]>(
    () => [
      { key: "name", label: "Name", getValue: (row) => row.name },
      { key: "code", label: "Code", getValue: (row) => row.code },
      { key: "campus", label: "Campus", getValue: (row) => row.campusName },
      {
        key: "mentor",
        label: "Mentor",
        getValue: (row) => row.mentor?.facultyName ?? "Unassigned",
      },
      { key: "students", label: "Students", getValue: (row) => String(row.studentCount) },
      { key: "status", label: "Status", getValue: (row) => row.status },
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
      <p className="text-[13px] text-[var(--issm-muted)]">
        Houses on {campusName}. Codes stay fixed. Delete removes an unused house from active use
        (recoverable from Deleted Records).
      </p>
      <IssmDataTable
        tableId="academics-setup-houses"
        className="lead-desk-datatable"
        mode="client"
        columnSort={false}
        rows={houses}
        columns={columns}
        getRowKey={(row) => row.id}
        searchPlaceholder="Search name or code"
        pageSizeOptions={ACADEMICS_DESK_PAGE_SIZES}
        defaultPageSize={50}
        emptyMessage="No houses on this campus yet. Use Add House above to create the first house."
        noMatchMessage="No houses match this search."
        renderRow={(house) => (
          <>
            <td className="text-[13px] font-medium text-[var(--issm-ink)]">{house.name}</td>
            <td className="text-[13px]">{house.code}</td>
            <td className="text-[13px]">{house.campusName}</td>
            <td className="text-[13px]">{house.mentor?.facultyName ?? "Unassigned"}</td>
            <td className="text-[13px]">{house.studentCount}</td>
            <td>
              <AdmissionsStatusBadge
                label={house.status === "ACTIVE" ? "Active" : "Inactive"}
                tone={house.status === "ACTIVE" ? "success" : "neutral"}
              />
            </td>
            <td className="academic-col-actions">
              <AcademicIconActions>
                <AcademicIconAction
                  label={`View ${house.name}`}
                  icon="view"
                  data-action="VIEW"
                  data-record-id={house.id}
                  onClick={() => setViewing(house)}
                />
                <AcademicIconAction
                  label={`Edit ${house.name}`}
                  icon="edit"
                  data-action="EDIT"
                  data-record-id={house.id}
                  onClick={() => setEditing(house)}
                />
                <AcademicIconAction
                  label={`Students in ${house.name}`}
                  icon="enable"
                  data-action="STUDENTS"
                  data-record-id={house.id}
                  onClick={() => setRosterHouse(house)}
                />
                {house.status !== "ACTIVE" ? (
                  <AcademicIconAction
                    label={`Activate ${house.name}`}
                    icon="restore"
                    data-action="REACTIVATE"
                    data-record-id={house.id}
                    onClick={() => setStatusTarget(house)}
                  />
                ) : null}
                <AcademicIconAction
                  label={`Delete ${house.name}`}
                  icon="delete"
                  data-action="DELETE"
                  data-record-id={house.id}
                  onClick={() => setDeleteTarget(house)}
                />
              </AcademicIconActions>
            </td>
          </>
        )}
      />
      {rosterHouse ? (
        <HouseStudentsDialog
          houseId={rosterHouse.id}
          houseName={rosterHouse.name}
          campusName={campusName}
          allowAllocate={rosterHouse.status === "ACTIVE"}
          onClose={() => setRosterHouse(null)}
        />
      ) : null}
      {viewing ? (
        <AcademicDialog
          title={`View ${viewing.name}`}
          onClose={() => setViewing(null)}
          footer={
            <Button type="button" variant="outline" size="compact" onClick={() => setViewing(null)}>
              Close
            </Button>
          }
        >
          <dl className="grid gap-3 sm:grid-cols-2">
            {[
              ["Name", viewing.name],
              ["Code", viewing.code],
              ["Campus", viewing.campusName],
              ["Mentor", viewing.mentor?.facultyName ?? "Unassigned"],
              ["Students", String(viewing.studentCount)],
              ["Display order", String(viewing.displayOrder)],
              ["Status", viewing.status === "ACTIVE" ? "Active" : "Inactive"],
            ].map(([label, value]) => (
              <div key={label} className="rounded-md border border-[var(--issm-line)] bg-[#f7f8fb] px-3 py-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[var(--issm-muted)]">
                  {label}
                </dt>
                <dd className="mt-1 text-[13px] text-[var(--issm-ink)]">{value}</dd>
              </div>
            ))}
          </dl>
        </AcademicDialog>
      ) : null}
      {creating ? (
        <HouseFormDialog
          campusName={campusName}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            // House create/update actions revalidatePath — no duplicate refresh.
          }}
        />
      ) : null}
      {editing ? (
        <HouseFormDialog
          house={editing}
          campusName={campusName}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
          }}
        />
      ) : null}
      {statusTarget ? (
        <HouseStatusConfirm
          house={statusTarget}
          onClose={() => setStatusTarget(null)}
          onSaved={() => {
            setStatusTarget(null);
            router.refresh();
          }}
        />
      ) : null}
      {deleteTarget ? (
        <HouseDeleteConfirm
          house={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onSaved={() => {
            setDeleteTarget(null);
            router.refresh();
          }}
        />
      ) : null}
    </div>
  );
}

function HouseFormDialog({
  house,
  campusName,
  onClose,
  onSaved,
}: {
  house?: AcademicHouseRecord;
  campusName: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useAcademicToast();
  const editing = Boolean(house);
  const [result, formAction, pending] = useActionState(
    async (_prev: MappingActionResult | null, formData: FormData) => {
      const next = editing ? await updateAcademicHouseAction(formData) : await createAcademicHouseAction(formData);
      if (next.ok) {
        toast.success(editing ? "House updated." : "House created.");
        onSaved();
      } else {
        toast.error(
          academicFeedbackMessage(
            next.message,
            editing ? "Unable to update this house. Please try again." : "Unable to create this house. Please try again.",
          ),
        );
      }
      return next;
    },
    null,
  );
  return (
    <AcademicDialog
      title={editing ? `Edit ${house?.name}` : "Add house"}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <Button type="button" size="compact" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" size="compact" form="house-form" disabled={pending}>
            {pending ? "Saving..." : editing ? "Save changes" : "Create house"}
          </Button>
        </>
      }
    >
      <form data-issm-confirm="save" id="house-form" action={formAction} className="grid gap-3 sm:grid-cols-2">
        {house ? <input type="hidden" name="houseId" value={house.id} /> : null}
        {house ? <input type="hidden" name="status" value={house.status} /> : null}
        <p className="sm:col-span-2 text-[13px] text-[var(--issm-muted)]">Campus {campusName}</p>
        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Code
          <Input
            name="code"
            required
            readOnly={editing}
            defaultValue={house?.code ?? ""}
            className="mt-1 h-[34px] text-[13px]"
            placeholder="PEGASUS"
          />
        </label>
        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Name
          <Input name="name" required defaultValue={house?.name ?? ""} className="mt-1 h-[34px] text-[13px]" />
        </label>
        <label className="block text-[13px] font-medium text-[var(--issm-ink)]">
          Display order
          <Input
            name="displayOrder"
            type="number"
            step={1}
            defaultValue={house?.displayOrder ?? 0}
            className="mt-1 h-[34px] text-[13px]"
          />
        </label>
        {editing ? (
          <p className="self-end text-[12px] text-[var(--issm-muted)]">Code cannot change.</p>
        ) : null}
        {result && !result.ok ? (
          <p className="sm:col-span-2 text-[13px] text-destructive">{result.message}</p>
        ) : null}
      </form>
    </AcademicDialog>
  );
}

function HouseStatusConfirm({
  house,
  onClose,
  onSaved,
}: {
  house: AcademicHouseRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useAcademicToast();
  const [pending, setPending] = useState(false);
  return (
    <AcademicConfirmDialog
      title={`Activate ${house.name}?`}
      message="The house becomes available for mentors and student assignment."
      confirmLabel="Activate"
      pending={pending}
      onClose={onClose}
      onConfirm={() => {
        setPending(true);
        const formData = new FormData();
        formData.set("houseId", house.id);
        formData.set("status", "ACTIVE");
        if (house.campusId) formData.set("campusId", String(house.campusId));
        void setAcademicHouseStatusAction(formData)
          .then((result) => {
            setPending(false);
            if (result.ok) {
              toast.success("House activated successfully.");
              onSaved();
            } else {
              toast.error(
                academicFeedbackMessage(result.message, "Unable to update this house. Please try again."),
              );
            }
          })
          .catch(() => {
            setPending(false);
            toast.error("Unable to update this house. Please try again.");
          });
      }}
    />
  );
}

function HouseDeleteConfirm({
  house,
  onClose,
  onSaved,
}: {
  house: AcademicHouseRecord;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useAcademicToast();
  const [pending, setPending] = useState(false);
  return (
    <AcademicConfirmDialog
      title={`Delete ${house.name}?`}
      message="This deletes the house from active use. You can restore it later from Deleted Records."
      confirmLabel="Delete"
      destructive
      pending={pending}
      onClose={() => {
        if (!pending) onClose();
      }}
      onConfirm={() => {
        if (pending) return;
        setPending(true);
        const formData = new FormData();
        formData.set("houseId", house.id);
        if (house.campusId) formData.set("campusId", String(house.campusId));
        void deleteAcademicHouseAction(formData)
          .then((result) => {
            setPending(false);
            if (result.ok) {
              toast.success("House deleted successfully.");
              onSaved();
            } else {
              toast.error(
                academicFeedbackMessage(result.message, "Unable to delete this house. Please try again."),
              );
            }
          })
          .catch(() => {
            setPending(false);
            toast.error("Unable to delete this house. Please try again.");
          });
      }}
    />
  );
}
