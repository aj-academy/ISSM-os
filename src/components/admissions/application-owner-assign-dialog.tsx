"use client";

import { useActionResultToast } from "@/components/feedback/use-action-result-toast";
import { useActionState, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import {
  AdmissionsErrorState,
  AdmissionsField,
  admissionsControlClassName,
} from "@/components/admissions/ui";
import { assignApplicationOwnerAction } from "@/server/actions/admissions-application-ownership";
import { ADMISSIONS_STAFF_ROLE_LABELS, type AdmissionsStaffRole } from "@/types/admissions";

type StaffOption = {
  id: string;
  full_name: string;
  email: string;
  role_code: string;
};

function roleLabel(code: string) {
  if (code in ADMISSIONS_STAFF_ROLE_LABELS) {
    return ADMISSIONS_STAFF_ROLE_LABELS[code as AdmissionsStaffRole];
  }
  return code.replaceAll("_", " ");
}

export function ApplicationOwnerAssignDialog({
  open,
  onClose,
  applicationId,
  applicationLabel,
  currentOwnerId,
  currentOwnerName,
  staffOptions,
}: {
  open: boolean;
  onClose: () => void;
  applicationId: string;
  applicationLabel: string;
  currentOwnerId: string | null;
  currentOwnerName: string | null;
  staffOptions: StaffOption[];
}) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return staffOptions;
    return staffOptions.filter((row) => {
      const hay = `${row.full_name} ${row.email} ${row.role_code}`.toLowerCase();
      return hay.includes(q);
    });
  }, [search, staffOptions]);

  const [state, formAction, pending] = useActionState(
    async (_prev: { ok: boolean; message: string } | null, formData: FormData) => {
      const result = await assignApplicationOwnerAction(formData);
      if (result.ok) {
        onClose();
        router.refresh();
      }
      return result;
    },
    null,
  );
  useActionResultToast(state);

  if (!open) return null;

  return (
    <AdmissionsModal
      open={open}
      onClose={onClose}
      title={currentOwnerId ? "Reassign application owner" : "Assign application owner"}
      description={`Admin-only ownership for ${applicationLabel}. Does not create a lead or applicant.`}
    >
      <form action={formAction} className="space-y-4">
        <input type="hidden" name="applicationId" value={applicationId} />
        <input type="hidden" name="assigneeUserId" value={selectedId} />

        <p className="m-0 text-sm text-[var(--issm-muted)]">
          Current owner: <strong>{currentOwnerName ?? "Unassigned"}</strong>
        </p>

        <AdmissionsField label="Search staff">
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Name, email, or role"
            className={admissionsControlClassName}
          />
        </AdmissionsField>

        <div className="max-h-56 overflow-y-auto rounded-md border border-[var(--issm-border)]">
          {filtered.length === 0 ? (
            <p className="m-0 p-3 text-sm text-[var(--issm-muted)]">No matching staff.</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {filtered.map((row) => {
                const selected = selectedId === row.id;
                return (
                  <li key={row.id} className="border-b border-[var(--issm-border)] last:border-b-0">
                    <button
                      type="button"
                      className={`flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left text-sm ${
                        selected ? "bg-[var(--issm-surface-muted)]" : ""
                      }`}
                      onClick={() => setSelectedId(row.id)}
                    >
                      <span className="font-medium text-[var(--issm-ink)]">{row.full_name}</span>
                      <span className="text-xs text-[var(--issm-muted)]">
                        {row.email} · {roleLabel(row.role_code)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <AdmissionsField label="Reason" required>
          <textarea
            name="reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            rows={3}
            required
            minLength={3}
            className={admissionsControlClassName}
            placeholder="Why is this application being assigned?"
          />
        </AdmissionsField>

        <label className="flex items-start gap-2 text-sm text-[var(--issm-ink)]">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
            className="mt-1"
          />
          <span>
            I confirm this transfers application portfolio access to the selected owner and
            preserves existing history.
          </span>
        </label>

        {state && !state.ok ? <AdmissionsErrorState description={state.message} /> : null}

        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="submit"
            loading={pending}
            disabled={!selectedId || !confirmed || reason.trim().length < 3 || pending}
          >
            {currentOwnerId ? "Reassign owner" : "Assign owner"}
          </Button>
        </div>
      </form>
    </AdmissionsModal>
  );
}
