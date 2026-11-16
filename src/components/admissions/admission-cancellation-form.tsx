"use client";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  cancelAdmissionConfirmationAction,
  type AdmissionsConfirmationActionResult,
} from "@/server/actions/admissions-confirmations";
import {
  ADMISSION_POST_HANDOVER_ACADEMIC_IMPACT_LABELS,
  type AdmissionCancellationContext,
} from "@/types/admissions";

export function AdmissionCancellationForm({
  confirmationId,
  applicationId,
  institutionId,
  context,
  compact = false,
}: {
  confirmationId: string;
  applicationId: string;
  institutionId: string;
  context: AdmissionCancellationContext | null;
  compact?: boolean;
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const postHandover = context?.handoverCompleted === true;

  const [cancelResult, cancelAction, cancelPending] = useActionState(
    async (_prev: AdmissionsConfirmationActionResult | null, formData: FormData) => {
      const result = await cancelAdmissionConfirmationAction(formData);
      if (result.ok) {
        setError(null);
        setMessage(result.message);
        router.refresh();
      } else {
        setMessage(null);
        setError(result.message);
      }
      return result;
    },
    null,
  );
  useActionResultToast(cancelResult);

  return (
    <form data-issm-confirm="save"
      action={cancelAction}
      className={
        compact
          ? "space-y-3 rounded border border-[var(--issm-border)] p-3"
          : "space-y-4 rounded border border-[var(--issm-border)] p-4"
      }
    >
      <input type="hidden" name="institutionId" value={institutionId} />
      <input type="hidden" name="applicationId" value={applicationId} />
      <input type="hidden" name="id" value={confirmationId} />
      {postHandover ? (
        <input type="hidden" name="academicImpact" value="CLOSE_ACTIVE_ENROLMENT" />
      ) : null}

      <p className="text-sm font-semibold">Cancel confirmation</p>

      {postHandover ? (
        <div className="space-y-3 rounded border border-amber-700/40 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">Post-handover cancellation</p>
          <p>
            This admission has already been handed over to Academics. Cancelling it will
            preserve the Student identity and history, but will update the Academic Enrollment
            according to the approved withdrawal/cancellation workflow.
          </p>
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide opacity-80">Student</dt>
              <dd>
                {context?.studentFullName || "—"}
                {context?.studentRegisterNumber
                  ? ` (${context.studentRegisterNumber})`
                  : ""}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide opacity-80">
                Academic enrollment
              </dt>
              <dd className="font-mono text-xs">
                {context?.academicEnrollmentId ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide opacity-80">
                Current enrollment status
              </dt>
              <dd>{context?.academicEnrollmentStatus ?? "—"}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide opacity-80">
                Cancellation impact
              </dt>
              <dd>
                {
                  ADMISSION_POST_HANDOVER_ACADEMIC_IMPACT_LABELS.CLOSE_ACTIVE_ENROLMENT
                }
              </dd>
            </div>
          </dl>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="acknowledgeAcademicImpact"
              value="true"
              required
              className="mt-1"
            />
            <span>
              I understand Student identity and history are preserved, and the active Academic
              Enrollment will be closed (ACTIVE → CLOSED).
            </span>
          </label>
        </div>
      ) : null}

      <label className="block text-xs font-semibold uppercase">
        Reason
        <input
          name="reason"
          required
          className="mt-1 h-10 w-full rounded border border-[var(--issm-border)] bg-white px-3 text-sm normal-case"
        />
      </label>

      {(error || (cancelResult && !cancelResult.ok)) && (
        <p className="text-sm text-red-700" role="alert">
          {error ?? cancelResult?.message}
        </p>
      )}
      {message || (cancelResult && cancelResult.ok) ? (
        <p className="text-sm text-emerald-800">{message ?? cancelResult?.message}</p>
      ) : null}

      <Button type="submit" variant="outline" disabled={cancelPending}>
        {cancelPending
          ? "Cancelling…"
          : postHandover
            ? "Cancel post-handover admission"
            : "Cancel confirmation"}
      </Button>
    </form>
  );
}
