"use client";

import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AdmissionsField, AdmissionsSectionCard } from "@/components/admissions/ui";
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
}: {
  applicationId: string;
  institutionId: string;
  panel: AdmissionApplicationCounsellorPanel;
  canManage: boolean;
}) {
  const router = useRouter();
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
      title="R3 Counsellor Discussion"
      description="Capture interest, concerns, recommendation and next action. Selection remains a separate internal decision after this round."
    >
      {discussion ? (
        <p className="mb-3 text-xs text-[var(--issm-muted)]">
          Status:{" "}
          <strong className="text-[var(--issm-ink)]">
            {ADMISSION_COUNSELLOR_DISCUSSION_STATUS_LABELS[discussion.status]}
          </strong>
          {discussion.discussed_at
            ? ` · Completed ${new Date(discussion.discussed_at).toLocaleString()}`
            : null}
        </p>
      ) : (
        <p className="mb-3 text-xs text-[var(--issm-muted)]">No counsellor discussion recorded yet.</p>
      )}

      {canManage && !completed ? (
        <form action={action} className="grid gap-3 sm:grid-cols-2">
          <input type="hidden" name="applicationId" value={applicationId} />
          <input type="hidden" name="institutionId" value={institutionId} />
          <AdmissionsField id="interestLevel" label="Interest level" className="sm:col-span-2">
            <Input
              id="interestLevel"
              name="interestLevel"
              defaultValue={discussion?.interest_level ?? ""}
              placeholder="e.g. High / Medium / Exploring"
            />
          </AdmissionsField>
          <AdmissionsField id="concerns" label="Concerns" className="sm:col-span-2">
            <textarea
              id="concerns"
              name="concerns"
              rows={3}
              defaultValue={discussion?.concerns ?? ""}
              className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            />
          </AdmissionsField>
          <AdmissionsField id="recommendation" label="Recommendation" className="sm:col-span-2">
            <textarea
              id="recommendation"
              name="recommendation"
              rows={3}
              defaultValue={discussion?.recommendation ?? ""}
              className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            />
          </AdmissionsField>
          <AdmissionsField id="nextActionNotes" label="Next action" className="sm:col-span-2">
            <textarea
              id="nextActionNotes"
              name="nextActionNotes"
              rows={2}
              defaultValue={discussion?.next_action_notes ?? ""}
              className="w-full rounded-md border border-[var(--issm-line)] px-3 py-2 text-sm"
            />
          </AdmissionsField>
          <AdmissionsField id="remarks" label="Remarks" className="sm:col-span-2">
            <textarea
              id="remarks"
              name="remarks"
              rows={2}
              defaultValue={discussion?.remarks ?? ""}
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
        <dl className="grid gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--issm-muted)]">Interest</dt>
            <dd className="m-0 font-medium">{discussion.interest_level || "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[var(--issm-muted)]">Concerns</dt>
            <dd className="m-0 whitespace-pre-wrap">{discussion.concerns || "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[var(--issm-muted)]">Recommendation</dt>
            <dd className="m-0 whitespace-pre-wrap">{discussion.recommendation || "—"}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs text-[var(--issm-muted)]">Next action</dt>
            <dd className="m-0 whitespace-pre-wrap">{discussion.next_action_notes || "—"}</dd>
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
