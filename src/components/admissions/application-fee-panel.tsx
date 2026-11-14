"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { DiscussionInterestSelect } from "@/components/admissions/discussion-interest-select";
import { useFormElementDirty } from "@/components/drafts/use-form-element-dirty";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdmissionsField, AdmissionsSectionCard } from "@/components/admissions/ui";
import { discussionInterestLabel } from "@/lib/admissions/discussion-notes";
import {
  saveFeeDiscussionAction,
  type AdmissionsDiscussionActionResult,
} from "@/server/actions/admissions-discussions";
import {
  ADMISSION_FEE_DISCUSSION_STATUS_LABELS,
  type AdmissionApplicationFeePanel,
} from "@/types/admissions";

export function ApplicationFeePanel({
  applicationId,
  institutionId,
  panel,
  canManage,
  selectionSelected,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationFeePanel;
  canManage: boolean;
  selectionSelected: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const discussion = panel.discussion;
  const completed = discussion?.status === "COMPLETED";
  const dirtyForm = useFormElementDirty(canManage && selectionSelected && !completed);

  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsDiscussionActionResult | null, formData: FormData) => {
      const next = await saveFeeDiscussionAction(formData);
      if (next.ok) {
        dirtyForm.clearDirty();
        setError(null);
        setMessage(next.message);
        router.refresh();
      } else {
        setMessage(null);
        setError(next.message);
      }
      return next;
    },
    null,
  );

  return (
    <AdmissionsSectionCard
      title="R4 Fee Discussion"
      description="Record interest and remarks, then the financial agreement. The agreed amount completes this round. Formal Offer remains a separate commercial artifact."
    >
      {!selectionSelected ? (
        <p className="mb-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Fee discussion unlocks after Selection is recorded as SELECTED.
        </p>
      ) : null}

      {discussion ? (
        <p className="mb-3 text-xs text-[var(--issm-muted)]">
          Status:{" "}
          <strong className="text-[var(--issm-ink)]">
            {ADMISSION_FEE_DISCUSSION_STATUS_LABELS[discussion.status]}
          </strong>
          {discussion.discussed_at
            ? ` · Completed ${new Date(discussion.discussed_at).toLocaleString()}`
            : null}
        </p>
      ) : (
        <p className="mb-3 text-xs text-[var(--issm-muted)]">No fee discussion recorded yet.</p>
      )}

      {canManage && selectionSelected && !completed ? (
        <form
          action={action}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          {...dirtyForm.formProps}
        >
          <input type="hidden" name="applicationId" value={applicationId} />
          <input type="hidden" name="institutionId" value={institutionId} />
          <h3 className="text-sm font-semibold text-[var(--issm-ink)] sm:col-span-2">Discussion notes</h3>
          <AdmissionsField id="feeInterestLevel" label="Interest level" className="sm:col-span-2">
            <DiscussionInterestSelect
              id="feeInterestLevel"
              defaultValue={discussion?.interest_level ?? null}
            />
          </AdmissionsField>
          <AdmissionsField id="remarks" label="Remarks" className="sm:col-span-2">
            <textarea
              id="remarks"
              name="remarks"
              rows={3}
              defaultValue={discussion?.remarks ?? ""}
              className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            />
          </AdmissionsField>
          <h3 className="mt-2 text-sm font-semibold text-[var(--issm-ink)] sm:col-span-2">
            Financial details
          </h3>
          <AdmissionsField id="proposedAmount" label="Proposed amount">
            <Input
              id="proposedAmount"
              name="proposedAmount"
              type="number"
              min={0}
              step="0.01"
              defaultValue={discussion?.proposed_amount ?? ""}
            />
          </AdmissionsField>
          <AdmissionsField id="agreedAmount" label="Agreed amount">
            <Input
              id="agreedAmount"
              name="agreedAmount"
              type="number"
              min={0}
              step="0.01"
              defaultValue={discussion?.agreed_amount ?? ""}
            />
          </AdmissionsField>
          <AdmissionsField id="currencyCode" label="Currency">
            <Input
              id="currencyCode"
              name="currencyCode"
              defaultValue={discussion?.currency_code ?? "INR"}
              maxLength={3}
            />
          </AdmissionsField>
          <AdmissionsField id="scholarshipNotes" label="Scholarship notes" className="sm:col-span-2">
            <textarea
              id="scholarshipNotes"
              name="scholarshipNotes"
              rows={2}
              defaultValue={discussion?.scholarship_notes ?? ""}
              className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            />
          </AdmissionsField>
          <AdmissionsField id="paymentPlanNotes" label="Payment plan notes" className="sm:col-span-2">
            <textarea
              id="paymentPlanNotes"
              name="paymentPlanNotes"
              rows={2}
              defaultValue={discussion?.payment_plan_notes ?? ""}
              className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            />
          </AdmissionsField>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" name="complete" value="false" disabled={pending} variant="outline">
              {pending ? "Saving…" : "Save draft"}
            </Button>
            <Button type="submit" name="complete" value="true" disabled={pending}>
              {pending ? "Saving…" : "Complete discussion"}
            </Button>
          </div>
        </form>
      ) : discussion ? (
        <div className="grid grid-cols-1 gap-4">
          <section>
            <h3 className="mb-2 text-sm font-semibold text-[var(--issm-ink)]">Discussion notes</h3>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-[var(--issm-muted)]">Interest level</dt>
                <dd className="m-0 font-medium">{discussionInterestLabel(discussion.interest_level)}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-[var(--issm-muted)]">Remarks</dt>
                <dd className="m-0 whitespace-pre-wrap">{discussion.remarks || "—"}</dd>
              </div>
            </dl>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold text-[var(--issm-ink)]">Financial details</h3>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--issm-muted)]">Proposed</dt>
            <dd className="m-0 font-medium">
              {discussion.proposed_amount != null
                ? `${discussion.currency_code} ${discussion.proposed_amount}`
                : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--issm-muted)]">Agreed</dt>
            <dd className="m-0 font-medium">
              {discussion.agreed_amount != null
                ? `${discussion.currency_code} ${discussion.agreed_amount}`
                : "—"}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[var(--issm-muted)]">Scholarship</dt>
            <dd className="m-0 whitespace-pre-wrap">{discussion.scholarship_notes || "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[var(--issm-muted)]">Payment plan</dt>
            <dd className="m-0 whitespace-pre-wrap">{discussion.payment_plan_notes || "—"}</dd>
          </div>
            </dl>
          </section>
        </div>
      ) : null}

      {error || (result && !result.ok) ? (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {error ?? result?.message}
        </p>
      ) : null}
      {message || (result && result.ok) ? (
        <p className="mt-3 text-sm text-emerald-700">{message ?? result?.message}</p>
      ) : null}
    </AdmissionsSectionCard>
  );
}
