"use client";

import { useActionState, useId, useState } from "react";
import { AdmissionsModal } from "@/components/admissions/ui/modal";
import { admissionsControlClassName } from "@/components/admissions/ui";
import { useAcademicToast } from "@/components/academic/academic-toast";
import { Button } from "@/components/ui/button";
import {
  deleteLeadImportBatchesAction,
  type AdmissionsLeadImportActionResult,
} from "@/server/actions/admissions-lead-import";

export function LeadImportDeleteDialog({ batchIds, onClose, onDeleted }: {
  batchIds: string[];
  onClose: () => void;
  onDeleted: () => void;
}) {
  const formId = useId();
  const toast = useAcademicToast();
  const [reason, setReason] = useState("");
  const [result, action, pending] = useActionState(
    async (_previous: AdmissionsLeadImportActionResult | null, formData: FormData) => {
      const result = await deleteLeadImportBatchesAction(formData);
      if (result.ok) {
        toast.success(result.message);
        onDeleted();
      }
      return result;
    },
    null,
  );

  return (
    <AdmissionsModal
      open
      title={batchIds.length === 1 ? "Delete import batch?" : `Delete ${batchIds.length} import batches?`}
      description="Preview staging may be cleared. Processed batch history is archived for audit. CRM leads are retained."
      onClose={() => { if (!pending) onClose(); }}
      size="sm"
      footer={
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>Cancel</Button>
          <Button type="submit" form={formId} variant="destructive" loading={pending} disabled={!reason.trim()}>
            Confirm deletion
          </Button>
        </div>
      }
    >
      <form id={formId} action={action} className="space-y-2">
        {batchIds.map((id) => <input key={id} type="hidden" name="batchIds" value={id} />)}
        <input type="hidden" name="confirmed" value="yes" />
        <label className="block text-sm font-semibold" htmlFor={`${formId}-reason`}>Deletion reason</label>
        <textarea
          id={`${formId}-reason`}
          className={`${admissionsControlClassName} min-h-20 w-full`}
          name="reason"
          required
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          readOnly={pending}
        />
        {result?.ok === false ? <p role="alert" className="m-0 text-sm text-[var(--issm-danger)]">{result.message}</p> : null}
      </form>
    </AdmissionsModal>
  );
}
