"use client";
import { formatDisplayDateTime } from "@/lib/datetime/display-format";
import { useActionResultToast } from "@/components/feedback/use-action-result-toast";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { DiscussionInterestSelect } from "@/components/admissions/discussion-interest-select";
import { Button } from "@/components/ui/button";
import {
  AdmissionsField,
  AdmissionsSectionCard,
  admissionsTextareaClassName,
} from "@/components/admissions/ui";
import { discussionInterestLabel } from "@/lib/admissions/discussion-notes";
import {
  saveCounsellorDiscussionAction,
  type AdmissionsDiscussionActionResult,
} from "@/server/actions/admissions-discussions";
import {
  ADMISSION_COUNSELLOR_DISCUSSION_STATUS_LABELS,
  type AdmissionApplicationCounsellorPanel,
} from "@/types/admissions";

export function ApplicationCounsellorPanel({
  applicationId,
  institutionId,
  panel,
  canManage,
  onRefresh,
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationCounsellorPanel;
  canManage: boolean;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const refresh = onRefresh ?? (() => router.refresh());
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const discussion = panel.discussion;
  const completed = discussion?.status === "COMPLETED";

  const [result, action, pending] = useActionState(
    async (_prev: AdmissionsDiscussionActionResult | null, formData: FormData) => {
      const next = await saveCounsellorDiscussionAction(formData);
      if (next.ok) {
        setError(null);
        setMessage(next.message);
        refresh();
      } else {
        setMessage(null);
        setError(next.message);
      }
      return next;
    },
    null,
  );
  useActionResultToast(result);

  return (
    <AdmissionsSectionCard
      title="R3 Counsellor Discussion"
      description="Record interest level and remarks. Selection remains a separate internal decision after this round."
    >
      {discussion ? (
        <p className="mb-3 text-xs text-[var(--issm-muted)]">
          Status:{" "}
          <strong className="text-[var(--issm-ink)]">
            {ADMISSION_COUNSELLOR_DISCUSSION_STATUS_LABELS[discussion.status]}
          </strong>
          {discussion.discussed_at
            ? ` · Completed ${formatDisplayDateTime(discussion.discussed_at)}`
            : null}
        </p>
      ) : (
        <p className="mb-3 text-xs text-[var(--issm-muted)]">No counsellor discussion recorded yet.</p>
      )}

      {canManage && !completed ? (
        <form data-issm-confirm="save" action={action} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input type="hidden" name="applicationId" value={applicationId} />
          <input type="hidden" name="institutionId" value={institutionId} />
          <AdmissionsField id="interestLevel" label="Interest level" className="sm:col-span-2">
            <DiscussionInterestSelect
              id="interestLevel"
              defaultValue={discussion?.interest_level ?? null}
            />
          </AdmissionsField>
          <AdmissionsField id="remarks" label="Remarks" className="sm:col-span-2">
            <textarea
              id="remarks"
              name="remarks"
              rows={3}
              defaultValue={discussion?.remarks ?? ""}
              className={admissionsTextareaClassName}
            />
          </AdmissionsField>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" name="complete" value="false" disabled={pending} variant="outline" loading={pending} loadingLabel="Saving…">
              Save draft
            </Button>
            <Button type="submit" name="complete" value="true" disabled={pending} loading={pending} loadingLabel="Saving…">
              Complete discussion
            </Button>
          </div>
        </form>
      ) : discussion ? (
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
