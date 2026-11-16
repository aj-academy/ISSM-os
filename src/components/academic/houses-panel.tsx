"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Home } from "lucide-react";
import { AcademicConfirmDialog } from "@/components/academic/academic-confirm-dialog";
import { AcademicDialog } from "@/components/academic/academic-dialog";
import { AcademicIconAction, AcademicIconActions } from "@/components/academic/academic-icon-action";
import { academicFeedbackMessage, useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createAcademicHouseAction,
  setAcademicHouseStatusAction,
  updateAcademicHouseAction,
  type MappingActionResult,
} from "@/server/actions/academic-mapping";
import type { AcademicHouseRecord } from "@/types/academic-campus-setup";

export function HousesPanel({
  houses,
  campusName,
}: {
  houses: AcademicHouseRecord[];
  campusName: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<AcademicHouseRecord | null>(null);
  const [creating, setCreating] = useState(false);
  const [statusTarget, setStatusTarget] = useState<AcademicHouseRecord | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13px] text-[var(--issm-muted)]">
          Houses on {campusName}. Codes stay fixed. Deactivate a house instead of deleting it.
        </p>
        <Button size="compact" onClick={() => setCreating(true)}>
          Add house
        </Button>
      </div>
      {houses.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">No houses on this campus yet.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {houses.map((house) => (
            <article
              key={house.id}
              className="rounded-md border border-[var(--issm-line)] bg-white p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-semibold text-[var(--issm-ink)]">{house.name}</h2>
                  <p className="mt-0.5 text-[12px] text-[var(--issm-muted)]">Code {house.code}</p>
                </div>
                <Home className="h-4 w-4 text-[var(--issm-navy)]" aria-hidden="true" />
              </div>
              <dl className="mt-3 space-y-1 text-[13px] text-[var(--issm-ink)]">
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Campus</dt>
                  <dd>{house.campusName}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Mentor</dt>
                  <dd>{house.mentor?.facultyName ?? "Unassigned"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Students</dt>
                  <dd>{house.studentCount}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Order</dt>
                  <dd>{house.displayOrder}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-[var(--issm-muted)]">Status</dt>
                  <dd>{house.status === "ACTIVE" ? "Active" : "Inactive"}</dd>
                </div>
              </dl>
              <div className="mt-3">
                <AcademicIconActions>
                  <AcademicIconAction label={`Edit ${house.name}`} icon="edit" onClick={() => setEditing(house)} />
                  {house.status === "ACTIVE" ? (
                    <AcademicIconAction
                      label={`Deactivate ${house.name}`}
                      icon="archive"
                      onClick={() => setStatusTarget(house)}
                    />
                  ) : (
                    <AcademicIconAction
                      label={`Activate ${house.name}`}
                      icon="restore"
                      onClick={() => setStatusTarget(house)}
                    />
                  )}
                </AcademicIconActions>
              </div>
            </article>
          ))}
        </div>
      )}

      {creating ? (
        <HouseFormDialog
          campusName={campusName}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            router.refresh();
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
            router.refresh();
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
  const nextStatus = house.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";
  const [pending, setPending] = useState(false);

  return (
    <AcademicConfirmDialog
      title={nextStatus === "INACTIVE" ? `Deactivate ${house.name}?` : `Activate ${house.name}?`}
      message={
        nextStatus === "INACTIVE"
          ? "The house stays on file and can be activated later. It is not deleted."
          : "The house becomes available for mentors and student assignment."
      }
      confirmLabel={nextStatus === "INACTIVE" ? "Deactivate" : "Activate"}
      destructive={nextStatus === "INACTIVE"}
      pending={pending}
      onClose={onClose}
      onConfirm={() => {
        setPending(true);
        const formData = new FormData();
        formData.set("houseId", house.id);
        formData.set("status", nextStatus);
        void setAcademicHouseStatusAction(formData).then((result) => {
          setPending(false);
          if (result.ok) {
            toast.success(nextStatus === "INACTIVE" ? "House deactivated." : "House activated.");
            onSaved();
          } else {
            toast.error(academicFeedbackMessage(result.message, "Unable to update this house. Please try again."));
          }
        });
      }}
    />
  );
}
